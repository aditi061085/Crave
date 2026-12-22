const { blocked, policy } = require("../lib/diet");
const { requireUser } = require("../lib/firebase-auth");
const { store, reserve, respondError, fail } = require("../lib/store");
const { randomUUID } = require("node:crypto");
const { FieldPath, Timestamp } = require("firebase-admin/firestore");

const { ai } = require("../lib/ai");
function active(session) {
  if (!session?.expiresAt || session.expiresAt.toMillis() <= Date.now())
    fail(403, "Group expired or unavailable.");
}
function member() {
  return {
    name: "Diner",
    submitted: false,
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const user = await requireUser(req, res);
  if (!user) return;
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
      const expiresAt = Timestamp.fromMillis(Date.now() + 48 * 3600000);
      batch.create(ref, {
        expiresAt,
        createdBy: uid,
        createdAt: Date.now(),
        members: { [uid]: member() },
        result: null,
      });
      batch.create(invites.doc(code), { sessionId: ref.id, expiresAt });
      await batch.commit();
      return res.json({ sessionId: ref.id, invite: code });
    }
    if (action === "join" && typeof invite === "string" && /^[a-f0-9-]{36}$/.test(invite)) {
      const id = await db.runTransaction(async (tx) => {
        const link = (await tx.get(invites.doc(invite))).data();
        active(link);
        const ref = sessions.doc(link.sessionId);
        const session = (await tx.get(ref)).data();
        active(session);
        if (!Object.hasOwn(session.members, uid)) {
          if (
            session.result ||
            session.pending?.until > Date.now() ||
            Object.keys(session.members).length >= 30
          )
            fail(409, "This group is closed.");
          tx.update(ref, new FieldPath("members", uid), member());
        }
        return ref.id;
      });
      return res.json({ sessionId: id });
    }
    if (
      !["confirm", "submit"].includes(action) ||
      typeof sessionId !== "string" ||
      !/^[A-Za-z0-9]{20}$/.test(sessionId)
    )
      fail(400, "Invalid group request.");

    const ref = sessions.doc(sessionId);
    const entries = ref.collection("entries");
    if (action === "submit") {
      const { name, craving, diet, allergies, hunger, budget } = req.body;
      if (
        ![name, craving, diet, allergies].every((x) => typeof x === "string" && x.length <= 300) ||
        !name.trim() ||
        name.length > 50 ||
        !craving.trim() ||
        !Number.isInteger(hunger) ||
        hunger < 1 ||
        hunger > 10 ||
        ![10, 20, 35, 50].includes(budget)
      )
        fail(400, "Check your details.");
      const {
        diet: savedDiet = "",
        allergies: savedAllergies = "",
        modes = [],
      } = (await db.collection("journals").doc(uid).get()).data() || {};
      await db.runTransaction(async (tx) => {
        const s = (await tx.get(ref)).data();
        active(s);
        if (!Object.hasOwn(s.members, uid) || s.result || s.members[uid].submitted)
          fail(403, "Cannot submit.");
        tx.create(entries.doc(uid), {
          savedDiet,
          savedAllergies,
          modes,
          craving,
          diet,
          allergies,
          hunger,
          budget,
          expiresAt: s.expiresAt,
        });
        tx.update(ref, new FieldPath("members", uid), { name: name.trim(), submitted: true });
      });
      return res.json({ ok: true });
    }
    const attempt = randomUUID();
    const order = await db.runTransaction(async (tx) => {
      const session = (await tx.get(ref)).data();
      active(session);
      if (!session || session.createdBy !== uid || !Object.hasOwn(session.members, uid))
        fail(403, "Only the host can confirm.");
      if (session.result) return { result: session.result };
      if (session.pending?.until > Date.now()) fail(409, "Already finding your order.");
      const people = Object.values(session.members);
      if (people.length < 2 || !people.every((m) => m.submitted))
        fail(409, "Waiting for everyone to submit.");
      const ids = Object.keys(session.members);
      const prefs = (await tx.getAll(...ids.map((id) => entries.doc(id)))).map((doc) => {
        const { expiresAt, ...input } = doc.data();
        return input;
      });
      await reserve(tx, uid);
      tx.update(ref, { pending: { attempt, until: Date.now() + 90000 } });
      return { people, ids, prefs };
    });
    if (order.result) return res.json(order.result);

    async function finish(result) {
      await db.runTransaction(async (tx) => {
        const latest = (await tx.get(ref)).data();
        active(latest);
        if (latest.pending?.attempt !== attempt) fail(409, "Order changed.");
        tx.update(ref, { pending: null, result });
      });
    }
    let result;
    try {
      const answer = await ai(
        policy +
          ` Pick ONE specific cuisine or restaurant type suitable for all. Respect each diet, allergy, craving and budget. Avoid uncertain ingredients. Never reveal preferences or allergies. If no compatible option, return {"conflict":true}. Otherwise return {"type":"restaurant type","dishes":[{"index":0,"name":"dish","ingredients":["likely ingredient"]}]} with exactly one dish per person, in zero-based input order.`,
        order.prefs,
        null,
        null,
        4500,
      );
      if (answer.conflict || answer.dishes?.some((d, i) => order.prefs[i] && blocked(d, order.prefs[i])))
        result = { conflict: true };
      else {
        if (
          typeof answer.type !== "string" ||
          !answer.type.trim() ||
          !Array.isArray(answer.dishes) ||
          answer.dishes.length !== order.people.length
        )
          throw Error();
        result = {
          type: answer.type.trim().slice(0, 100),
          dishes: answer.dishes.map((dish, i) => {
            if (dish.index !== i || typeof dish.name !== "string" || !dish.name.trim()) throw Error();
            return {
              uid: order.ids[i],
              person: order.people[i].name,
              name: dish.name.trim().slice(0, 120),
              ingredients: Array.isArray(dish.ingredients)
                ? dish.ingredients.filter((x) => typeof x === "string").map(x => x.trim().slice(0, 60)).filter(Boolean).slice(0, 20)
                : [],
            };
          }),
        };
      }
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
