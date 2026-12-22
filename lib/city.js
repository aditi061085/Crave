// Only pre-approved labels can reach public pages. No raw text, IDs or allergy lists.
const cities = [
  "Austin",
  "New York",
  "Chicago",
  "Seattle",
  "Portland",
  "San Francisco",
  "Los Angeles",
  "Miami",
  "Boston",
  "Denver",
  "Houston",
  "Atlanta",
  "Washington DC",
  "Dallas",
  "Philadelphia",
  "San Diego",
  "Richmond",
  "Arlington",
  "London",
  "Toronto",
  "Paris",
  "Tokyo",
];
const slug = (x) => x.toLowerCase().replaceAll(" ", "-");
const dishes = [
  "Tacos",
  "Burrito",
  "Ramen",
  "Pho",
  "Pizza",
  "Sushi",
  "Pad Thai",
  "Curry",
  "Biryani",
  "Salad",
  "Burger",
  "Fried Rice",
  "Pasta",
  "Falafel",
  "Shawarma",
  "Dumplings",
  "Poke Bowl",
  "Soup",
  "Sandwich",
  "Dosa",
  "Bibimbap",
  "Steak",
  "Grilled Chicken",
  "Risotto",
  "Noodles",
];
const month = () => new Date().toISOString().slice(0, 7);
function category(name) {
  const normalized = name.toLowerCase().replace(/[^a-z ]/g, " ");
  return dishes.find((d) => new RegExp("\\b" + d.toLowerCase().replace(/s$/, "") + "s?\\b").test(normalized));
}
function summarize(votes) {
  if (votes.length < 20) return null;
  const rank = (rows) =>
    dishes
      .map((d) => ({ dish: d, n: rows.filter((v) => v.dish === d).length }))
      .filter((x) => x.n >= 5)
      .sort((a, b) => b.n - a.n)
      .slice(0, 10)
      .map((x) => x.dish);
  const top = rank(votes);
  return top.length ? { top, friendly: rank(votes.filter((v) => v.friendly === true)) } : null;
}
module.exports = { cities, slug, month, category, summarize };
