const { cities, slug, month, category } = require("../lib/city");
const { requireUser } = require("../lib/firebase-auth");
const { store, fail, respondError } = require("../lib/store");
const { shelf, history, insights } = require("../lib/meals");
const valid = (x) => typeof x === "string" && /^[a-zA-Z0-9-]{15,60}$/.test(x);
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") return res.status(405).end();
  const user = await requireUser(req, res);
  if (!user) return;
  const uid = user.uid;
  const { action, id, index = 0, feeling, token, group } = req.body || {};
  try {
    const db = store(),
      root = shelf(uid);
    if (action === "profile") {
      const { diet, allergies, modes = [] } = req.body;
      if (
        ![diet, allergies].every((x) => typeof x === "string" && x.length <= 300) ||
        !Array.isArray(modes) ||
        modes.length > 8 ||
        modes.some((k) => !Object.hasOwn(require("../lib/diet").guides, k))
      )
        fail(400, "Invalid profile.");
      await root.set({ diet, allergies, modes }, { merge: true });
      return res.json({ ok: true });
    }
    if (action === "load") {
      const { diet = "", allergies = "", modes = [] } = (await root.get()).data() || {};
      const meals = await history(uid);
      return res.json({
        cities,
        profile: { diet, allergies, modes },
        meals,
        patterns: insights(meals),
        pushEnabled: Boolean(process.env.CRON_SECRET),
        vapid: process.env.FCM_VAPID_PUBLIC_KEY || "",
      });
    }
    if (action === "readings") {
      await require("../lib/readings")(root, req.body.batch);
      return res.json({ ok: true });
    }
    if (!valid(id)) fail(400, "Invalid meal.");
    const ref = root.collection("meals").doc(id);
    const job = db.collection("reminders").doc(uid + "_" + id);
    await db.runTransaction(async (tx) => {
      const meal = (await tx.get(ref)).data();
      if (action === "clearReading" && meal) {
        tx.update(ref, { glucose: require("firebase-admin/firestore").FieldValue.delete() });
      } else if (action === "city") {
        const { city, friendly } = req.body;
        if (!meal || !cities.includes(city) || new Date(meal.time).toISOString().slice(0, 7) !== month())
          fail(400, "Choose a current meal.");
        const dish = category(meal.name);
        if (!dish) fail(400, "No public category for this dish yet.");
        const page = db.collection("cityMonths").doc(month() + "-" + slug(city));
        const vote = page.collection("votes").doc(uid);
        if (!(await tx.get(vote)).exists)
          tx.set(
            page,
            { total: require("firebase-admin/firestore").FieldValue.increment(1) },
            { merge: true },
          );
        tx.set(vote, { dish, friendly: friendly === true });
      } else if (action === "order") {
        if (meal) return;
        let row;
        if (group) {
          const session = (await tx.get(db.collection("sessions").doc(id))).data();
          if (
            !session ||
            session.expiresAt.toMillis() <= Date.now() ||
            !Object.hasOwn(session.members, uid)
          )
            fail(403, "Expired group.");
          const dish = session.result?.dishes?.find((d) => d.uid === uid);
          if (!dish) fail(400, "No pick.");
          const input = (await tx.get(db.doc("sessions/" + id + "/entries/" + uid))).data();
          row = {
            name: dish.name,
            ingredients: dish.ingredients,
            cuisine: session.result.type,
            craving: input.craving,
            adventure: 0,
          };
        } else {
          const source = root.collection("offers").doc(id);
          const pick = (await tx.get(source)).data();
          if (
            !pick ||
            pick.expiresAt.toMillis() <= Date.now() ||
            !Number.isInteger(index) ||
            !pick.rows[index]
          )
            fail(400, "Pick expired.");
          row = pick.rows[index];
          tx.delete(source);
        }
        const time = Date.now(),
          due = time + 7200000;
        tx.create(ref, { ...row, time, due });
      } else if (
        action === "notify" &&
        meal &&
        !meal.feeling &&
        meal.due > Date.now() &&
        typeof token === "string" &&
        token.length > 30 &&
        token.length < 4096
      ) {
        tx.set(job, { token, due: meal.due, expiresAt: new Date(meal.due + 86400000) });
      } else if (action === "check" && meal && Date.now() >= meal.due && !meal.feeling) {
        if (
          !Array.isArray(feeling) ||
          feeling.length !== 4 ||
          !["energized", "steady", "tired"].includes(feeling[0]) ||
          !["bloated", "comfortable"].includes(feeling[1]) ||
          !["satisfied", "hungry"].includes(feeling[2]) ||
          !["more", "no more"].includes(feeling[3])
        )
          fail(400, "Choose one answer per row.");
        tx.update(ref, { feeling });
        tx.delete(job);
      } else fail(400, "This action is unavailable. Refresh and try again.");
    });
    return res.json({ ok: true });
  } catch (e) {
    return respondError(res, e);
  }
};
