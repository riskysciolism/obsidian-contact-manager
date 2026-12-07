const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPlugin, makeView, CONTACT_FOLDER } = require("./helpers/env");

function setup() {
  const files = new Map([
    [`${CONTACT_FOLDER}/Ich Test.md`, `---
type: contact
partner:
  - "[[Partner Test]]"
parents:
  - "[[Mutter Test]]"
  - "[[Vater Test]]"
children:
  - "[[Kind Test]]"
friends:
  - "[[Freund Test]]"
---
`],
    [`${CONTACT_FOLDER}/Partner Test.md`, `---\ntype: contact\n---\n`],
    [`${CONTACT_FOLDER}/Mutter Test.md`, `---\ntype: contact\ngender: w\n---\n`],
    [`${CONTACT_FOLDER}/Vater Test.md`, `---\ntype: contact\ngender: m\n---\n`],
    [`${CONTACT_FOLDER}/Kind Test.md`, `---\ntype: contact\n---\n`],
    [`${CONTACT_FOLDER}/Freund Test.md`, `---\ntype: contact\n---\n`],
  ]);
  const { plugin } = loadPlugin({ files });
  const { notes, rel } = plugin.buildGraph();
  return { plugin, notes, rel };
}

test("Stammbaum-Modus zeigt keine nicht-familiären Beziehungen", () => {
  const { plugin, notes, rel } = setup();
  const w = plugin.walk(rel, notes, "Ich Test", 3, false, true);
  assert.ok(w.found.has("Mutter Test"));
  assert.ok(w.found.has("Vater Test"));
  assert.ok(w.found.has("Kind Test"));
  assert.ok(!w.found.has("Freund Test"), "Freund darf im Stammbaum fehlen");
});

test("Stammbaum: Ahnen oben, Nachkommen unten", () => {
  const { plugin, notes, rel } = setup();
  const w = plugin.walk(rel, notes, "Ich Test", 3, false, true);
  const L = plugin.computeLayout("Ich Test", notes, w.found, w.edges, { tree: true, depth: 3 });
  const y = (n) => L.pos.get(n)[1];
  assert.ok(y("Mutter Test") < y("Ich Test"), "Mutter muss über dem Zentrum liegen");
  assert.ok(y("Vater Test") < y("Ich Test"), "Vater muss über dem Zentrum liegen");
  assert.ok(y("Kind Test") > y("Ich Test"), "Kind muss unter dem Zentrum liegen");
});

test("Partner stehen im Stammbaum direkt nebeneinander", () => {
  const { plugin, notes, rel } = setup();
  const w = plugin.walk(rel, notes, "Ich Test", 3, false, true);
  const L = plugin.computeLayout("Ich Test", notes, w.found, w.edges, { tree: true, depth: 3 });
  const p = L.pos.get("Ich Test"), q = L.pos.get("Partner Test");
  assert.ok(p && q, "Partner fehlt");
  assert.equal(Math.round(p[1]), Math.round(q[1]), "Partner nicht auf gleicher Höhe");
  assert.ok(Math.abs(p[0] - q[0]) <= 210, `Partner zu weit auseinander (dx=${Math.abs(p[0] - q[0])})`);
});

test("Kinder hängen mittig unter dem Elternpaar", () => {
  const { plugin, notes, rel } = setup();
  const w = plugin.walk(rel, notes, "Ich Test", 3, false, true);
  const L = plugin.computeLayout("Ich Test", notes, w.found, w.edges, { tree: true, depth: 3 });
  const f = L.pos.get("Ich Test"), p = L.pos.get("Partner Test"), c = L.pos.get("Kind Test");
  const mid = (f[0] + p[0]) / 2;
  assert.ok(Math.abs(c[0] - mid) < 2, `Kind nicht mittig (c=${c[0]}, mid=${mid})`);
  assert.ok(c[1] > f[1], "Kind nicht unterhalb");
});

