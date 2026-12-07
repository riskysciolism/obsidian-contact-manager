const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPlugin, CONTACT_FOLDER } = require("./helpers/env");

function graph(settings) {
  const { plugin } = loadPlugin(settings ? { settings } : undefined);
  const { notes, rel } = plugin.buildGraph();
  return { plugin, notes, rel };
}

test("Ohne Familienregel folgt die Tiefe allen Beziehungstypen", () => {
  const { plugin, notes, rel } = graph({ expandFamily: false });
  const { found } = plugin.walk(rel, notes, "Ich Selbst", 2, false);
  const gunther = found.get("Günther Geist");
  assert.ok(gunther, "Freund eines Freundes fehlt bei Tiefe 2");
  assert.equal(gunther.depth, 2);
});

test("Mit Familienregel bleibt der Freund eines Freundes außen vor", () => {
  const { plugin, notes, rel } = graph({ expandFamily: true });
  const { found } = plugin.walk(rel, notes, "Ich Selbst", 2, true);
  assert.ok(!found.has("Günther Geist"), "Familienregel sollte Freunde stoppen");
});

test("Radius wächst mit dem Grad (Grad 2 weiter außen als Grad 1)", () => {
  const { plugin, notes, rel } = graph();
  const w = plugin.walk(rel, notes, "Ich Selbst", 3, true);
  const L = plugin.computeLayout("Ich Selbst", notes, w.found, w.edges, {});
  const dist = (n) => {
    const p = L.pos.get(n);
    return Math.hypot(p[0] - L.cx, p[1] - L.cy);
  };
  // Alex ist Grad 1 (Vater), Otto Grad 2 (Onkel über Alex)
  assert.ok(dist("Otto Beispiel") > dist("Alex Beispiel") + 40,
    `Otto ${dist("Otto Beispiel")} nicht weiter außen als Alex ${dist("Alex Beispiel")}`);
});

test("Sektoren bleiben trotz Grad-Radius erhalten", () => {
  const { plugin, notes, rel } = graph();
  const w = plugin.walk(rel, notes, "Ich Selbst", 3, true);
  const L = plugin.computeLayout("Ich Selbst", notes, w.found, w.edges, {});
  for (const [name, [x, y]] of L.pos) {
    if (name === "Ich Selbst") continue;
    const sec = L.sectorOf.get(name);
    const [a0, a1] = L.bounds[sec];
    let ang = Math.atan2(y - L.cy, x - L.cx);
    while (ang < a0 && ang + 2 * Math.PI <= a1) ang += 2 * Math.PI;
    while (ang > a1 && ang - 2 * Math.PI >= a0) ang -= 2 * Math.PI;
    assert.ok(ang >= a0 - 0.02 && ang <= a1 + 0.02,
      `${name} (${sec}) liegt außerhalb seines Sektors: ${ang} nicht in [${a0}, ${a1}]`);
  }
});

test("Kinder liegen näher am eigenen Elternteil als an fremden Zweigen", () => {
  const R = `---\ntype: contact\nwork:\n  - "[[A Test]]"\n  - "[[C Test]]"\n---\n`;
  const A = `---\ntype: contact\nwork:\n  - "[[B Test]]"\n---\n`;
  const C = `---\ntype: contact\nwork:\n  - "[[D Test]]"\n---\n`;
  const B = `---\ntype: contact\n---\n`;
  const D = `---\ntype: contact\n---\n`;
  const { plugin } = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/Root Test.md`, R],
      [`${CONTACT_FOLDER}/A Test.md`, A],
      [`${CONTACT_FOLDER}/C Test.md`, C],
      [`${CONTACT_FOLDER}/B Test.md`, B],
      [`${CONTACT_FOLDER}/D Test.md`, D],
    ]),
  });
  const { notes, rel } = plugin.buildGraph();
  const w = plugin.walk(rel, notes, "Root Test", 3, false);
  const L = plugin.computeLayout("Root Test", notes, w.found, w.edges, {});
  const dist = (x, y) => {
    const p = L.pos.get(x), q = L.pos.get(y);
    return Math.hypot(p[0] - q[0], p[1] - q[1]);
  };
  assert.ok(dist("B Test", "A Test") < dist("B Test", "D Test"),
    `B ist nicht näher an A (${dist("B Test", "A Test").toFixed(0)}) als an D (${dist("B Test", "D Test").toFixed(0)})`);
});

test("Wichtige Beziehung (Kind) bestimmt den Layout-Elternknoten", () => {
  const V = `---
type: contact
parents:
  - "[[Helmuth Test]]"
godparents:
  - "[[Günter Test]]"
---
`;
  const H = `---
type: contact
godchildren:
  - "[[Nicolas Test]]"
---
`;
  const G = `---
type: contact
children:
  - "[[Nicolas Test]]"
---
`;
  const N = `---
type: contact
---
`;
  const { plugin } = loadPlugin({
    files: new Map([
      [`${CONTACT_FOLDER}/V Test.md`, V],
      [`${CONTACT_FOLDER}/Helmuth Test.md`, H],
      [`${CONTACT_FOLDER}/Günter Test.md`, G],
      [`${CONTACT_FOLDER}/Nicolas Test.md`, N],
    ]),
  });
  const { notes, rel } = plugin.buildGraph();
  const w = plugin.walk(rel, notes, "V Test", 3, false);
  const info = w.found.get("Nicolas Test");
  assert.ok(info, "Nicolas fehlt");
  assert.equal(info.parent, "Günter Test",
    "Kind-Beziehung muss Vorrang vor Gotte haben");
});

test("SVG kennzeichnet den Grad je Knoten", () => {
  const { plugin, notes, rel } = graph();
  const w = plugin.walk(rel, notes, "Ich Selbst", 3, true);
  const svg = plugin.svg("Ich Selbst", notes, w.found, w.edges, { photos: false, depth: 3 });
  assert.match(svg, /data-name="Alex Beispiel"[^>]*data-degree="1"/);
  assert.match(svg, /data-name="Otto Beispiel"[^>]*data-degree="2"/);
  assert.match(svg, />2°</, "Grad-Badge 2° fehlt");
});
