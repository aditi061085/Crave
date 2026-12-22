// Some Node 24 runtimes disable synchronous require(ESM). Keep the locked
// versions and all existing checks, but load jose with native import().
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const fromAdmin = createRequire(require.resolve("firebase-admin/auth"));
const dir = path.dirname(fromAdmin.resolve("jwks-rsa"));
const eager = "const jose = require('jose');";
const lazy = "const jose = await import('jose');";
function adapt(relativePath, before, after) {
  const file = path.join(dir, relativePath);
  const source = fs.readFileSync(file, "utf8");
  if (source.includes(lazy) && !source.includes(eager)) return;
  if (!source.includes(eager) || !source.includes(before)) {
    throw new Error("Review the jwks-rsa compatibility fix for " + relativePath);
  }
  fs.writeFileSync(file, source.replace(eager, "").replace(before, after));
}
const keys = "async function retrieveSigningKeys(jwks) {";
adapt("utils.js", keys, keys + "\n  " + lazy);
const passport = "return function secretProvider(req, rawJwtToken, cb) {\n    let decoded;\n    try {";
adapt("integrations/passport.js", passport,
  passport.replace("return function", "return async function") + "\n      " + lazy);
console.log("Crave: jwks-rsa dynamic imports ready");