test("Stammbaum-Kanten sind orthogonal (Ehe-Linie + Eltern-Elbow, Brücken statt Kurven)", () => {
  const { plugin, notes, rel } = setup();
  const w = plugin.walk(rel, notes, "Ich Test", 3, false, true);
  const svg = plugin.svg("Ich Test", notes, w.found, w.edges, { tree: true, depth: 3, photos: false });
  assert.match(svg, /class="cg-edge cg-marriage"/, "Ehe-Linie fehlt");
  assert.match(svg, /class="cg-edge cg-elbow"/, "Eltern-Elbow fehlt");
});

test("Stammbaum-SVG ist als solcher erkennbar (Klasse, Titel, keine Sektoren)", () => {
  const { plugin, notes, rel } = setup();
  const w = plugin.walk(rel, notes, "Ich Test", 3, false, true);
  const svg = plugin.svg("Ich Test", notes, w.found, w.edges, { tree: true, depth: 3, photos: false });
  assert.match(svg, /class="cg-svg cg-tree"/);
  assert.match(svg, /Stammbaum/, "Titel fehlt");
  assert.doesNotMatch(svg, /class="cg-sector"/, "Sektoren dürfen im Stammbaum nicht erscheinen");
});

test("Seitenleiste rendert im Stammbaum-Modus, wenn treeMode aktiv ist", async () => {
  const env = loadPlugin({ settings: { treeMode: true } });
  const view = makeView(env.plugin);
  await view.render();
  assert.ok(view.contentEl.querySelector("svg.cg-tree"), "kein Stammbaum in der Seitenleiste");
});

test("Stammbaum zeigt auch die Großeltern der Ich-Notiz-Seite", () => {
  /* selfNote is the father; tree mode must still traverse into his parents. */
  const O = `---
type: contact
parents:
  - "[[Vater Test]]"
  - "[[Mutter Test]]"
---
`;
  const V = `---
type: contact
parents:
  - "[[Opa Test]]"
  - "[[Oma Test]]"
---
`;
  const M = `---\ntype: contact\n---\n`;
  const OP = `---\ntype: contact\n---\n`;
  const OM = `---\ntype: contact\n---\n`;
  const env = loadPlugin({
    settings: { selfNote: "Vater Test" },
    files: new Map([
      [`${CONTACT_FOLDER}/O Test.md`, O],
      [`${CONTACT_FOLDER}/Vater Test.md`, V],
      [`${CONTACT_FOLDER}/Mutter Test.md`, M],
      [`${CONTACT_FOLDER}/Opa Test.md`, OP],
      [`${CONTACT_FOLDER}/Oma Test.md`, OM],
    ]),
  });
  const { notes, rel } = env.plugin.buildGraph();
  const w = env.plugin.walk(rel, notes, "O Test", 3, false, true);
  assert.ok(w.found.has("Opa Test"), "väterlicher Großvater fehlt");
  assert.ok(w.found.has("Oma Test"), "väterliche Großmutter fehlt");
});

