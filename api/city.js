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
  <link rel="icon" href="/icons/bowl.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@800&amp;family=Inter:wght@400;500;600;700;800&amp;display=swap">
<link rel="stylesheet" href="/ui/app.css"></head>
  <body class="city"><a class="brand" href="/"><img src="/icons/bowl.svg" width="40" height="40" alt="">crave</a> · ${period}<h1>Most craved in ${city}</h1>
  <p>Ranked by the latest order each participating account chose to share this month.</p>${list(summary.top)}
  <h2>Allergy-friendly picks reported by diners</h2>
  ${summary.friendly.length ? list(summary.friendly) : "<p>Not enough reports yet.</p>"}
  <p>Individual experiences vary. These reports do not establish suitability for a particular allergy. estimates only — confirm with staff / talk to your doctor.</p>
  <a href="/">Get your own pick →</a></body></html>`);
};
