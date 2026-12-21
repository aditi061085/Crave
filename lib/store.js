const { initializeApp, cert } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

let database;
function store() {
  if (database) return database;
  const options = { projectId: "crave-2a568" };
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    const key = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "{}");
    if (key.project_id !== options.projectId) throw new Error("Missing or incorrect Firebase credentials");
    options.credential = cert(key);
  }
  database = getFirestore(initializeApp(options, "crave-store"));
  return database;
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function respondError(res, error) {
  if ([400, 403, 409, 429, 502].includes(error.status)) {
    return res.status(error.status).json({ error: error.message });
  }
  console.error("Crave backend unavailable", error.code || error.name);
  return res.status(503).json({ error: "Service unavailable. Please try again later." });
}

// Reserve before the paid call. A failed upstream attempt can still incur cost.
async function reserve(tx, uid) {
  const ref = store().collection("scanUsage").doc(uid);
  const today = new Date().toISOString().slice(0, 10);
  const usage = (await tx.get(ref)).data();
  const count = usage?.day === today ? usage.count : 0;
  if (count >= 15) fail(429, "You've reached today's limit. Try again after midnight UTC.");
  tx.set(ref, { day: today, count: count + 1 });
}

module.exports = { store, reserve, fail, respondError };