test("Geschwister des Partners stehen auf der Paar-Ebene", () => {
  const O = `---
type: contact
partner:
  - "[[Partner Test]]"
---
`;
  const P = `---
type: contact
parents:
  - "[[PPa Test]]"
  - "[[PMa Test]]"
siblings:
  - "[[Schwager Test]]"
---
`;
  const PPa = `---\ntype: contact\n---\n`;
  const PMa = `---\ntype: contact\n---\n`;
  const S = `---
type: contact
parents:
  - "[[PPa Test]]"
  - "[[PMa Test]]"
---
`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/O3 Test.md`, O],
      [`${CONTACT_FOLDER}/Partner Test.md`, P],
      [`${CONTACT_FOLDER}/PPa Test.md`, PPa],
      [`${CONTACT_FOLDER}/PMa Test.md`, PMa],
      [`${CONTACT_FOLDER}/Schwager Test.md`, S],
    ]),
  });
  const { notes, rel } = env.plugin.buildGraph();
  const w = env.plugin.walk(rel, notes, "O3 Test", 3, false, true);
  assert.ok(w.found.has("Schwager Test"), "Schwager fehlt");
  const L = env.plugin.computeLayout("O3 Test", notes, w.found, w.edges, { tree: true, depth: 3, inlaws: true });
  const s = L.pos.get("Schwager Test"), p = L.pos.get("Partner Test");
  assert.ok(s && p, "Positionen fehlen");
  assert.equal(Math.round(s[1]), Math.round(p[1]), "Schwager nicht auf Paar-Ebene");
});

test("Kind-Elbow hängt mittig unter dem Elternpaar", () => {
  const OMA = `---
type: contact
partner:
  - "[[Opa Test]]"
---
`;
  const OPA = `---\ntype: contact\n---\n`;
  const KIND = `---
type: contact
parents:
  - "[[Oma Test]]"
  - "[[Opa Test]]"
partner:
  - "[[Schwieger Test]]"
---
`;
  const SCHW = `---\ntype: contact\n---\n`;
  const E1 = `---
type: contact
parents:
  - "[[Kind Test]]"
  - "[[Schwieger Test]]"
---
`;
  const E2 = E1;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/Oma Test.md`, OMA],
      [`${CONTACT_FOLDER}/Opa Test.md`, OPA],
      [`${CONTACT_FOLDER}/Kind Test.md`, KIND],
      [`${CONTACT_FOLDER}/Schwieger Test.md`, SCHW],
      [`${CONTACT_FOLDER}/Enkel1 Test.md`, E1],
      [`${CONTACT_FOLDER}/Enkel2 Test.md`, E2],
    ]),
  });
  const { notes, rel } = env.plugin.buildGraph();
  /* depth 2: the second parent edge (Schwieger->child) is not traversed */
  const w = env.plugin.walk(rel, notes, "Oma Test", 2, false, true);
  const L = env.plugin.computeLayout("Oma Test", notes, w.found, w.edges, { tree: true, depth: 2 });
  const k = L.pos.get("Kind Test"), s = L.pos.get("Schwieger Test");
  const svg = env.plugin.svg("Oma Test", notes, w.found, w.edges, { tree: true, depth: 2, photos: false });
  const m = svg.match(/cg-elbow[^>]*data-b="Enkel1 Test" d="M ([-\d.]+)/);
  assert.ok(m, "kein Elbow zum Enkel");
  const dropX = +m[1];
  const expected = (k[0] + s[0]) / 2;
  assert.ok(Math.abs(dropX - expected) < 2,
    `Elbow hängt nicht am Elternpaar-Mittelpunkt (${dropX} vs ${expected})`);
});

