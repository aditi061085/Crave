const { requireUser } = require("../lib/firebase-auth");
const { store, fail, respondError, reserve } = require("../lib/store");
const { ai } = require("../lib/ai");
module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).end();
  const user = await requireUser(req, res);
  if (!user) return;
  try {
    const { diet, allergies, language } = req.body || {};
    if (
      ![diet, allergies, language].every((x) => typeof x === "string" && x.length <= 500) ||
      ![
        "Spanish",
        "French",
        "Italian",
        "German",
        "Japanese",
        "Korean",
        "Mandarin",
        "Arabic",
        "Portuguese",
        "Hindi",
        "Thai",
      ].includes(language)
    )
      fail(400, "Check the card fields.");
    await store().runTransaction((tx) => reserve(tx, user.uid));
    const card = await ai(
      "Translate these restaurant card fields verbatim into " +
        language +
        ". Preserve every restriction, negation and allergy. Translate labels and the question Please check ingredients and cross-contact with the kitchen. Return {allergies:label plus list,diet:label plus list,question:string}.",
      { diet, allergies },
      null,
      null,
      1200,
    );
    if (![card.diet, card.allergies, card.question].every((v) => typeof v === "string" && v.trim()))
      fail(502, "Please use the original card.");
    res.json({ diet: card.diet, allergies: card.allergies, question: card.question });
  } catch (e) {
    respondError(res, e);
  }
};
