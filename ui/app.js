const Journal = (() => {
  const $ = (id) => document.getElementById(id),
    dialog = $("workspace"),
    sheet = $("sheet");
  const note = "estimates only — confirm with staff / talk to your doctor.";
  let account,
    state = { meals: [], patterns: [] },
    timer,
    generation = 0;
  const node = (p, text = "", tag = "p", cls = "") =>
    addText(p, cls, text, tag);
  function button(p, label, run, hot = false) {
    const b = node(p, label, "button", "action" + (hot ? " hot" : ""));
    b.type = "button";
    b.onclick = async () => {
      b.disabled = true;
      try {
        await run(b);
      } catch (e) {
        const message = e?.message || "Please try again.";
        if (dialog.open) {
          const msg = node(sheet, message, "p", "error");
          msg.scrollIntoView({ block: "nearest" });
        } else showToast(message);
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  function panel(title) {
    sheet.replaceChildren();
    dialog.classList.remove("full");
    node(sheet, title, "h2");
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    return sheet;
  }
  function field(p, label, type = "text", value = "") {
    const el = node(node(p, label, "label"), "", "input");
    el.type = type;
    el.value = value;
    return el;
  }
  function choice(p, label, values) {
    const el = node(node(p, label, "label"), "", "select");
    for (const value of values) node(el, value, "option");
    return el;
  }
  async function api(body, path = "journal") {
    const user = account;
    if (!user) throw Error("Sign in first.");
    const token = await user.getIdToken();
    const r = await fetch("/api/" + path, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const data = await r.json();
    if (account !== user) throw Error("Account changed.");
    if (!r.ok) throw Error(data.error || "Try again.");
    return data;
  }
  function stop() {
    generation++;
    clearInterval(timer);
    account = null;
    state = { meals: [], patterns: [] };
    sheet.replaceChildren();
    dialog.close();
    $("dietSummary").textContent = "Set your preferences";
    $("wrappedTab").hidden = true;
    $("dietEdit").disabled = true;
    $("tools").replaceChildren();
    $("due").replaceChildren();
  }
  async function load() {
    const version = ++generation;
    const data = await api({ action: "load" });
    if (version !== generation) return;
    state = data;
    home();
    if (location.hash === "#checkin") {
      history.replaceState(null, "", location.pathname);
      const pending = state.meals.find(
        (meal) => !meal.feeling && meal.due <= Date.now(),
      );
      if (pending) check(pending);
      else historyView();
    }
    foreground();
  }
  function start(user) {
    if (location.pathname.replace(/\/$/, "") === "/quiz") {
      account = user;
      return;
    }
    stop();
    account = user;
    const code = new URLSearchParams(location.hash.slice(1)).get("match");
    if (code) match(code);
    load().catch(() => button($("tools"), "Retry loading meals", load));
    timer = setInterval(due, 30000);
  }
  document.addEventListener("visibilitychange", () => {
    if (account && !document.hidden) due();
  });
  function home() {
    const tools = $("tools");
    tools.replaceChildren();
    button(tools, "My meals", historyView);
    const pref = preferences();
    $("dietEdit").disabled = false;
    $("dietSummary").textContent =
      [pref.allergies, pref.diet, ...pref.modes].filter(Boolean).join(" · ") ||
      "Set your preferences";
    wrapped(tools);
    const latest = tools.querySelector(".hot");
    $("wrappedTab").hidden = !latest;
    $("wrappedTab").onclick = () => latest?.click();
    button(tools, "Food preferences", profile);
    button(tools, "Server card", serverCard);
    button(tools, "Match a friend", () => quiz("host"));
    button(tools, "Craving quiz", () => quiz("public"));
    button(tools, "Glucose journal", glucose);
    due();
  }
  function profile() {
    const p = panel("Food preferences");
    const allergies = field(p, "Allergies", "text", state.profile.allergies);
    const diet = field(p, "Diet and restrictions", "text", state.profile.diet);
    allergies.maxLength = diet.maxLength = 300;
    const modes = [];
    for (const mode of [
      "Pregnancy",
      "Low-FODMAP",
      "Gout",
      "Kidney-friendly",
      "Halal",
      "Kosher",
      "Vegetarian",
      "Vegan",
    ]) {
      const label = node(p, "", "label"),
        box = node(label, "", "input");
      box.type = "checkbox";
      box.value = mode;
      box.checked = state.profile.modes.includes(mode);
      modes.push(box);
      label.append(mode);
    }
    node(
      p,
      "These preferences are stored privately and sent to OpenAI for recommendations and translations. " +
        note,
    );
    button(
      p,
      "Save preferences",
      async () => {
        await api({
          action: "profile",
          diet: diet.value.trim(),
          allergies: allergies.value.trim(),
          modes: modes.filter((x) => x.checked).map((x) => x.value),
        });
        await load();
        dialog.close();
        showToast("Saved");
      },
      true,
    );
  }
  function serverCard() {
    const p = panel("For the kitchen");
    dialog.classList.add("full");
    const a = state.profile.allergies || "Not specified";
    const d =
      [state.profile.diet, ...state.profile.modes].filter(Boolean).join(", ") ||
      "Not specified";
    const languages = choice(p, "Show in", [
      "English",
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
    ]);
    const target = node(p, "", "section", "kitchen");
    const original = {
      allergies: "Allergies · " + a,
      diet: "Diet · " + d,
      question: "Please check ingredients and cross-contact with the kitchen.",
    };
    function show(card) {
      target.replaceChildren();
      target.dir = "auto";
      node(target, card.allergies, "h3");
      node(target, card.diet, "h3");
      node(target, card.question);
      if (card !== original)
        node(target, original.allergies + " / " + original.diet);
    }
    show(original);
    languages.onchange = async () => {
      const language = languages.value;
      show(original);
      if (language === "English") return;
      languages.disabled = true;
      node(target, "Translating…");
      try {
        show(await api({ language, allergies: a, diet: d }, "translate"));
      } catch {
        show(original);
        node(target, "Could not translate. Showing original.");
      } finally {
        languages.disabled = false;
      }
    };
    node(p, "Check the translation before relying on it. " + note);
    node(p, "crave", "strong", "brand");
  }
  function personality(text) {
    const labels = [
      [/chees|pizza|queso/i, "The Cheese Chaser"],
      [/spic|chili|chilli|hot sauce/i, "The Spice Seeker"],
      [/sweet|dessert|cake/i, "The Sweet Tooth"],
      [/crunch|crisp|fried/i, "The Crunch Hunter"],
      [/fresh|salad|fruit/i, "The Garden Explorer"],
      [/soup|noodle|comfort/i, "The Comfort Collector"],
    ];
    return (
      labels.find(([test]) => test.test(text))?.[1] || "The Flavor Explorer"
    );
  }
  const month = (t) =>
    new Date(t).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  function wrapped(p) {
    const groups = new Map();
    for (const m of state.meals) {
      const k = month(m.time);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(m);
    }
    for (const [k, meals] of groups)
      if (meals.length >= 3)
        button(p, k + " Wrapped", () => slides(k, meals), true);
  }
  function slides(k, meals) {
    const p = panel("Crave Wrapped");
    node(p, k + " · Swipe to explore");
    const track = node(p, "", "div", "slides");
    function page(label, big, caption) {
      const card = node(track, "", "article");
      node(card, label);
      node(card, big, "h3");
      node(card, caption);
      return card;
    }
    function top(key) {
      const counts = new Map();
      for (const m of meals) {
        const v = m[key].trim().toLowerCase();
        counts.set(v, 1 + (counts.get(v) || 0));
      }
      return [...counts].sort((a, b) => b[1] - a[1])[0][0];
    }
    const craving = top("craving"),
      title = personality(craving);
    page("01   /   TIMES EATEN OUT", meals.length, "Top craving · " + craving);
    page(
      "02   /   TOP CUISINE",
      top("cuisine"),
      "Most adventurous pick · " +
        meals.reduce((a, b) => (a.adventure >= b.adventure ? a : b)).name,
    );
    const tracked = meals.filter((m) => m.feeling);
    if (tracked.length >= 3)
      page(
        "03   /   YOUR CHECK-INS",
        tracked.filter((m) => m.feeling.includes("satisfied")).length +
          " of " +
          tracked.length,
        "Meals you marked satisfying. " + note,
      );
    const last = page("YOUR CRAVING PERSONALITY", title, "Crave · " + k);
    button(last, "Share my Story", () =>
      previewPick(title, false, k.toUpperCase() + " WRAPPED"),
    );
    const nav = node(p, "", "div", "row");
    for (const [label, n] of [
      ["Previous", -1],
      ["Next", 1],
    ])
      button(nav, label, () =>
        track.scrollBy({ left: n * track.clientWidth, behavior: "smooth" }),
      );
  }
  function due() {
    const el = $("due");
    el.replaceChildren();
    const pending = state.meals.filter(
      (m) => !m.feeling && m.due <= Date.now(),
    );
    if (pending.length)
      button(
        el,
        "Check in · " +
          pending[0].name +
          (pending.length > 1 ? " +" + (pending.length - 1) : ""),
        () => check(pending[0]),
      );
  }
  const pattern = (x) =>
    x.ingredient +
    " · " +
    x.feeling +
    " after " +
    x.count +
    " of " +
    x.total +
    " meals";
  function showMemory(parent) {
    const insight = state.patterns?.[0];
    if (!insight) return;
    const card = node(parent, "", "aside", "memory");
    node(card, "Crave remembers", "strong");
    node(card, pattern(insight), "p");
  }
  function historyView() {
    const p = panel("My meals");
    if (account.isAnonymous)
      node(
        p,
        "Guest history stays with this browser session. Signing out or clearing browser data can make it inaccessible.",
      );
    node(p, "Personal observations, not causes. " + note);
    state.patterns.forEach((x) => node(p, pattern(x), "div", "panel"));
    if (!state.meals.length)
      node(p, "Tap “I ordered this” on a pick to start your journal.");
    for (const m of state.meals) {
      const card = node(p, "", "div", "panel");
      node(card, m.name, "strong");
      node(card, m.cuisine + " · " + new Date(m.time).toLocaleString());
      node(card, "Estimated ingredients · " + m.ingredients.join(", "));
      if (m.feeling) node(card, m.feeling.join(" · "));
      else if (m.due <= Date.now()) button(card, "Check in", () => check(m));
      else {
        node(card, "Check in at " + new Date(m.due).toLocaleTimeString());
        if (
          state.pushEnabled &&
          state.vapid &&
          "Notification" in window &&
          "PushManager" in window &&
          "serviceWorker" in navigator
        )
          button(card, "Set reminder", () => reminders(m.id));
      }
    }
  }
  function check(m) {
    const p = panel("How did that make you feel?");
    node(p, m.name + " · " + new Date(m.time).toLocaleString());
    const answers = [];
    const rows = [
      ["Energy", "energized", "steady", "tired"],
      ["Digestion", "bloated", "comfortable"],
      ["Fullness", "satisfied", "hungry"],
      ["Craving more later?", "more", "no more"],
    ];
    rows.forEach(([label, ...opts], i) => {
      node(p, label);
      const row = node(p, "", "div", "row");
      for (const opt of opts)
        button(row, opt, (b) => {
          answers[i] = opt;
          for (const item of row.children)
            item.setAttribute("aria-pressed", String(item === b));
        });
    });
    button(
      p,
      "Save check-in",
      async () => {
        if (answers.filter(Boolean).length !== 4)
          throw Error("Choose one answer in each row.");
        await api({ action: "check", id: m.id, feeling: answers });
        await load();
        dialog.close();
        showToast("Check-in saved");
      },
      true,
    );
    node(p, note);
  }
  async function reminders(id) {
    if ((await Notification.requestPermission()) !== "granted")
      throw Error("You can still check in on the home screen.");
    const sdk =
      await import("https://www.gstatic.com/firebasejs/10.11.0/firebase-messaging.js");
    const messaging = sdk.getMessaging(window.craveFirebase);
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) =>
        setTimeout(
          () => reject(Error("Notifications unavailable. Check in from Home.")),
          12000,
        ),
      ),
    ]);
    const token = await sdk.getToken(messaging, {
      vapidKey: state.vapid,
      serviceWorkerRegistration: registration,
    });
    await api({ action: "notify", id, token });
    foreground();
    dialog.close();
    showToast("Reminder scheduled");
  }
  let listening = false;
  async function foreground() {
    if (
      listening ||
      !state.vapid ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    )
      return;
    try {
      const sdk =
        await import("https://www.gstatic.com/firebasejs/10.11.0/firebase-messaging.js");
      if (!listening && (await sdk.isSupported())) {
        sdk.onMessage(sdk.getMessaging(window.craveFirebase), () => {
          if (account) {
            due();
            showToast("Time for a meal check-in");
          }
        });
        listening = true;
      }
    } catch {
      /* The in-app check-in works without push. */
    }
  }
  function order(container, id, index, group = false) {
    if (!id) return;
    button(container, "I ordered this", async (b) => {
      if (b.dataset.saved) {
        historyView();
        return;
      }
      await api({ action: "order", id, index, group });
      await load();
      for (const other of container.querySelectorAll(".order-meal"))
        other.hidden = other !== b;
      b.dataset.saved = "1";
      b.textContent = "Meal logged · View";
      const p = panel("Meal logged");
      node(
        p,
        "Come back in two hours for a quick check-in. You’ll see it on your home screen even without notifications.",
      );
      if (
        state.pushEnabled &&
        state.vapid &&
        "Notification" in window &&
        "serviceWorker" in navigator &&
        "PushManager" in window
      )
        button(p, "Remind me in two hours", () => reminders(id), true);
      else if (state.pushEnabled && state.vapid)
        node(
          p,
          "On iPhone, use Share → Add to Home Screen and open Crave from the icon.",
        );
      button(p, "View meals", historyView);
      button(p, "Contribute to a city list", () => {
        const box = panel("City picks");
        node(
          box,
          "Optional. Your latest vote per city this month replaces your earlier one. Only popular dish categories appear publicly. No names or individual dietary details are published.",
        );
        const city = choice(box, "City", ["Choose a city", ...state.cities]);
        const label = node(box, "", "label"),
          friendly = node(label, "", "input");
        friendly.type = "checkbox";
        label.append("Staff accommodated my allergy for this dish");
        button(
          box,
          "Submit my vote",
          async () => {
            if (!city.selectedIndex) throw Error("Pick a city first.");
            await api({
              action: "city",
              id,
              city: city.value,
              friendly: friendly.checked,
            });
            panel("Vote saved");
            node(
              box,
              "Lists open at 20 participating accounts. Each published category needs at least five votes.",
            );
          },
          true,
        );
      });
    }).classList.add("order-meal");
  }
  const questions = [
    [
      "What sounds good?",
      "Spicy noodles",
      "Cheesy pasta",
      "Fresh sushi",
      "Crunchy tacos",
    ],
    ["Pick a sauce", "Chili lime", "Pesto", "Miso", "Salsa verde"],
    ["Choose a side", "Papaya salad", "Garlic bread", "Edamame", "Street corn"],
    ["What texture wins?", "Silky", "Creamy", "Light", "Crispy"],
    ["Last bite?", "Mango rice", "Tiramisu", "Mochi", "Churros"],
  ];
  function quiz(mode, code) {
    const picks = [];
    function ask(i) {
      const [q, ...answers] = questions[i];
      const p = panel(
        mode === "public" ? "What’s your craving personality?" : "Taste match",
      );
      node(p, "30 seconds · " + (i + 1) + " / 5");
      node(p, q, "strong");
      for (const [n, answer] of answers.entries())
        button(p, answer, async () => {
          picks[i] = n;
          if (i < 4) return ask(i + 1);
          if (mode === "public") {
            const counts = [0, 1, 2, 3].map(
              (j) => picks.filter((v) => v === j).length,
            );
            const title = [
              "The Spice Seeker",
              "The Cheese Chaser",
              "The Garden Explorer",
              "The Crunch Hunter",
            ][counts.indexOf(Math.max(...counts))];
            const result = panel(title);
            node(result, "Your 30-second craving personality. Just for fun!");
            button(
              result,
              "Share my result",
              () => previewPick(title, false, "MY CRAVING PERSONALITY"),
              true,
            );
            node(result, "Try Crave", "a", "btn-maps").href = "/";
            button(result, "Play again", () => quiz("public"));
          } else if (mode === "host") {
            const link = await api(
              { action: "create", answers: picks },
              "friends",
            );
            location.hash = "match=" + link.code;
            match(link.code);
          } else {
            const answer = await api(
              { action: "answer", code, answers: picks },
              "friends",
            );
            match(code, answer);
          }
        });
    }
    ask(0);
  }
  let poll;
  dialog.addEventListener("close", () => {
    clearTimeout(poll);
    if (location.pathname.startsWith("/quiz")) location.replace("/");
  });
  async function match(code, data) {
    clearTimeout(poll);
    const p = panel("Taste match");
    try {
      data = data || (await api({ action: "status", code }, "friends"));
      if (!dialog.open) return;
      if (data.quiz) return quiz("friend", code);
      if (data.result) {
        node(p, data.result.score + "% food-compatible", "strong");
        node(
          p,
          "Try " +
            data.result.cuisine +
            " together. Based on shared quiz answers, just for fun.",
        );
        node(p, "Open Crave", "a", "btn-maps").href = "/";
        return;
      }
      node(
        p,
        "Send this link to one friend. Your score appears when they finish. Save the link to return within 48 hours.",
      );
      const url = location.origin + "/#match=" + code;
      const input = field(p, "Private link", "text", url);
      input.readOnly = true;
      button(
        p,
        "Copy link",
        async (b) => {
          await navigator.clipboard.writeText(url);
          b.textContent = "Copied";
        },
        true,
      );
      const refresh = button(p, "Check for results", () => match(code));
      async function tick() {
        if (!dialog.open || !refresh.isConnected) return;
        try {
          const info = await api({ action: "status", code }, "friends");
          if (!refresh.isConnected) return;
          if (info.result) return match(code, info);
          poll = setTimeout(tick, 12000);
        } catch {
          refresh.textContent = "Check again";
        }
      }
      poll = setTimeout(tick, 12000);
    } catch (e) {
      node(p, e.message);
    }
  }
  if (location.pathname.replace(/\/$/, "") === "/quiz") quiz("public");
  function glucose() {
    const p = panel("Glucose journal");
    node(p, "Optional · " + note);
    node(
      p,
      "Compare recorded values only. Meal times are when you logged each order. Other factors and missing readings can affect changes.",
    );
    if (!state.meals.length) return node(p, "Log a meal first.");
    const rows = state.meals.filter((m) => m.glucose);
    const change = (g) => g.peak.value - g.baseline.value;
    rows.sort(
      (a, b) =>
        (b.glucose.baseline ? change(b.glucose) : -Infinity) -
        (a.glucose.baseline ? change(a.glucose) : -Infinity),
    );
    if (rows.length)
      node(p, "Largest to smallest recorded change · mg/dL", "strong");
    for (const m of rows) {
      const g = m.glucose;
      const card = node(p, "", "div", "panel");
      node(
        card,
        m.name + " · " + new Date(m.time).toLocaleDateString(),
        "strong",
      );
      node(
        card,
        g.baseline
          ? g.baseline.value +
              " → " +
              g.peak.value +
              " (" +
              (change(g) >= 0 ? "+" : "") +
              change(g).toFixed(1) +
              ")"
          : g.peak.value + " after meal · no baseline",
      );
      button(card, "Remove reading", async () => {
        await api({ action: "clearReading", id: m.id });
        await load();
        glucose();
      });
    }
    const unit = choice(p, "Reading units", ["mg/dL", "mmol/L"]);
    const names = state.meals.map(
      (m) => m.name + " · " + new Date(m.time).toLocaleString(),
    );
    const meal = choice(p, "Meal", names);
    const before = field(p, "At meal start (optional)", "number");
    const after = field(p, "After meal", "number");
    const time = field(
      p,
      "Time of reading",
      "datetime-local",
      new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16),
    );
    node(p, "Saving replaces the selected meal’s previous values.");
    button(
      p,
      "Save reading",
      async () => {
        const m = state.meals[meal.selectedIndex];
        const baseline = before.value
          ? { time: m.time, value: Glucose.normalize(before.value, unit.value) }
          : null;
        const peak = {
          time: +new Date(time.value),
          value: Glucose.normalize(after.value, unit.value),
        };
        await saveReadings([{ id: m.id, baseline, peak }]);
      },
      true,
    );
    node(p, "Import monitor CSV", "h3");
    node(
      p,
      "Use local time or ISO timestamps. Closest baseline within 30 min before, highest recorded value within two hours after, stopping at the next logged meal. Only linked pairs or post-meal values are saved.",
    );
    const file = field(p, "CSV file", "file");
    file.accept = ".csv,text/csv";
    const area = node(p, "", "div");
    file.onchange = unit.onchange = () => area.replaceChildren();
    button(p, "Read CSV", async () => {
      const f = file.files[0];
      if (!f || f.size > 5000000) throw Error("Choose a CSV under 5 MB.");
      area.replaceChildren();
      const [headers, ...data] = Glucose.parse(await f.text());
      const columns = headers.map((h, i) => i + 1 + " · " + h);
      const t = choice(area, "Timestamp or date", columns);
      t.selectedIndex = Math.max(
        0,
        headers.findIndex((x) => /timestamp|date|time/i.test(x)),
      );
      const clock = choice(area, "Separate time column", [
        "Already included",
        ...columns,
      ]);
      const v = choice(area, "Glucose column", columns);
      v.selectedIndex = Math.max(
        0,
        headers.findIndex((x) => /glucose|mg\/dl|mmol|reading/i.test(x)),
      );
      const format = choice(area, "Non-ISO date order", [
        "Month first",
        "Day first",
      ]);
      const preview = node(area, "", "div");
      for (const el of [clock, t, v, format])
        el.onchange = () => preview.replaceChildren();
      button(area, "Preview matches", () => {
        preview.replaceChildren();
        if (
          (/mmol/i.test(headers[v.selectedIndex]) && unit.value !== "mmol/L") ||
          (/mg\s*\/\s*dl/i.test(headers[v.selectedIndex]) &&
            unit.value !== "mg/dL")
        )
          throw Error(
            "Choose the units shown in the CSV header and read the file again.",
          );
        const points = data
          .map((r) => ({
            time: Glucose.timestamp(
              (r[t.selectedIndex] || "") +
                (clock.selectedIndex ? " " + r[clock.selectedIndex - 1] : ""),
              format.value,
            ),
            value: Glucose.normalize(r[v.selectedIndex], unit.value),
          }))
          .filter(
            (x) =>
              Number.isFinite(x.time) &&
              Number.isFinite(x.value) &&
              x.time <= Date.now(),
          );
        const batch = Glucose.link(state.meals, points);
        node(
          preview,
          points.length +
            " usable rows · " +
            batch.length +
            " matched meals. Values shown in mg/dL.",
        );
        for (const item of batch)
          node(
            preview,
            state.meals.find((m) => m.id === item.id).name +
              " · " +
              new Date(item.peak.time).toLocaleString() +
              " · " +
              (item.baseline?.value ?? "—") +
              " → " +
              item.peak.value,
          );
        if (batch.length)
          button(
            preview,
            "Replace readings for these meals",
            () => saveReadings(batch),
            true,
          );
      });
    });
  }
  async function saveReadings(batch) {
    for (let i = 0; i < batch.length; i += 100)
      await api({ action: "readings", batch: batch.slice(i, i + 100) });
    await load();
    glucose();
  }
  function preferences() {
    return state.profile || { diet: "", allergies: "", modes: [] };
  }
  return { start, stop, order, preferences, profile, showMemory };
})();