test("Erweitert zeigt Tanten/Onkel, ohne Erweitert nicht", () => {
  const F = `---
type: contact
parents:
  - "[[Mutter2 Test]]"
  - "[[Vater2 Test]]"
partner:
  - "[[Partner2 Test]]"
---
`;
  const M = `---
type: contact
parents:
  - "[[Opa2 Test]]"
  - "[[Oma2 Test]]"
siblings:
  - "[[Tante2 Test]]"
---
`;
  const V = `---\ntype: contact\n---\n`;
  const P = `---\ntype: contact\n---\n`;
  const OP = `---\ntype: contact\n---\n`;
  const OM = `---\ntype: contact\n---\n`;
  const T = `---
type: contact
parents:
  - "[[Opa2 Test]]"
  - "[[Oma2 Test]]"
---
`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/Fokus2 Test.md`, F],
      [`${CONTACT_FOLDER}/Mutter2 Test.md`, M],
      [`${CONTACT_FOLDER}/Vater2 Test.md`, V],
      [`${CONTACT_FOLDER}/Partner2 Test.md`, P],
      [`${CONTACT_FOLDER}/Opa2 Test.md`, OP],
      [`${CONTACT_FOLDER}/Oma2 Test.md`, OM],
      [`${CONTACT_FOLDER}/Tante2 Test.md`, T],
    ]),
  });
  const { notes, rel } = env.plugin.buildGraph();
  const w = env.plugin.walk(rel, notes, "Fokus2 Test", 3, false, true);
  assert.ok(w.found.has("Tante2 Test"), "Tante fehlt im Walk");

  const narrow = env.plugin.computeLayout("Fokus2 Test", notes, w.found, w.edges, { tree: true, depth: 3 });
  assert.ok(!narrow.pos.has("Tante2 Test"), "Tante sollte ohne Erweitert nicht gezeigt werden");

  const wide = env.plugin.computeLayout("Fokus2 Test", notes, w.found, w.edges, { tree: true, depth: 3, extended: true });
  const t = wide.pos.get("Tante2 Test"), m = wide.pos.get("Mutter2 Test");
  assert.ok(t && m, "Tante fehlt mit Erweitert");
  assert.equal(Math.round(t[1]), Math.round(m[1]), "Tante nicht auf Elternebene");
});

test("Schwiegereltern sind standardmäßig eingeklappt, aufklappbar als rechter Block", () => {
  const O = `---
type: contact
parents:
  - "[[OMutter Test]]"
partner:
  - "[[Partner3 Test]]"
---
`;
  const OM = `---\ntype: contact\n---\n`;
  const P = `---
type: contact
parents:
  - "[[PPa3 Test]]"
  - "[[PMa3 Test]]"
---
`;
  const PPa = `---\ntype: contact\n---\n`;
  const PMa = `---\ntype: contact\n---\n`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/O4 Test.md`, O],
      [`${CONTACT_FOLDER}/OMutter Test.md`, OM],
      [`${CONTACT_FOLDER}/Partner3 Test.md`, P],
      [`${CONTACT_FOLDER}/PPa3 Test.md`, PPa],
      [`${CONTACT_FOLDER}/PMa3 Test.md`, PMa],
    ]),
  });
  const { notes, rel } = env.plugin.buildGraph();
  const w = env.plugin.walk(rel, notes, "O4 Test", 3, false, true);

  const collapsed = env.plugin.computeLayout("O4 Test", notes, w.found, w.edges, { tree: true, depth: 3 });
  assert.ok(!collapsed.pos.has("PPa3 Test"), "Schwiegereltern sollten eingeklappt sein");

  const open = env.plugin.computeLayout("O4 Test", notes, w.found, w.edges, { tree: true, depth: 3, inlaws: true });
  const pa = open.pos.get("PPa3 Test"), pm = open.pos.get("PMa3 Test");
  assert.ok(pa && pm, "Schwiegereltern fehlen beim Aufklappen");
  const bloodMax = Math.max(...[...open.pos.entries()]
    .filter(([n]) => n !== "PPa3 Test" && n !== "PMa3 Test")
    .map(([, p]) => p[0]));
  assert.ok(pa[0] > bloodMax && pm[0] > bloodMax, "Schwiegereltern nicht rechts vom Blutbaum");
});

