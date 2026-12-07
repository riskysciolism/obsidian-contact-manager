const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPlugin, makeView } = require("./helpers/env");

test("Seitenleiste rendert den Graphen über dieselbe svg-Methode", async () => {
  const { plugin } = loadPlugin();
  const view = makeView(plugin);
  await view.render();
  const svg = view.contentEl.querySelector("svg.cg-svg");
  assert.ok(svg, "kein SVG im Seitenleisten-Graphen");
  assert.ok(view.contentEl.querySelector(".cg-node"), "keine Knoten im Seitenleisten-Graphen");
  assert.ok(view.contentEl.querySelector(".cg-edge"), "keine Kanten im Seitenleisten-Graphen");
});

test("Klick auf Platzhalter legt Kontakt mit Frontmatter, Karte und Rückrichtungen an", async () => {
  const { loadPlugin, makeView, CONTACT_FOLDER } = require("./helpers/env");
  const SELF = `---
type: contact
friends:
  - "[[Neu Person]]"
---
`;
  const OTHER = `---
type: contact
neighbors:
  - "[[Neu Person]]"
---
`;
  const env = loadPlugin({
    settings: {
      selfNote: "Ich Selbst",
      folder: CONTACT_FOLDER,
      sections: [
        { id: "links", heading: "cg-links", type: "text" },
        { id: "details", heading: "cg-details", type: "text" },
      ],
    },
    files: new Map([
      [`${CONTACT_FOLDER}/Ich Selbst.md`, SELF],
      [`${CONTACT_FOLDER}/Andere Person.md`, OTHER],
    ]),
  });
  const { notes } = env.plugin.buildGraph();
  const view = makeView(env.plugin);
  await view.createGhost("Neu Person", notes);
  const content = env.vault.files.get(`${CONTACT_FOLDER}/Neu Person.md`);
  assert.ok(content, "Kontaktnote wurde nicht angelegt");
  assert.match(content, /type: contact/);
  assert.match(content, /first_name: Neu/);
  assert.match(content, /last_name: Person/);
  assert.match(content, /friends: "\[\[Ich Selbst\]\]"/, "Rückrichtung zum Selbst fehlt");
  assert.match(content, /neighbors: "\[\[Andere Person\]\]"/, "Rückrichtung zum anderen Kontakt fehlt");
  assert.match(content, /relation: .+/, "relation to me fehlt");
  assert.match(content, /circle: friends/, "circle fehlt");
  assert.match(content, /```contact-card/, "Kontaktkarte fehlt");
  assert.match(content, /## cg-links/, "Standardsektionen fehlen");
});
