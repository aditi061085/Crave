const { getMessaging } = require("firebase-admin/messaging");
const { getApp } = require("firebase-admin/app");
const { store, respondError } = require("../lib/store");
module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).end();
  const key = process.env.CRON_SECRET;
  if (!key || req.headers.authorization !== "Bearer " + key) return res.status(401).end();
  try {
    const db = store(),
      now = Date.now();
    const jobs = await db.collection("reminders").where("due", "<=", now).limit(100).get();
    const messaging = getMessaging(getApp("crave-store"));
    await Promise.all(
      jobs.docs.map(async (job) => {
        const data = await db.runTransaction(async (tx) => {
          const d = (await tx.get(job.ref)).data();
          if (!d || d.due > now) return;
          if (d.expiresAt.toMillis() <= now) {
            tx.delete(job.ref);
            return;
          }
          tx.update(job.ref, { due: now + 300000 });
          return d;
        });
        if (!data) return;
        try {
          await messaging.send({
            token: data.token,
            notification: { title: "Crave", body: "How did that meal make you feel? Tap to check in." },
            webpush: {
              headers: { TTL: "7200" },
              fcmOptions: { link: "https://crave4food.com/#checkin" },
            },
          });
        } catch (e) {
          if (
            ![
              "messaging/registration-token-not-registered",
              "messaging/invalid-registration-token",
            ].includes(e.code)
          )
            throw e;
        }
        await job.ref.delete();
      }),
    );
    // Access ends at the timestamp, independently of this cleanup pass.
    const batch = db.batch();
    for (const name of ["sessions", "groupInvites", "friendLinks"]) {
      const expired = await db.collection(name).where("expiresAt", "<=", new Date()).limit(10).get();
      for (const record of expired.docs) {
        if (name === "sessions")
          for (const uid of Object.keys(record.data().members))
            batch.delete(record.ref.collection("entries").doc(uid));
        batch.delete(record.ref);
      }
    }
    await batch.commit();
    res.json({ processed: jobs.size });
  } catch (e) {
    respondError(res, e);
  }
};
