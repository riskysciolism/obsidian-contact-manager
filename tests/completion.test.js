const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPlugin, CONTACT_FOLDER, parseFrontmatter } = require("./helpers/env");

const relationsOnly = (plan) => plan.filter((p) => p.kind === "relation");

test("Vervollständigung schlägt Gegenrichtungen vor", () => {
  const { plugin } = loadPlugin();
  const plan = relationsOnly(plugin.planCompletion());
  const forAlex = plan.find((p) => p.name === "Alex Beispiel" && p.field === "children");
  assert.ok(forAlex, "Alex sollte Kinder ergänzt bekommen");
  assert.ok(forAlex.add.includes("Ich Selbst"));
});

test("Vervollständigung löscht nichts", () => {
  const { plugin } = loadPlugin();
  const plan = plugin.planCompletion();
  for (const item of plan) {
    assert.ok(item.action !== "remove", "Entfernen darf nicht vorgeschlagen werden");
    if (item.kind === "relation") assert.ok(Array.isArray(item.add) && item.add.length > 0);
  }
});

test("Vervollständigung ist nach dem Anwenden leer (Idempotenz)", async () => {
  const { plugin, vault } = loadPlugin();
  const before = relationsOnly(plugin.planCompletion());
  assert.ok(before.length > 0, "Fixture sollte offene Gegenrichtungen haben");

  await plugin.applyCompletion(before);
  plugin.refresh();
  plugin._gc = null;

  const after = relationsOnly(plugin.planCompletion());
  assert.deepEqual(after, [], `immer noch offen: ${JSON.stringify(after)}`);
});

test("Anwenden schreibt die Ergänzungen in die Notiz", async () => {
  const { plugin, vault } = loadPlugin();
  const plan = relationsOnly(plugin.planCompletion());
  await plugin.applyCompletion(plan);
  const fm = parseFrontmatter(vault.files.get(`${CONTACT_FOLDER}/Alex Beispiel.md`));
  assert.ok(fm.children && fm.children.includes("[[Ich Selbst]]"), "kinder fehlt bei Alex");
});

test("Großeltern werden aus den Eltern abgeleitet", () => {
  const { plugin } = loadPlugin();
  const plan = relationsOnly(plugin.planCompletion());
  const forKim = plan.find((p) => p.name === "Kim Beispiel" && p.field === "grandparents");
  assert.ok(forKim, "Kim sollte Großeltern bekommen");
  assert.deepEqual(forKim.add, ["Alex Beispiel", "Andrea Beispiel"]);

  const forMe = plan.find((p) => p.name === "Ich Selbst" && p.field === "grandparents");
  assert.ok(forMe, "Ich sollte Großeltern bekommen");
  assert.deepEqual(forMe.add, ["Gisela Beispiel", "Gustav Beispiel"]);
});

test("Onkel und Neffen werden abgeleitet und in die Notiz geschrieben", async () => {
  const kind = (extra) => `---\ntype: contact\n${extra || ""}---\n`;
  const files = new Map([
    [`${CONTACT_FOLDER}/Kind Test.md`, kind(`parents:\n  - "[[Vater Test]]"\nsiblings:\n  - "[[Schwester Test]]"\n`)],
    [`${CONTACT_FOLDER}/Vater Test.md`, kind(`siblings:\n  - "[[Onkel Test]]"\n`)],
    [`${CONTACT_FOLDER}/Schwester Test.md`, kind(`children:\n  - "[[Neffe Test]]"\n`)],
    [`${CONTACT_FOLDER}/Onkel Test.md`, kind()],
    [`${CONTACT_FOLDER}/Neffe Test.md`, kind()],
  ]);
  const { plugin, vault } = loadPlugin({ settings: { selfNote: "Kind Test", folder: CONTACT_FOLDER }, files });
  const plan = relationsOnly(plugin.planCompletion());
  const uncles = plan.find((p) => p.name === "Kind Test" && p.field === "uncles");
  const nephews = plan.find((p) => p.name === "Kind Test" && p.field === "nephews");
  assert.ok(uncles && uncles.add.includes("Onkel Test"), "Onkel von Kind fehlt");
  assert.ok(nephews && nephews.add.includes("Neffe Test"), "Neffe von Kind fehlt");
  assert.ok(plan.some((p) => p.name === "Onkel Test" && p.field === "nephews" && p.add.includes("Kind Test")),
    "Gegenrichtung Onkel -> Neffe fehlt");

  await plugin.applyCompletion(plan.filter((p) => p.name === "Kind Test"));
  plugin.refresh();
  const fm = parseFrontmatter(vault.files.get(`${CONTACT_FOLDER}/Kind Test.md`));
  assert.ok(fm.uncles && fm.uncles.includes("[[Onkel Test]]"), "uncles wurde nicht geschrieben");
  assert.ok(fm.nephews && fm.nephews.includes("[[Neffe Test]]"), "nephews wurde nicht geschrieben");
});
