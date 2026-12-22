const guides = {
  Pregnancy:
    "Flag raw fish, deli meat, soft or unpasteurized cheese and runny eggs. Prefer thoroughly cooked items. Ask about pasteurization.",
  "Low-FODMAP":
    "Check garlic, onion, wheat, lactose, sweeteners and portion size. Ask about sauces and seasonings.",
  Gout: "Prefer lower-purine options. Flag organ meats, red meat, high-purine seafood and meat extracts.",
  "Kidney-friendly":
    "Seek lower sodium, potassium and phosphorus. Ask about quantities and additives. Individual limits vary.",
  Halal: "Avoid pork, alcohol and unverified meat. Ask about halal certification and preparation.",
  Kosher: "Avoid pork, shellfish and meat with dairy. Ask about kosher certification and preparation.",
  Vegetarian: "Exclude meat, fish, poultry, gelatin and animal stock.",
  Vegan: "Exclude all animal products including dairy, eggs and honey.",
};
const exclude = {
  Pregnancy:
    /\b(raw fish|sashimi|deli meat|unpasteurized|soft cheese|runny eggs?|prosciutto|brie|camembert)\b/i,
  "Low-FODMAP": /\b(onions?|garlic|honey)\b/i,
  Gout: /\b(liver|kidneys?|sardines?|anchov\w*|organ meat)\b/i,
  "Kidney-friendly": /\b(soy sauce|processed meat|salted bacon)\b/i,
  Halal: /\b(pork|bacon|ham|prosciutto|wine|beer|alcohol|lard)\b/i,
  Kosher: /\b(pork|bacon|ham|shrimp|crab|lobster|shellfish|clam|oyster|lard)\b/i,
  Vegetarian:
    /\b(chicken|steak|meat|pork|beef|fish|bacon|ham|salmon|tuna|shellfish|shrimp|gelatin|lamb|duck|turkey|anchov\w*)\b/i,
  Vegan: /\b(eggs?|milk|butter|cream|cheese|honey|yogurt|whey|paneer|ghee|dairy)\b/i,
};
const aliases = {
  peanut: ["peanut", "groundnut"],
  dairy: ["milk", "cream", "butter", "cheese", "whey", "yogurt"],
  gluten: ["wheat", "barley", "rye"],
  shellfish: ["shrimp", "prawn", "crab", "lobster", "clam"],
  nuts: ["peanut", "almond", "cashew", "walnut", "pistachio"],
};
function blocked(dish, p) {
  if (!dish || dish.conflict === true || !Array.isArray(dish.ingredients) || !dish.ingredients.length ||
      !dish.ingredients.every((item) => typeof item === "string" && item.trim()))
    return true;
  const text = [dish.name, ...dish.ingredients].join(" ").toLowerCase();
  const modes = p.modes || [];
  if (
    modes.some((k) => exclude[k]?.test(text)) ||
    (modes.includes("Vegan") && exclude.Vegetarian.test(text))
  )
    return true;
  return [p.savedAllergies, p.allergies]
    .flat()
    .filter(Boolean)
    .some((a) =>
      a
        .toLowerCase()
        .split(/[,;\/]/)
        .some((part) => {
          const key = part.trim().replace(/s$/, "");
          return (
            key.length > 1 &&
            [key, ...(aliases[key] || []), ...(aliases[key + "s"] || [])].some((word) =>
              text.includes(word),
            )
          );
        }),
    );
}
const policy =
  "Apply every listed diet and allergy as a hard constraint. Flag preparation questions briefly. If uncertain about compatibility with stated restrictions return conflict true. Never guarantee certification or nutrient levels. Mode guidance: " +
  JSON.stringify(guides);
module.exports = { guides, blocked, policy };
