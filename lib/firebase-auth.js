const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");

// Match the web client's Firebase project. ID token verification uses public keys.
const auth = getAuth(initializeApp({ projectId: "crave-2a568" }));

async function requireUser(req, res) {
  const header = req.headers.authorization;
  const match = typeof header === "string" && /^Bearer ([^\s]+)$/i.exec(header);
  if (match) {
    try {
      return await auth.verifyIdToken(match[1]);
    } catch (error) {
      if (!["auth/argument-error", "auth/id-token-expired", "auth/invalid-id-token",
            "auth/id-token-revoked", "auth/user-disabled"].includes(error.code)) {
        console.error("Firebase verification unavailable", error.code);
        res.status(503).json({ error: "Sign-in verification unavailable. Try again." });
        return null;
      }
    }
  }
  res.status(401).json({ error: "Invalid or missing session. Please sign in again." });
  return null;
}

module.exports = { requireUser };
