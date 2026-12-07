const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPlugin, CONTACT_FOLDER, parseFrontmatter } = require("./helpers/env");

test("Gelöschte Beziehung bleibt nach dem Hinzufügen (reloadRelations) entfernt", async () => {
  const { plugin } = loadPlugin();
  const mod = require("../src/modals");
  const modal = new mod.ContactModal(plugin.app, plugin, { name: "Ich Selbst" });
  await modal.onOpen();

  assert.ok((modal.relations.friends || []).includes("Frieda Freund"), "Fixture: Frieda fehlt");

  /* Simulate removing the relation in the dialog (in memory). */
  modal.relations.friends = modal.relations.friends.filter((n) => n !== "Frieda Freund");
  modal.removed.friends = new Set(["Frieda Freund"]);

  /* Adding a relation triggers a reload from the note (which still has Frieda). */
  await modal.reloadRelations();

  assert.ok(!(modal.relations.friends || []).includes("Frieda Freund"),
    "gelöschte Beziehung kam durch reloadRelations zurück");
});

test("Löschen im Kontaktdialog räumt auch die Gegenseite auf", async () => {
  const A = `---
type: contact
friends:
  - "[[B Test]]"
---
`;
  const B = `---
type: contact
friends:
  - "[[A Test]]"
---
`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/A Test.md`, A],
      [`${CONTACT_FOLDER}/B Test.md`, B],
    ]),
  });
  const mod = require("../src/modals");
  const modal = new mod.ContactModal(env.plugin.app, env.plugin, { name: "A Test" });
  await modal.onOpen();

  assert.ok((modal.relations.friends || []).includes("B Test"), "Fixture: B fehlt");
  modal.relations.friends = [];
  modal.removed.friends = new Set(["B Test"]);

  await modal.save();

  const a = parseFrontmatter(env.vault.files.get(`${CONTACT_FOLDER}/A Test.md`));
  const b = parseFrontmatter(env.vault.files.get(`${CONTACT_FOLDER}/B Test.md`));
  assert.equal(a.friends, undefined, "A.friends sollte entfernt sein");
  assert.equal(b.friends, undefined, "Gegenseite B.friends sollte entfernt sein");
});
