const { cities, slug, month, summarize } = require("../lib/city");
const { store } = require("../lib/store");
module.exports = async (req, res) => {
  const city = cities.find((x) => slug(x) === req.query.city);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  const missing = () => {
    res.setHeader("X-Robots-Tag", "noindex");
    return res.status(404).send("No published list for this city yet.");
  };
  if (!city) return missing();
  const period = month();
  const ref = store()
    .collection("cityMonths")
    .doc(period + "-" + slug(city));
  const data = (await ref.get()).data();
  if (!data || data.total < 20) return missing();
  const summary = summarize(
    (await ref.collection("votes").select("dish", "friendly").get()).docs.map((d) => d.data()),
  );
  if (!summary) return missing();
  res.setHeader("Cache-Control", "public, s-maxage=600");
  const title = "Most craved in " + city + " · " + period + " | Crave";
  const list = (names) => "<ol>" + names.map((name) => "<li>" + name + "</li>").join("") + "</ol>";
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title><meta name="description" content="See this month’s most craved dishes in ${city}, including ${summary.top.slice(0, 3).join(", ")}.">
  <link rel="canonical" href="https://crave4food.com/craved/${slug(city)}">
  <style>body{font:18px/1.55 system-ui;background:#090909;color:#fff;max-width:620px;margin:6vh auto;padding:24px}a,li::marker{color:#ffa675}li{border-bottom:1px solid #333;padding:12px}p{color:#bbb}h1{line-height:1.12}</style></head>
  <body><a href="/">Crave</a> · ${period}<h1>Most craved in ${city}</h1>
  <p>Ranked by the latest order each participating account chose to share this month.</p>${list(summary.top)}
  <h2>Allergy-friendly picks reported by diners</h2>
  ${summary.friendly.length ? list(summary.friendly) : "<p>Not enough reports yet.</p>"}
  <p>Individual experiences vary. These reports do not establish suitability for a particular allergy. estimates only — confirm with staff / talk to your doctor.</p>
  <a href="/">Get your own pick →</a></body></html>`);
};
