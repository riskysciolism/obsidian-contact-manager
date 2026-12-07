const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const i18n = require("../src/i18n");

test("Alle tr()-Schlüssel im Code existieren in de oder en", () => {
  const srcDir = path.join(__dirname, "..", "src");
  const files = fs.readdirSync(srcDir).filter((f) => f.endsWith(".js"));
  const re = /\btr\(\s*["'`]([^"'`$]+)["'`]/g;
  const keys = new Set();
  for (const f of files) {
    const txt = fs.readFileSync(path.join(srcDir, f), "utf8");
    let m;
    while ((m = re.exec(txt))) keys.add(m[1]);
  }
  const missing = [];
  for (const key of keys) {
    i18n.setLocale("en");
    const en = i18n.t(key) !== key;
    i18n.setLocale("de");
    const de = i18n.t(key) !== key;
    if (!en && !de) missing.push(key);
  }
  assert.deepEqual(missing, [], `Fehlende Übersetzungsschlüssel: ${missing.join(", ")}`);
});
