const { fail, store } = require("./store");
module.exports = async function save(root, batch) {
  if (
    !Array.isArray(batch) ||
    !batch.length ||
    batch.length > 100 ||
    batch.some((item) => typeof item?.id !== "string" || !/^[a-zA-Z0-9-]{15,60}$/.test(item.id))
  )
    fail(400, "Invalid meal list.");
  const refs = batch.map((item) => root.collection("meals").doc(item.id));
  await store().runTransaction(async (tx) => {
    const meals = await tx.getAll(...refs);
    meals.forEach((doc, i) => {
      if (!doc.exists) fail(403, "Meal unavailable.");
      const { time } = doc.data();
      function point(p, min, max) {
        if (
          !Number.isFinite(p?.value) ||
          p.value <= 0 ||
          p.value > 10000 ||
          !Number.isSafeInteger(p.time) ||
          p.time < min ||
          p.time > max ||
          p.time > Date.now()
        )
          fail(400, "Check values and time. Use a reading within two hours after logging.");
        return { value: p.value, time: p.time };
      }
      const { peak, baseline } = batch[i];
      tx.update(doc.ref, {
        glucose: {
          baseline: baseline ? point(baseline, time - 1800000, time) : null,
          peak: point(peak, time + 1, time + 7200000),
        },
      });
    });
  });
};
