const { requireUser } = require("../lib/firebase-auth");
const { store, reserve, respondError, fail } = require("../lib/store");
const { randomUUID } = require("node:crypto");
const { FieldPath } = require("firebase-admin/firestore");

function member(user) {
  return {
    name: (user.name || "Diner").slice(0, 80),
    craving: null, hunger: null, budget: null, submitted: false
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const user = await requireUser(req, res);
  if (!user) return;
  if (user.firebase?.sign_in_provider === "anonymous") {
    return res.status(403).json({ error: "Sign up to use group orders." });
  }
  const { action, sessionId, invite } = req.body || {};
  const uid = user.uid;
  try {
    const db = store();
    const sessions = db.collection("sessions");
    const invites = db.collection("groupInvites");
    if (action === "create") {
      const ref = sessions.doc();
      const code = randomUUID();
      const batch = db.batch();
      batch.create(ref, { createdBy: uid, createdAt: Date.now(), members: { [uid]: member(user) }, result: null });
      batch.create(invites.doc(code), { sessionId: ref.id, expires: Date.now() + 86400000 });
      await batch.commit();
      return res.json({ sessionId: ref.id, invite: code });
    }
    if (action === "join" && typeof invite === "string" && /^[a-f0-9-]{36}$/.test(invite)) {
      const id = await db.runTransaction(async tx => {
        const link = (await tx.get(invites.doc(invite))).data();
        if (!link || link.expires <= Date.now()) fail(403, "Invite is invalid or expired.");
        const ref = sessions.doc(link.sessionId);
        const session = (await tx.get(ref)).data();
        if (!session) fail(403, "Group unavailable.");
        if (!Object.hasOwn(session.members, uid)) {
          if (session.result || session.pending || Object.keys(session.members).length >= 30)
            fail(409, "This group is closed.");
          tx.update(ref, new FieldPath("members", uid), member(user));
        }
        return ref.id;
      });
      return res.json({ sessionId: id });
    }
    if (action !== "confirm" || typeof sessionId !== "string" || !/^[A-Za-z0-9]{20}$/.test(sessionId))
      fail(400, "Invalid group request.");

    const ref = sessions.doc(sessionId);
    const attempt = randomUUID();
    const order = await db.runTransaction(async tx => {
      const session = (await tx.get(ref)).data();
      if (!session || session.createdBy !== uid || !Object.hasOwn(session.members, uid))
        fail(403, "Only the host can confirm.");
      if (session.result) return { result: session.result };
      if (session.pending?.until > Date.now()) fail(409, "Already finding your order.");
      const people = Object.values(session.members);
      if (people.length < 2 || !people.every(m => m.submitted)) fail(409, "Waiting for everyone to submit.");
      await reserve(tx, uid);
      tx.update(ref, { pending: { attempt, until: Date.now() + 90000 } });
      return { people };
    });
    if (order.result) return res.json(order.result);

    async function finish(result) {
      await db.runTransaction(async tx => {
        if ((await tx.get(ref)).data()?.pending?.attempt !== attempt) fail(409, "Order changed.");
        tx.update(ref, { pending: null, result });
      });
    }
    let result;
    try {
      result = await recommend(order.people.map((m, i) =>
        "Diner " + (i + 1) + " wants " + m.craving + " (hunger " + m.hunger + "/10, budget $" + m.budget + ")"));
      if (typeof result?.top?.name !== "string") throw new Error();
    } catch {
      await finish(null);
      fail(502, "Could not find a group pick. Please try again.");
    }
    await finish(result);
    return res.json(result);
  } catch (error) {
    return respondError(res, error);
  }
};

async function recommend(members) {
  var prompt = "You are a group food recommendation AI for an app called Crave.\n\n" +
    "Here are the cravings from everyone in the group:\n" +
    members.join("\n") +
    "\n\nFind the single best dish and restaurant type that satisfies everyone as a compromise. " +
    "You MUST respond with ONLY valid JSON, no markdown, no code blocks. Just raw JSON.\n\n" +
    "Required format:\n" +
    "{\"top\":{\"name\":\"Dish name\",\"reason\":\"2-3 sentences why this works for the whole group\",\"tags\":[\"Tag1\",\"Tag2\",\"Tag3\"]}," +
    "\"restaurant\":{\"name\":\"Type of restaurant\",\"reason\":\"Why this works for the group\"}}";

  var response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(45000),
    headers: {
      "Authorization": "Bearer " + process.env.OPENAI_API_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: "gpt-4o",
      messages: [{ role: "user", content: prompt }],
      max_tokens: 500,
      temperature: 0.3
    })
  });

  if (!response.ok) throw new Error();
  const data = await response.json();
  const text = data.choices[0].message.content;
  return JSON.parse(text.match(/\{[\s\S]*\}/)[0]);
}
