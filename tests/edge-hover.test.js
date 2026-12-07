const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPlugin, makeView } = require("./helpers/env");

async function rendered() {
  const { plugin } = loadPlugin();
  const view = makeView(plugin);
  await view.render();
  const svg = view.contentEl.querySelector("svg.cg-svg");
  return { view, svg };
}

test("Edges haben eine Hover-Fläche", async () => {
  const { svg } = await rendered();
  assert.ok(svg.querySelector(".cg-edge-hit"), "keine Edge-Hit-Fläche");
  const edges = svg.querySelectorAll(".cg-edge").length;
  const hits = svg.querySelectorAll(".cg-edge-hit").length;
  assert.equal(hits, edges, "je Kante genau eine Hit-Fläche");
});

test("Edge-Hover hebt beide Endpunkte und die Beziehung hervor", async () => {
  const { svg } = await rendered();
  const hit = svg.querySelector(".cg-edge-hit");
  const a = hit.getAttribute("data-a"), b = hit.getAttribute("data-b");
  hit.dispatchEvent(new window.Event("mouseenter"));

  const onPath = [...svg.querySelectorAll(".cg-node.cg-on-path")]
    .map((n) => n.getAttribute("data-name")).sort();
  assert.deepEqual(onPath, [a, b].sort(), "Endpunkte nicht hervorgehoben");
  assert.ok(svg.querySelector(".cg-edge.cg-hl"), "aktive Kante nicht hervorgehoben");
  const label = svg.querySelector(".cg-edge-label");
  assert.ok(label, "Beziehungslabel fehlt");
  assert.equal(label.textContent, hit.getAttribute("data-label"));

  hit.dispatchEvent(new window.Event("mouseleave"));
  assert.ok(!svg.querySelector(".cg-node.cg-on-path"), "Highlight nicht zurückgesetzt");
});

test("Parallele Kanten werden auseinandergezogen", async () => {
  const { svg } = await rendered();
  const parallel = [...svg.querySelectorAll(".cg-edge")]
    .filter((e) => [e.getAttribute("data-a"), e.getAttribute("data-b")].includes("Kai Kollege"));
  assert.ok(parallel.length >= 2, "Fixturesetup: keine parallelen Kanten");
  const curves = new Set(parallel.map((e) => e.getAttribute("d")));
  assert.ok(curves.size >= 2, "parallele Kanten überlappen (identische Kurve)");
});
