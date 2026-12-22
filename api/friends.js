const { requireUser } = require("../lib/firebase-auth");
const { randomUUID } = require("node:crypto");
const { store, respondError, fail } = require("../lib/store");
const cuisines = ["Thai", "Italian", "Japanese", "Mexican"];
module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).end();
  const user = await requireUser(req, res);
  if (!user) return;
  const { action, answers, code } = req.body || {};
  try {
    const links = store().collection("friendLinks");
    const uid = user.uid;
    if (
      action !== "status" &&
      (!Array.isArray(answers) ||
        answers.length !== 5 ||
        !answers.every((n) => Number.isInteger(n) && n >= 0 && n < 4))
    )
      fail(400, "Finish the quiz first.");
    if (action === "create") {
      const key = randomUUID();
      await links.doc(key).create({ uid, answers, expiresAt: new Date(Date.now() + 48 * 3600000) });
      return res.json({ code: key });
    }
    if (typeof code !== "string" || !/^[a-f0-9-]{36}$/.test(code)) fail(400, "Invalid invite.");
    const ref = links.doc(code);
    const data = await store().runTransaction(async (tx) => {
      const link = (await tx.get(ref)).data();
      if (!link || link.expiresAt.toMillis() <= Date.now()) fail(403, "Link expired.");
      if ([link.uid, link.friend].includes(uid)) return { result: link.result || null };
      if (link.friend) fail(403, "Already matched.");
      if (action === "status") return { quiz: true };
      if (action !== "answer") fail(400, "Invalid request.");
      const same = answers.filter((n, i) => n === link.answers[i]).length;
      const votes = cuisines.map((_, i) => answers.concat(link.answers).filter((v) => v === i).length);
      const result = {
        score: (100 * same) / answers.length,
        cuisine: cuisines[votes.indexOf(Math.max(...votes))],
      };
      tx.update(ref, { friend: uid, result });
      return { result };
    });
    res.json(data);
  } catch (e) {
    respondError(res, e);
  }
};