test("Schwiegereltern-Block liegt auf der Partnerseite (auch links)", () => {
  /* Partner "Alpha" sorts before focus "Zeta" -> partner is on the left. */
  const F = `---
type: contact
parents:
  - "[[FMutter Test]]"
partner:
  - "[[Alpha Test]]"
---
`;
  const FM = `---\ntype: contact\n---\n`;
  const A = `---
type: contact
parents:
  - "[[APa Test]]"
  - "[[AMa Test]]"
---
`;
  const APa = `---\ntype: contact\n---\n`;
  const AMa = `---\ntype: contact\n---\n`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/Zeta Test.md`, F],
      [`${CONTACT_FOLDER}/FMutter Test.md`, FM],
      [`${CONTACT_FOLDER}/Alpha Test.md`, A],
      [`${CONTACT_FOLDER}/APa Test.md`, APa],
      [`${CONTACT_FOLDER}/AMa Test.md`, AMa],
    ]),
  });
  const { notes, rel } = env.plugin.buildGraph();
  const w = env.plugin.walk(rel, notes, "Zeta Test", 3, false, true);
  const L = env.plugin.computeLayout("Zeta Test", notes, w.found, w.edges, { tree: true, depth: 3, inlaws: true });
  const pa = L.pos.get("APa Test"), am = L.pos.get("AMa Test");
  assert.ok(pa && am, "Schwiegereltern fehlen");
  const bloodMin = Math.min(...[...L.pos.entries()]
    .filter(([n]) => n !== "APa Test" && n !== "AMa Test")
    .map(([, p]) => p[0]));
  assert.ok(pa[0] < bloodMin && am[0] < bloodMin, "Schwiegereltern nicht links vom Blutbaum");
});

test("Hover hebt den kompletten Pfad inkl. Geschwister-Sprung hervor", () => {
  const P = `---
type: contact
parents:
  - "[[J Vater Test]]"
---
`;
  const J = `---
type: contact
parents:
  - "[[GJ Test]]"
siblings:
  - "[[U Tante Test]]"
---
`;
  const U = `---
type: contact
parents:
  - "[[GJ Test]]"
children:
  - "[[L Cousine Test]]"
---
`;
  const L = `---
type: contact
parents:
  - "[[U Tante Test]]"
---
`;
  const GJ = `---\ntype: contact\n---\n`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/P Test.md`, P],
      [`${CONTACT_FOLDER}/J Vater Test.md`, J],
      [`${CONTACT_FOLDER}/U Tante Test.md`, U],
      [`${CONTACT_FOLDER}/L Cousine Test.md`, L],
      [`${CONTACT_FOLDER}/GJ Test.md`, GJ],
    ]),
  });
  const { notes, rel } = env.plugin.buildGraph();
  const w = env.plugin.walk(rel, notes, "P Test", 3, false, true);
  const svgStr = env.plugin.svg("P Test", notes, w.found, w.edges, { tree: true, depth: 3, photos: false, extended: true });
  const { attachGraphHover } = require("../main.js").__test;
  const host = document.createElement("div");
  host.innerHTML = svgStr;
  const svg = host.querySelector("svg");
  attachGraphHover(svg);

  const node = svg.querySelector('.cg-node[data-name="L Cousine Test"]');
  assert.ok(node, "Ziel-Node fehlt");
  node.dispatchEvent(new window.Event("mouseenter"));

  const onPath = [...svg.querySelectorAll(".cg-node.cg-on-path")]
    .map((n) => n.getAttribute("data-name")).sort();
  assert.deepEqual(onPath,
    ["P Test", "J Vater Test", "U Tante Test", "L Cousine Test"].sort(),
    "Pfad nicht vollständig hervorgehoben");
  assert.ok(svg.querySelector(".cg-elbow.cg-hl"), "keine Elbow-Kante im Pfad hervorgehoben");
});

test("Ehepartner: Ringe und Hochzeitsdatum im Stammbaum", () => {
  const A = `---
type: contact
birthday: 1960-05-05
deathday: 2020-02-02
spouses:
  - "[[Ehe B Test]]"
married_on: 2000-06-01
children:
  - "[[Kind C Test]]"
---
`;
  const B = `---
type: contact
spouses:
  - "[[Ehe A Test]]"
married_on: 2000-06-01
---
`;
  const C = `---\ntype: contact\nparents:\n  - "[[Ehe A Test]]"\n---\n`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/Ehe A Test.md`, A],
      [`${CONTACT_FOLDER}/Ehe B Test.md`, B],
      [`${CONTACT_FOLDER}/Kind C Test.md`, C],
    ]),
  });
  const { notes, rel } = env.plugin.buildGraph();
  const w = env.plugin.walk(rel, notes, "Ehe A Test", 3, false, true);
  const svg = env.plugin.svg("Ehe A Test", notes, w.found, w.edges, { tree: true, depth: 3, photos: false });
  assert.match(svg, /class="cg-rings"/, "Ehe-Ringe fehlen");
  assert.match(svg, /01\.06\.2000/, "Hochzeitsdatum fehlt");
  assert.doesNotMatch(svg, /data-divorced="1"/, "fälschlich geschieden");
});

test("Geschiedener Ehepartner: durchgestrichene Ringe", () => {
  const A = `---
type: contact
ex_spouses:
  - "[[Ex D Test]]"
divorced_on: 2010-01-01
---
`;
  const D = `---
type: contact
ex_spouses:
  - "[[Ehe2 A Test]]"
---
`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/Ehe2 A Test.md`, A],
      [`${CONTACT_FOLDER}/Ex D Test.md`, D],
    ]),
  });
  const { notes, rel } = env.plugin.buildGraph();
  const w = env.plugin.walk(rel, notes, "Ehe2 A Test", 3, false, true);
  const svg = env.plugin.svg("Ehe2 A Test", notes, w.found, w.edges, { tree: true, depth: 3, photos: false });
  assert.match(svg, /data-divorced="1"/, "durchgestrichene Ringe fehlen");
  assert.match(svg, /01\.01\.2010/, "Scheidungsdatum fehlt");
});

