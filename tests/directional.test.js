const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPlugin, CONTACT_FOLDER } = require("./helpers/env");

function build(files) {
  const { plugin } = loadPlugin({ files });
  const { notes, rel } = plugin.buildGraph();
  return { plugin, notes, rel };
}

test("Paten-Beziehungen erzeugen nur eine Kante (kein Doppel)", () => {
  const H = `---
type: contact
gender: m
godchildren:
  - "[[Nicolas Test]]"
---
`;
  const N = `---
type: contact
gender: m
godparents:
  - "[[Helmut Test]]"
---
`;
  const { plugin, notes, rel } = build(new Map([
    [`${CONTACT_FOLDER}/Helmut Test.md`, H],
    [`${CONTACT_FOLDER}/Nicolas Test.md`, N],
  ]));
  const { edges } = plugin.walk(rel, notes, "Helmut Test", 3, false);
  const between = [...edges.values()].filter((e) =>
    [e.from, e.to].includes("Helmut Test") && [e.from, e.to].includes("Nicolas Test"));
  assert.equal(between.length, 1, `doppelte Paten-Kante: ${between.map((e) => e.kind)}`);
  assert.equal(between[0].kind, "godparent");
  assert.equal(between[0].from, "Helmut Test", "Richtung senior -> junior");
  assert.equal(between[0].to, "Nicolas Test");
});

test("Paten-Beziehung funktioniert auch einseitig gespeichert", () => {
  const H = `---
type: contact
gender: m
godchildren:
  - "[[Nicolas Test]]"
---
`;
  const N = `---
type: contact
gender: m
---
`;
  const { plugin, notes, rel } = build(new Map([
    [`${CONTACT_FOLDER}/Helmut Test.md`, H],
    [`${CONTACT_FOLDER}/Nicolas Test.md`, N],
  ]));
  const { edges } = plugin.walk(rel, notes, "Helmut Test", 3, false);
  const between = [...edges.values()].filter((e) => e.kind === "godparent");
  assert.equal(between.length, 1);
});

test("Eltern-Kind-Kante zeigt beide Richtungen im Label", () => {
  const P = `---
type: contact
gender: m
children:
  - "[[Kind Test]]"
---
`;
  const C = `---
type: contact
gender: w
---
`;
  const { plugin, notes, rel } = build(new Map([
    [`${CONTACT_FOLDER}/Vater Test.md`, P],
    [`${CONTACT_FOLDER}/Kind Test.md`, C],
  ]));
  const w = plugin.walk(rel, notes, "Vater Test", 3, false);
  const svg = plugin.svg("Vater Test", notes, w.found, w.edges, { photos: false, depth: 3 });
  const m = svg.match(/data-kind="parent"[^>]*data-label="([^"]*)"/);
  assert.ok(m, "keine Eltern-Kind-Kante");
  assert.match(m[1], /Tochter/);
  assert.match(m[1], /Vater/);
});

test("Onkel/Neffe erzeugen nur eine Kante (kein Doppel)", () => {
  const U = `---
type: contact
gender: m
uncles:
  - "[[Neffe Test]]"
---
`;
  const N = `---
type: contact
gender: m
nephews:
  - "[[Onkel Test]]"
---
`;
  const { plugin, notes, rel } = build(new Map([
    [`${CONTACT_FOLDER}/Onkel Test.md`, U],
    [`${CONTACT_FOLDER}/Neffe Test.md`, N],
  ]));
  const { edges } = plugin.walk(rel, notes, "Onkel Test", 3, false);
  const between = [...edges.values()].filter((e) =>
    [e.from, e.to].includes("Onkel Test") && [e.from, e.to].includes("Neffe Test"));
  assert.equal(between.length, 1, `doppelte Onkel-Kante: ${between.map((e) => e.kind)}`);
  assert.equal(between[0].kind, "uncles");
});

test("Onkel/Neffe funktioniert auch einseitig gespeichert", () => {
  const N = `---
type: contact
gender: m
uncles:
  - "[[Onkel Test]]"
---
`;
  const U = `---
type: contact
gender: m
---
`;
  const { plugin, notes, rel } = build(new Map([
    [`${CONTACT_FOLDER}/Onkel Test.md`, U],
    [`${CONTACT_FOLDER}/Neffe Test.md`, N],
  ]));
  const { edges } = plugin.walk(rel, notes, "Onkel Test", 3, false);
  const between = [...edges.values()].filter((e) => e.kind === "uncles");
  assert.equal(between.length, 1);
  assert.equal(between[0].from, "Onkel Test", "Richtung Senior -> Junior");
  assert.equal(between[0].to, "Neffe Test");
});

test("Direkte und verfeinerte Beziehung ergeben nur eine Linie", () => {
  const cases = [
    ["parents", "step_parents", "step_parent"],
    ["children", "step_children", "step_parent"],
    ["siblings", "step_siblings", "step_siblings"],
    ["partner", "spouses", "spouses"],
    ["partner_ex", "ex_spouses", "ex_spouses"],
  ];
  for (const [direct, refined, expectedKind] of cases) {
    const A = `---
type: contact
${direct}:
  - "[[B Test]]"
${refined}:
  - "[[B Test]]"
---
`;
    const B = `---\ntype: contact\n---\n`;
    const { plugin, notes, rel } = build(new Map([
      [`${CONTACT_FOLDER}/A Test.md`, A],
      [`${CONTACT_FOLDER}/B Test.md`, B],
    ]));
    assert.ok(!(rel["A Test"][direct] || []).includes("B Test"),
      `${direct} sollte zugunsten von ${refined} entfernt sein`);
    const { edges } = plugin.walk(rel, notes, "A Test", 3, false);
    const between = [...edges.values()].filter((e) =>
      [e.from, e.to].includes("A Test") && [e.from, e.to].includes("B Test"));
    assert.equal(between.length, 1,
      `${direct}+${refined} ergibt ${between.length} Linien: ${between.map((e) => e.kind)}`);
    assert.equal(between[0].kind, expectedKind);
  }
});
