const { store } = require("./store");
const { randomUUID } = require("node:crypto");
function shelf(uid) {
  return store().collection("journals").doc(uid);
}
function clean(x, n = 120) {
  return typeof x === "string" ? x.trim().slice(0, n) : "";
}
async function offer(uid, picks, craving) {
  const id = randomUUID();
  const rows = picks.map((p) => ({
    name: clean(p.name),
    ingredients: [
      ...new Set(
        (Array.isArray(p.ingredients) ? p.ingredients : [])
          .map((x) => clean(x, 60).toLowerCase())
          .filter(Boolean),
      ),
    ].slice(0, 25),
    cuisine: clean(p.cuisine) || "Unspecified",
    craving: clean(craving),
    adventure: Math.min(10, Math.max(0, Number(p.adventure) || 0)),
  }));
  const offers = shelf(uid).collection("offers");
  const obsolete = await offers.where("expiresAt", "<=", new Date()).limit(25).get();
  const batch = store().batch();
  obsolete.forEach((d) => batch.delete(d.ref));
  batch.set(offers.doc(id), { rows, expiresAt: new Date(Date.now() + 86400000) });
  await batch.commit();
  return id;
}
function insights(meals) {
  const counts = new Map();
  for (const m of meals.filter((m) => m.feeling)) {
    // Count each ingredient once per meal, including group picks and older entries.
    const ingredients = new Set(m.ingredients.map((v) => clean(v, 60).toLowerCase()).filter(Boolean));
    for (const ingredient of ingredients) {
      const c = counts.get(ingredient) || {
        total: 0,
        bloated: 0,
        energized: 0,
        satisfied: 0,
        hungry: 0,
        more: 0,
      };
      c.total++;
      for (const k of ["bloated", "energized", "satisfied", "hungry", "more"])
        if (m.feeling.includes(k)) c[k]++;
      counts.set(ingredient, c);
    }
  }
  const results = [];
  for (const [ingredient, c] of counts) {
    for (const k of ["bloated", "energized", "satisfied", "hungry", "more"]) {
      if (c.total >= 3 && c[k] / c.total >= 0.6)
        results.push({
          ingredient,
          feeling: k === "more" ? "craved more" : k,
          count: c[k],
          total: c.total,
        });
    }
  }
  return results.sort((a, b) => b.count - a.count).slice(0, 8);
}
async function history(uid, limit = 500) {
  const docs = await shelf(uid).collection("meals").orderBy("time", "desc").limit(limit).get();
  return docs.docs.map((d) => ({ id: d.id, ...d.data() }));
}
module.exports = { shelf, history, offer, insights, clean };