test("Geburts- und Sterbedatum stehen in der Node", () => {
  const A = `---
type: contact
birthday: 1960-05-05
deathday: 2020-02-02
---
`;
  const env = loadPlugin({ files: new Map([[`${CONTACT_FOLDER}/Lebens Test.md`, A]]) });
  const { notes, rel } = env.plugin.buildGraph();
  const w = env.plugin.walk(rel, notes, "Lebens Test", 2, false, true);
  const svg = env.plugin.svg("Lebens Test", notes, w.found, w.edges, { tree: true, depth: 2, photos: false });
  assert.match(svg, /\*05\.05\.1960/, "Geburtsdatum fehlt in der Node");
  assert.match(svg, /†02\.02\.2020/, "Sterbedatum fehlt in der Node");
});

test("Erweitert nutzt unendliche Tiefe (auch weit entfernte Verwandte)", async () => {
  const mk = (children) => `---\ntype: contact\n${children ? `children:\n  - "[[${children} Test]]"\n` : ""}---\n`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/A Tiefe Test.md`, mk("B Tiefe")],
      [`${CONTACT_FOLDER}/B Tiefe Test.md`, mk("C Tiefe")],
      [`${CONTACT_FOLDER}/C Tiefe Test.md`, mk("D Tiefe")],
      [`${CONTACT_FOLDER}/D Tiefe Test.md`, mk(null)],
    ]),
  });
  const view = makeView(env.plugin);
  view.pinnedCenter = "A Tiefe Test";
  view.tree = true;
  view.extended = false;
  await view.render();
  assert.ok(!view.contentEl.querySelector('[data-name="D Tiefe Test"]'),
    "ohne Erweitert sollte D nicht erscheinen");
  view.extended = true;
  await view.render();
  assert.ok(view.contentEl.querySelector('[data-name="D Tiefe Test"]'),
    "mit Erweitert sollte D erscheinen (unendliche Tiefe)");
});

test("Codeblock-Option tree: true wird erkannt", () => {
  const { plugin } = setup();
  const cfg = plugin.parseBlockConfig("tree: true\ndepth: 2\n");
  assert.equal(cfg.tree, true);
  assert.equal(cfg.depth, 2);
});

test("Ehepartner werden auch bei 'nur Familienzweige' verfolgt", () => {
  const A = `---\ntype: contact\nchildren:\n  - "[[Fam B Test]]"\n---\n`;
  const B = `---\ntype: contact\nspouses:\n  - "[[Fam C Test]]"\n---\n`;
  const C = `---\ntype: contact\n---\n`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/Fam A Test.md`, A],
      [`${CONTACT_FOLDER}/Fam B Test.md`, B],
      [`${CONTACT_FOLDER}/Fam C Test.md`, C],
    ]),
  });
  const { notes, rel } = env.plugin.buildGraph();
  const w = env.plugin.walk(rel, notes, "Fam A Test", 3, true, true);
  assert.ok(w.found.has("Fam C Test"), "Ehepartner wurde bei familyOnly nicht verfolgt");
});

test("Normaler Graph zeigt Eheringe und Hochzeitsdatum", () => {
  const A = `---\ntype: contact\nspouses:\n  - "[[Ring B Test]]"\nmarried_on: 2000-06-01\n---\n`;
  const B = `---\ntype: contact\nspouses:\n  - "[[Ring A Test]]"\n---\n`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/Ring A Test.md`, A],
      [`${CONTACT_FOLDER}/Ring B Test.md`, B],
    ]),
  });
  const { notes, rel } = env.plugin.buildGraph();
  const w = env.plugin.walk(rel, notes, "Ring A Test", 2);
  const svg = env.plugin.svg("Ring A Test", notes, w.found, w.edges, { depth: 2 });
  assert.match(svg, /cg-rings/, "Eheringe fehlen im normalen Graphen");
  assert.match(svg, /01\.06\.2000/, "Hochzeitsdatum fehlt im normalen Graphen");
});

test("Normaler Graph zeigt durchgestrichene Ringe bei Ex-Ehe", () => {
  const A = `---\ntype: contact\nex_spouses:\n  - "[[Ex B Test]]"\ndivorced_on: 2010-01-01\n---\n`;
  const B = `---\ntype: contact\nex_spouses:\n  - "[[Ex A Test]]"\n---\n`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/Ex A Test.md`, A],
      [`${CONTACT_FOLDER}/Ex B Test.md`, B],
    ]),
  });
  const { notes, rel } = env.plugin.buildGraph();
  const w = env.plugin.walk(rel, notes, "Ex A Test", 2);
  const svg = env.plugin.svg("Ex A Test", notes, w.found, w.edges, { depth: 2 });
  assert.match(svg, /cg-rings[^>]*data-divorced="1"/, "Durchgestrichene Ringe fehlen");
});

