const { blocked, guides, policy } = require("../lib/diet");
const { requireUser } = require("../lib/firebase-auth");

const { store, reserve, respondError } = require("../lib/store");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();

  const user = await requireUser(req, res);
  if (!user) return;

  const { craving, hunger, budget, image, allergies, imageType = "image/jpeg" } = req.body || {};
  if (
    typeof craving !== "string" ||
    !craving.trim() ||
    craving.length > 500 ||
    !Number.isFinite(budget) ||
    !Number.isInteger(hunger) ||
    hunger < 1 ||
    hunger > 10 ||
    (image != null &&
      (typeof image !== "string" ||
        image.length > 4200000 ||
        !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(imageType))) ||
    (allergies != null &&
      (!Array.isArray(allergies) ||
        allergies.length > 40 ||
        allergies.some((item) => typeof item !== "string" || item.length > 300)))
  ) {
    return res.status(400).json({ error: "Check your craving, budget, allergies and photo size." });
  }
  try {
    await store().runTransaction((tx) => reserve(tx, user.uid));
  } catch (error) {
    return respondError(res, error);
  }

  try {
    const { history, insights, offer } = require("../lib/meals");
    const meals = await history(user.uid, 100);
    const offset = Math.max(-840, Math.min(840, Number(req.body.offset) || 0));
    const day = (t) => new Date(t - offset * 60000).toISOString().slice(0, 10);
    const {
      diet = "",
      allergies: savedAllergies = "",
      modes = [],
    } = (await require("../lib/meals").shelf(user.uid).get()).data() || {};
    const context = {
      diet,
      savedAllergies,
      modes,
      craving,
      hunger,
      budget,
      allergies,
      today: meals.filter((m) => day(m.time) === day(Date.now())).map((m) => m.name),
      patterns: insights(meals),
    };
    const result = await require("../lib/ai").ai(
      policy +
        ` Respect all saved dietary restrictions and allergies. For foreign-language menu photos provide a menu array of all readable items as {original,english,explanation}, preserving names and briefly explaining unfamiliar dishes. Include original and translated name for each pick. Pick one dish under budget and up to two alternatives. With a photo use only visible menu items. Exclude allergy conflicts, including hidden ingredients. If uncertain return {"conflict":true}. Consider today's meals for variety and observed check-ins for preferences. Briefly mention relevant patterns as associations only. No causal language. Include estimated ingredient labels, consistent English names including creamy sauce if relevant. Adventure is a playful 1-10 novelty rating. Output {"top":{"name":"","reason":"","tags":[],"cuisine":"","ingredients":[],"adventure":5,"price":"","match":"90%"},"others":[]} with the same fields for all dishes.`,
      context,
      image,
      imageType,
      6000,
    );
    const menu = Array.isArray(result.menu)
      ? result.menu.filter((row) => row && typeof row.english === "string")
      : [];
    const flags = modes.map((k) => k + " · " + guides[k]);
    if (result.conflict || blocked(result.top, context))
      return res.json({ menu, flags, error: "No clear match. Please check ingredients with staff." });
    if (typeof result.top?.name !== "string" || !result.top.name.trim()) throw Error();
    const others = Array.isArray(result.others)
      ? result.others.filter((p) => typeof p?.name === "string" && !blocked(p, context)).slice(0, 2)
      : [];
    const id = await offer(user.uid, [result.top, ...others], craving);
    return res.json({ menu, flags, top: result.top, others, id });
  } catch (e) {
    return respondError(res, e);
  }
};
