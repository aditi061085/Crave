// Parse and link locally. Keep raw CSV columns, device IDs and notes off the server.
const Glucose = (() => {
  function parse(text) {
    text = text.replace(/^\uFEFF/, "");
    const header =
      text.split(/\r?\n/).find((x) => /glucose|mg\/dl|mmol|reading/i.test(x) && /date|time/i.test(x)) ||
      text.split("\n")[0];
    const delim = [",", ";", "\t"].sort((a, b) => header.split(b).length - header.split(a).length)[0];
    const rows = [];
    let field = "",
      row = [],
      quoted = false;
    for (let i = 0; i <= text.length; i++) {
      const c = text[i] ?? "\n";
      if (c === '"') {
        if (quoted && text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = !quoted;
      } else if (!quoted && (c === delim || c === "\n")) {
        row.push(field.trim());
        field = "";
        if (c === "\n") {
          if (row.some(Boolean)) rows.push(row);
          row = [];
        }
      } else field += c;
    }
    if (quoted) throw Error("Unclosed CSV quotation.");
    const start = rows.findIndex((r) => r.some((x) => /date|time/i.test(x)) && r.length >= 2);
    if (start < 0) throw Error("Use a header with timestamp and glucose columns.");
    return rows.slice(start);
  }
  function timestamp(raw, format) {
    const value = raw.trim();
    if (/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:?\d\d)$/i.test(value)) return Date.parse(value);
    const parts = value.match(
      /^(\d{1,4})[-\/.](\d{1,2})[-\/.](\d{1,4})[ T](\d{1,2}):(\d\d)(?::(\d\d))?\s*(am|pm)?$/i,
    );
    if (!parts) return NaN;
    let [, a, b, c, h, m, s] = parts.map(Number);
    let [year, mon, day] =
      parts[1].length === 4 ? [a, b, c] : format === "Day first" ? [c, b, a] : [c, a, b];
    if (parts[7] && (h < 1 || h > 12)) return NaN;
    if (s > 59) return NaN;
    if (parts[7]) h = (h % 12) + (/pm/i.test(parts[7]) ? 12 : 0);
    const d = new Date(year, mon - 1, day, h, m, s || 0);
    return d.getFullYear() === year &&
      d.getMonth() === mon - 1 &&
      d.getDate() === day &&
      d.getHours() === h &&
      d.getMinutes() === m
      ? +d
      : NaN;
  }
  function normalize(value, unit) {
    const n = Number(String(value).replace(",", "."));
    const v = unit === "mmol/L" ? n * 18 : n;
    return Number.isFinite(v) && v > 0 && v < 10000 ? Math.round(v * 10) / 10 : NaN;
  }
  function link(meals, points) {
    const sorted = [...meals].sort((a, b) => a.time - b.time);
    return sorted
      .map((meal, i) => {
        const before = points
          .filter(
            (p) =>
              p.time >= meal.time - 1800000 &&
              p.time <= meal.time &&
              p.time > (sorted[i - 1]?.time || 0),
          )
          .sort((a, b) => b.time - a.time)[0];
        const after = points.filter(
          (p) =>
            p.time > meal.time &&
            p.time <= meal.time + 7200000 &&
            p.time < (sorted[i + 1]?.time || Infinity),
        );
        if (!after.length) return null;
        const peak = after.reduce((a, b) => (a.value > b.value ? a : b));
        return { id: meal.id, peak, baseline: before || null };
      })
      .filter(Boolean);
  }
  return { parse, timestamp, normalize, link };
})();