test("Schwiegereltern über Ehepartner (spouses) bleiben aufklappbar", async () => {
  const Sohn = `---\ntype: contact\nspouses:\n  - "[[Frau Test]]"\n---\n`;
  const Frau = `---\ntype: contact\nspouses:\n  - "[[Sohn Test]]"\nparents:\n  - "[[Vater Test]]"\n  - "[[Mutter Test]]"\n---\n`;
  const Vater = `---\ntype: contact\n---\n`;
  const Mutter = `---\ntype: contact\n---\n`;
  const Bruder = `---\ntype: contact\nparents:\n  - "[[Vater Test]]"\n  - "[[Mutter Test]]"\n---\n`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/Sohn Test.md`, Sohn],
      [`${CONTACT_FOLDER}/Frau Test.md`, Frau],
      [`${CONTACT_FOLDER}/Vater Test.md`, Vater],
      [`${CONTACT_FOLDER}/Mutter Test.md`, Mutter],
      [`${CONTACT_FOLDER}/Bruder Test.md`, Bruder],
    ]),
  });
  const view = makeView(env.plugin);
  view.pinnedCenter = "Sohn Test";
  view.tree = true;
  view.depth = 1;
  view.inlaws = false;
  await view.render();
  assert.ok(view.contentEl.querySelector('.cg-inlaws-toggle[data-name="Frau Test"]'),
    "Schwiegereltern-Schalter fehlt beim Ehepartner");
  assert.ok(!view.contentEl.querySelector('[data-name="Vater Test"]'),
    "Schwiegereltern sollten standardmäßig eingeklappt sein");
  view.inlaws = true;
  await view.render();
  assert.ok(view.contentEl.querySelector('[data-name="Vater Test"]'), "Vater des Ehepartners fehlt");
  assert.ok(view.contentEl.querySelector('[data-name="Mutter Test"]'), "Mutter des Ehepartners fehlt");
  assert.ok(view.contentEl.querySelector('[data-name="Bruder Test"]'), "Geschwister des Ehepartners fehlt");
});

test("Erweitert ist eine Grad-Option (ersetzt die Grad-Auswahl)", async () => {
  const mk = (child) => `---\ntype: contact\n${child ? `children:\n  - "[[${child} Test]]"\n` : ""}---\n`;
  const env = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/Grad A Test.md`, mk("Grad B")],
      [`${CONTACT_FOLDER}/Grad B Test.md`, mk("Grad C")],
      [`${CONTACT_FOLDER}/Grad C Test.md`, mk("Grad D")],
      [`${CONTACT_FOLDER}/Grad D Test.md`, mk(null)],
    ]),
  });
  const view = makeView(env.plugin);
  view.pinnedCenter = "Grad A Test";
  view.tree = true;
  view.depth = 1;
  view.extended = true;
  await view.render();
  const bar = view.contentEl.querySelector(".cg-bar");
  const btns = [...bar.querySelectorAll("button.cg-btn")].slice(0, 4);
  assert.equal(btns.length, 4, "Es sollten vier Grad-Optionen sein");
  assert.ok(btns[3].classList.contains("on"), "Erweitert sollte aktiv sein");
  assert.ok(!btns[0].classList.contains("on"), "Direct sollte nicht mehr aktiv sein");
  assert.ok(view.contentEl.querySelector('[data-name="Grad D Test"]'), "Unendliche Tiefe fehlt");
});
