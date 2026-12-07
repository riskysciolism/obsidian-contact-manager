const { SECTORS, SECTOR_PRIO, DEFAULT_REL_TYPES, relTypeByValue, normalizeGroup, settingsTypeKey, FIELD_DIRECTION } = require("./constants");
const { asList } = require("./util");

/* Relations kept in family-tree mode: a clean pedigree (parents, children,
   partners, siblings). Godparents/cousins/relatives are not part of it. */
const TREE_KINDS = new Set(["spouses", "ex_spouses", "partner", "partner_ex", "parents", "children",
  "step_parents", "step_children", "siblings", "step_siblings"]);

/* How important a relation is for choosing a node's layout parent.
   Lower number = more important = shorter (tree) edge. */
const KIND_PRIORITY = {
  parents: 1, children: 1,
  spouses: 2,
  partner: 3,
  siblings: 4,
  step_parents: 4, step_children: 4,
  step_siblings: 5,
  godparents: 6, godchildren: 6,
  uncles: 6, nephews: 6,
  relatives: 7,
  cousins: 8,
  friends: 9, ex_friends: 10,
  work: 11, ex_colleagues: 12,
  neighbors: 13, ex_neighbors: 14,
  acquaintances: 15,
  other: 16,
  relation: 17,
};

function sectorOfField(field, relType) {
  const rt = relType ? relType(field) : null;
  const g = rt ? rt.group : null;
  if (g === "family") return "family";
  if (g === "friends") return "friends";
  if (g === "work") return "work";
  return "acquaintances";
}

/* Priority: family before friends before work before acquaintances */

function sectorLayout({ center, found, edges, notes, relType, W, H }) {
  const cx = W / 2, cy = H / 2;
  const names = [...found.keys()];
  const sectorOf = new Map([[center, "family"]]);

  /* Which sector does an edge kind belong to? */
  const kindSector = (kind, other) => {
    if (kind === "parent" || kind === "step_parent" || kind === "godparent") return "family";
    if (kind === "relation") {
      const v = (notes[other] && notes[other].fm && notes[other].fm.relation) || "";
      const rt = v ? (relTypeByValue(v) || (relType ? relType(String(v)) : null)) : null;
      if (rt) return sectorOfField(rt.field, relType);
      return "acquaintances";
    }
    const rt = relType ? relType(kind) : null;
    return rt ? sectorOfField(rt.field, relType) : "acquaintances";
  };

  /* Edges directly attached to the center */
  const directKinds = new Map();
  for (const e of edges.values()) {
    if (e.from !== center && e.to !== center) continue;
    const other = e.from === center ? e.to : e.from;
    if (!directKinds.has(other)) directKinds.set(other, []);
    directKinds.get(other).push(e.kind);
  }

  /* Direct node: the kind that wins the sector, used for the node label too */
  const primaryKind = new Map();
  for (const n of names) {
    if (n === center) continue;
    const info = found.get(n) || {};
    const path = info.path || [];
    const kinds = directKinds.get(n) || [];
    if (path.length <= 1 && kinds.length) {
      /* direct: highest priority among all direct relations */
      let sec = "acquaintances";
      let bestKind = null;
      for (const k of kinds) {
        const s = kindSector(k, n);
        if (SECTOR_PRIO[s] < SECTOR_PRIO[sec]) { sec = s; bestKind = k; }
      }
      sectorOf.set(n, sec);
      primaryKind.set(n, bestKind || kinds[kinds.length - 1]);
    }
  }

  /* Indirect nodes inherit the sector of their branch (their direct ancestor) */
  const parentOf = (n) => { const info = found.get(n); return info ? info.parent : null; };
  const rootOf = (n) => {
    let cur = n, guard = 0;
    while (cur && cur !== center && parentOf(cur) && parentOf(cur) !== center && guard++ < 5000) {
      cur = parentOf(cur);
    }
    return cur;
  };
  for (const n of names) {
    if (n === center || sectorOf.has(n)) continue;
    sectorOf.set(n, sectorOf.get(rootOf(n)) || "acquaintances");
  }

  /* Angles: proportional to count, minimum size, remainder grows */
  const counts = { family: 0, friends: 0, work: 0, acquaintances: 0 };
  for (const n of names) if (n !== center) counts[sectorOf.get(n)]++;
  const present = SECTORS.filter((s) => counts[s.id] > 0);
  const minAngle = 0.55;
  const total = present.reduce((a, s) => a + counts[s.id], 0) || 1;
  const angles = {};
  if (!present.length) {
    angles.family = 2 * Math.PI;
  } else {
    let sum = 0;
    for (const s of present) {
      angles[s.id] = Math.max(minAngle, (counts[s.id] / total) * (2 * Math.PI - minAngle * present.length));
      sum += angles[s.id];
    }
    const scale = (2 * Math.PI) / sum;
    for (const s of present) angles[s.id] *= scale;
  }
  const bounds = {};
  let a = -Math.PI / 2;
  for (const s of SECTORS) {
    const span = angles[s.id] || 0;
    bounds[s.id] = [a, a + span];
    a += span;
  }

  const pos = new Map([[center, [cx, cy]]]);

  /* Family generations for ancestor/descendant ordering */
  const family = names.filter((n) => n !== center && sectorOf.get(n) === "family");
  const genOf = new Map();
  const famAdj = new Map();
  for (const n of [center, ...family]) famAdj.set(n, []);
  for (const e of edges.values()) {
    const a2 = e.from, b2 = e.to;
    if (!famAdj.has(a2) || !famAdj.has(b2)) continue;
    if (e.kind === "parent" || e.kind === "step_parent") {
      famAdj.get(a2).push([b2, 1]);   // parent -> child: +1
      famAdj.get(b2).push([a2, -1]);
    } else if (["partner", "partner_ex", "siblings", "step_siblings"].includes(e.kind)) {
      famAdj.get(a2).push([b2, 0]);
      famAdj.get(b2).push([a2, 0]);
    }
  }
  genOf.set(center, 0);
  const queue = [center];
  for (let i = 0; i < queue.length; i++) {
    const n = queue[i];
    for (const [o, step] of famAdj.get(n) || []) {
      if (genOf.has(o)) continue;
      genOf.set(o, genOf.get(n) + step);
      queue.push(o);
    }
  }
  for (const n of family) if (!genOf.has(n)) genOf.set(n, 0);

  /* Radial tree: children are fanned inside their parent's angular slice and
     radius encodes graph degree, so each branch stays close to its parent. */
  const children = new Map();
  for (const n of names) {
    if (n === center) continue;
    const p = parentOf(n);
    if (!p) continue;
    if (!children.has(p)) children.set(p, []);
    children.get(p).push(n);
  }
  const subCount = new Map();
  const countSub = (n) => {
    if (subCount.has(n)) return subCount.get(n);
    let c = 1;
    for (const ch of children.get(n) || []) c += countSub(ch);
    subCount.set(n, c);
    return c;
  };
  for (const n of names) countSub(n);

  const R1 = 210, RING = 140;
  const famCat = (n) => {
    const g = genOf.get(n) || 0;
    return g < 0 ? 0 : g > 0 ? 2 : 1;
  };

  const placeSubtree = (n, a0, a1, depth) => {
    const ang = (a0 + a1) / 2;
    const r = R1 + (depth - 1) * RING;
    pos.set(n, [cx + r * Math.cos(ang), cy + r * Math.sin(ang)]);
    const kids = (children.get(n) || []).slice().sort((x, y) => x.localeCompare(y));
    if (!kids.length) return;
    const sum = kids.reduce((s, k) => s + countSub(k), 0) || 1;
    let cursor = a0;
    for (const k of kids) {
      const w = (a1 - a0) * (countSub(k) / sum);
      placeSubtree(k, cursor, cursor + w, depth + 1);
      cursor += w;
    }
  };

  const centerKids = (children.get(center) || []).slice();
  for (const sec of SECTORS) {
    const list = centerKids.filter((n) => sectorOf.get(n) === sec.id);
    if (!list.length) continue;
    const [a0, a1] = bounds[sec.id];

    if (sec.id === "family") {
      /* Real family tree: past (ancestors) on one side, present (partner and
         siblings) in the middle, future (descendants) on the other side. */
      const anc = [], same = [], desc = [];
      for (const k of list) {
        const cat = famCat(k);
        (cat === 0 ? anc : cat === 1 ? same : desc).push(k);
      }
      for (const g of [anc, same, desc]) g.sort((x, y) => x.localeCompare(y));
      const groups = [anc, same, desc];
      const weights = groups.map((g) => g.reduce((s, k) => s + countSub(k), 0));
      const totalW = weights.reduce((s, w) => s + w, 0) || 1;
      let cursor = a0;
      for (let gi = 0; gi < groups.length; gi++) {
        const g = groups[gi];
        if (!g.length) continue;
        const span = (a1 - a0) * (weights[gi] / totalW);
        const sum = weights[gi] || 1;
        let c2 = cursor;
        for (const k of g) {
          const w = span * (countSub(k) / sum);
          placeSubtree(k, c2, c2 + w, 1);
          c2 += w;
        }
        cursor += span;
      }
      continue;
    }

    list.sort((x, y) => x.localeCompare(y));
    const sum = list.reduce((s, k) => s + countSub(k), 0) || 1;
    let cursor = a0;
    for (const k of list) {
      const w = (a1 - a0) * (countSub(k) / sum);
      placeSubtree(k, cursor, cursor + w, 1);
      cursor += w;
    }
  }

  /* Resolve collisions: push nodes apart within their own sector */
  const minD = 115;
  const others = names.filter((n) => n !== center);
  for (let it = 0; it < 160; it++) {
    let moved = false;
    for (let i = 0; i < others.length; i++) {
      for (let j = i + 1; j < others.length; j++) {
        const a2 = others[i], b2 = others[j];
        const A = pos.get(a2), B = pos.get(b2);
        let dx = B[0] - A[0], dy = B[1] - A[1];
        let d = Math.hypot(dx, dy);
        if (d >= minD) continue;
        if (d < 0.01) { dx = Math.cos(i + j); dy = Math.sin(i + j); d = 0.01; }
        const f = (minD - d) / d * 0.52;
        A[0] -= dx * f; A[1] -= dy * f;
        B[0] += dx * f; B[1] += dy * f;
        moved = true;
      }
    }
    if (!moved) break;
    for (const n of others) {
      const P = pos.get(n);
      let ang = Math.atan2(P[1], P[0]);
      let r = Math.hypot(P[0], P[1]);
      const b = bounds[sectorOf.get(n)];
      if (b && b[1] - b[0] > 0.001) {
        const m2 = 0.05;
        // Pull angle back into the sector (the shorter way)
        while (ang < b[0] + m2) ang += 2 * Math.PI;
        while (ang > b[1] - m2) ang -= 2 * Math.PI;
      }
      r = Math.max(90, r);
      pos.set(n, [r * Math.cos(ang), r * Math.sin(ang)]);
    }
  }

  let maxR = 0;
  for (const p of pos.values()) maxR = Math.max(maxR, Math.hypot(p[0] - cx, p[1] - cy));
  return { pos, cx, cy, bounds, sectorOf, primaryKind, counts, maxR };
}

/* Family-tree layout: generations stack vertically (ancestors up, descendants
   down), horizontal order follows family closeness via barycenter sweeps. */
function treeLayout({ center, found, edges, extended, inlaws }) {
  const has = (n) => found.has(n);
  const parentsOf = new Map(), childrenOf = new Map();
  const spouseOf = new Map(), partnerOf = new Map(), exOf = new Map();
  const push = (m, k, v) => {
    if (!m.has(k)) m.set(k, []);
    if (!m.get(k).includes(v)) m.get(k).push(v);
  };
  const linkPair = (m, a, b) => {
    if (!m.has(a)) m.set(a, b);
    if (!m.has(b)) m.set(b, a);
  };
  for (const e of edges.values()) {
    if (!has(e.from) || !has(e.to)) continue;
    if (e.kind === "parent" || e.kind === "step_parent") {
      push(childrenOf, e.from, e.to);
      push(parentsOf, e.to, e.from);
    } else if (e.kind === "spouses") {
      linkPair(spouseOf, e.from, e.to);
    } else if (e.kind === "partner") {
      linkPair(partnerOf, e.from, e.to);
    } else if (e.kind === "ex_spouses" || e.kind === "partner_ex") {
      push(exOf, e.from, e.to);
      push(exOf, e.to, e.from);
    }
  }
  /* Current couple: spouse first, then partner */
  const coupleOf = (n) => spouseOf.get(n) || partnerOf.get(n) || null;

  /* Slot units (x in "slots", y in generations). Tidy tree (Reingold–Tilford
     style): a couple/unit width = max(member count, sum of child widths),
     parents are centred over their children. */
  const SLOT = 200, VROW = 190;
  const pos = new Map(); // name -> [slot, row]

  const descSeen = new Set();
  const buildDesc = (anchor) => {
    if (!has(anchor) || descSeen.has(anchor)) return null;
    descSeen.add(anchor);
    const members = [anchor];
    const pa = coupleOf(anchor);
    if (pa && has(pa) && !descSeen.has(pa)) { descSeen.add(pa); members.push(pa); }
    members.sort((a, b) => a.localeCompare(b));
    const kids = [];
    const kidSeen = new Set();
    for (const m of members) {
      for (const c of childrenOf.get(m) || []) {
        if (descSeen.has(c) || kidSeen.has(c)) continue;
        kidSeen.add(c);
        const u = buildDesc(c);
        if (u) kids.push(u);
      }
    }
    return { members, kids };
  };
  const descWidth = (u) => Math.max(u.members.length, u.kids.reduce((s, k) => s + descWidth(k), 0));
  const placeDesc = (u, x0, row) => {
    const w = descWidth(u);
    const mid = x0 + w / 2;
    const k = u.members.length;
    u.members.forEach((m, i) => pos.set(m, [mid + (i - (k - 1) / 2), row]));
    const kidW = u.kids.reduce((s, c) => s + descWidth(c), 0);
    let cx = x0 + (w - kidW) / 2;
    for (const c of u.kids) { placeDesc(c, cx, row + 1); cx += descWidth(c); }
  };
  const root = buildDesc(center);
  if (root) placeDesc(root, 0, 0);
  const focusSlot = (pos.get(center) || [0, 0])[0];

  /* Symmetric ancestry around the SELECTED node; in-laws go above the partner. */
  const ancW = new Map();
  const computing = new Set();
  const ancWidth = (p) => {
    if (ancW.has(p)) return ancW.get(p);
    if (computing.has(p)) return 1;
    computing.add(p);
    const ps = (parentsOf.get(p) || []).filter(has).slice(0, 2);
    let w = 1;
    if (ps.length === 1) w = Math.max(1, ancWidth(ps[0]));
    else if (ps.length >= 2) w = Math.max(1, 2 * Math.max(ancWidth(ps[0]), ancWidth(ps[1])));
    computing.delete(p);
    ancW.set(p, w);
    return w;
  };
  const ancPlaced = new Set();
  const placeAnc = (p, cx, rowP) => {
    const ps = (parentsOf.get(p) || []).filter((q) => has(q) && !ancPlaced.has(q))
      .slice(0, 2).sort((a, b) => a.localeCompare(b));
    if (!ps.length) return;
    if (ps.length === 1) {
      pos.set(ps[0], [cx, rowP - 1]);
      ancPlaced.add(ps[0]);
      placeAnc(ps[0], cx, rowP - 1);
      return;
    }
    const half = Math.max(1, ancWidth(ps[0]), ancWidth(ps[1]));
    pos.set(ps[0], [cx - half / 2, rowP - 1]);
    pos.set(ps[1], [cx + half / 2, rowP - 1]);
    ancPlaced.add(ps[0]); ancPlaced.add(ps[1]);
    placeAnc(ps[0], cx - half / 2, rowP - 1);
    placeAnc(ps[1], cx + half / 2, rowP - 1);
  };

  const centerRow = (pos.get(center) || [0, 0])[1];
  placeAnc(center, focusSlot, centerRow);
  const selPartner = coupleOf(center);
  const partnerRight = !!(selPartner && has(selPartner) && pos.has(selPartner) && pos.get(selPartner)[0] > focusSlot);

  /* Siblings of the focus couple, on the focus row beside the couple */
  const couple = root ? root.members : [center];
  const coupleSlots = couple.map((m) => (pos.get(m) || [focusSlot, 0])[0]);
  let leftCursor = Math.min(...coupleSlots) - 1.4;
  let rightCursor = Math.max(...coupleSlots) + 1.4;
  const placeSibs = (person, dir) => {
    const list = [];
    for (const p of parentsOf.get(person) || []) {
      for (const c of childrenOf.get(p) || []) {
        if (c !== person && has(c) && !pos.has(c) && !list.includes(c)) list.push(c);
      }
    }
    for (const s of list.sort((a, b) => a.localeCompare(b))) {
      if (pos.has(s)) continue;
      const members = [s];
      const pa = coupleOf(s);
      if (pa && has(pa) && !pos.has(pa) && !couple.includes(pa)) members.push(pa);
      if (dir > 0) {
        members.forEach((m, i) => { if (!pos.has(m)) pos.set(m, [rightCursor + i, 0]); });
        rightCursor += members.length + 0.4;
      } else {
        members.forEach((m, i) => { if (!pos.has(m)) pos.set(m, [leftCursor - i, 0]); });
        leftCursor -= members.length + 0.4;
      }
    }
  };
  placeSibs(center, partnerRight ? -1 : 1);

  /* Extended collateral relatives OUTWARD from their branch */
  const placeCollateral = () => {
    const outer = new Map();
    for (let iter = 0; iter < 12; iter++) {
      let changed = false;
      for (const n of found.keys()) {
        if (pos.has(n)) continue;
        const ps = (parentsOf.get(n) || []).filter((p) => pos.has(p));
        if (!ps.length) continue;
        const row = Math.max(...ps.map((p) => pos.get(p)[1])) + 1;
        const pk = ps.slice().sort().join("|");
        let ref = null;
        for (const p of ps) {
          for (const s of childrenOf.get(p) || []) {
            if (s !== n && pos.has(s) && Math.round(pos.get(s)[1]) === Math.round(row)) { ref = pos.get(s)[0]; break; }
          }
          if (ref !== null) break;
        }
        let slot;
        if (ref !== null) {
          const side = ref < focusSlot ? -1 : 1;
          const key = pk + ":" + side;
          let cur = outer.get(key);
          if (cur === undefined) cur = ref + side * 1.1;
          slot = cur;
          outer.set(key, cur + side * 1.1);
        } else {
          slot = ps.reduce((s, p) => s + pos.get(p)[0], 0) / ps.length;
        }
        pos.set(n, [slot, row]);
        changed = true;
      }
      if (!changed) break;
    }
  };
  if (extended) placeCollateral();

  /* In-laws: collapsed by default. When expanded, a separate block to the
     right of the whole blood tree (never between blood relatives). */
  if (inlaws && selPartner && has(selPartner) && pos.has(selPartner)
      && (parentsOf.get(selPartner) || []).some(has)) {
    const prow = pos.get(selPartner)[1];
    const vals = [...pos.values()].map((v) => v[0]);
    const w = Math.max(2, ancWidth(selPartner));
    /* Put the in-law block on the partner's side (left if the partner is left) */
    const cx = partnerRight
      ? Math.max(...vals) + 1 + w / 2
      : Math.min(...vals) - 1 - w / 2;
    placeAnc(selPartner, cx, prow);
    if (partnerRight) {
      rightCursor = Math.max(rightCursor, cx + w / 2 + 1.4);
      placeSibs(selPartner, 1);
    } else {
      leftCursor = Math.min(leftCursor, cx - w / 2 - 1.4);
      placeSibs(selPartner, -1);
    }
    if (extended) placeCollateral();
  }

  /* Partners of placed relatives sit on the same (outer) side */
  if (extended || inlaws) {
    for (const n of [...pos.keys()]) {
      const pa = coupleOf(n);
      if (!pa || !has(pa) || pos.has(pa)) continue;
      const x = pos.get(n)[0];
      pos.set(pa, [x + (x < focusSlot ? -0.9 : 0.9), pos.get(n)[1]]);
    }
  }

  /* Ex-spouses / ex-partners: small side nodes next to their person */
  for (const [n, exs] of exOf) {
    if (!pos.has(n)) continue;
    for (const ex of exs) {
      if (!has(ex) || pos.has(ex)) continue;
      const [x, r] = pos.get(n);
      const dir = x < focusSlot ? -1 : 1;
      let sx = x + dir * 1.1;
      const used = new Set([...pos.values()]
        .filter((v) => Math.round(v[1]) === Math.round(r)).map((v) => Math.round(v[0])));
      while (used.has(Math.round(sx))) sx += dir * 0.9;
      pos.set(ex, [sx, r]);
    }
  }

  /* Guarantee no horizontal overlap within a row: enforce a minimum gap. */
  const rows = new Map();
  for (const [n, [s, r]] of pos) {
    const key = Math.round(r);
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push([n, s]);
  }
  for (const [r, list] of rows) {
    list.sort((a, b) => a[1] - b[1]);
    let minSlot = -Infinity;
    for (const [n, s] of list) {
      const ns = Math.max(s, minSlot);
      if (ns !== s) pos.set(n, [ns, r]);
      minSlot = ns + 1;
    }
  }

  /* Convert slots/rows to pixel coordinates, centring the SELECTED node */
  const midS = focusSlot, midR = centerRow;
  const out = new Map();
  let maxAbs = 0;
  for (const [n, [s, r]] of pos) {
    const x = (s - midS) * SLOT;
    const y = (r - midR) * VROW;
    out.set(n, [x, y]);
    maxAbs = Math.max(maxAbs, Math.abs(x), Math.abs(y));
  }
  return { pos: out, maxR: Math.max(200, maxAbs + 120) };
}

/* Zoom for the graph: buttons, trackpad pinch (Ctrl+wheel) and two-finger.
   Zooms around the touch/mouse point and centers the middle when opening. */

class GraphBuilder {
  constructor(app, getSettings) {
    this.app = app;
    this.getSettings = getSettings;
    this._cache = null;
    this._cacheAt = 0;
  }

  get settings() { return this.getSettings() || {}; }

  invalidate() {
    this._cache = null;
    this._cacheAt = 0;
  }
  contacts() {
    const notes = {};
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (!f.path.startsWith(this.settings.folder + "/")) continue;
      if (this.settings.exclude && f.path.toLowerCase().includes(this.settings.exclude.toLowerCase())) continue;
      const cache = this.app.metadataCache.getFileCache(f);
      notes[f.basename] = { file: f, fm: (cache && cache.frontmatter) || {} };
    }
    return notes;
  }
  buildGraph() {
    const now = Date.now();
    if (this._cache && this._cacheAt && now - this._cacheAt < 1500) return this._cache;
    const notes = this.contacts();
    const self = this.settings.selfNote;
    const rel = {};
    const ensure = (n) => {
      if (!rel[n]) rel[n] = { partner: [], parents: [], children: [], siblings: [], relation: [] };
      for (const rt of (this.settings.relTypes || DEFAULT_REL_TYPES)) {
        if (!rel[n][rt.field]) rel[n][rt.field] = [];
      }
      return rel[n];
    };

    for (const name of Object.keys(notes)) {
      const e = ensure(name);
      const allFields = (this.settings.relTypes || DEFAULT_REL_TYPES).map((r) => r.field)
        .concat(["partner", "parents", "children", "siblings"]);
      for (const f of [...new Set(allFields)]) {
        e[f] = asList(notes[name].fm[f]).filter((target) => {
          if (!(target in notes)) {
            // Reference without a note: add as placeholder
            notes[target] = { ghost: true, fm: {} };
            ensure(target);
          }
          return true;
        });
      }
    }

    const link = (a, b, f1, f2) => {
      if (!a || !b || a === b) return;
      ensure(a); ensure(b);
      if (!rel[a][f1].includes(b)) rel[a][f1].push(b);
      if (!rel[b][f2].includes(a)) rel[b][f2].push(a);
    };

    for (const name of Object.keys(rel)) {
      for (const p of [...rel[name].parents]) link(name, p, "parents", "children");
      for (const k of [...rel[name].children]) link(name, k, "children", "parents");
      for (const sib of [...rel[name].siblings]) link(name, sib, "siblings", "siblings");
      for (const pa of [...rel[name].partner]) link(name, pa, "partner", "partner");
      for (const rt of (this.settings.relTypes || DEFAULT_REL_TYPES)) {
        if (["partner", "parents", "children", "siblings"].includes(rt.field)) continue;
        const inv = rt.inverse || rt.field;
        for (const other of [...(rel[name][rt.field] || [])]) link(name, other, rt.field, inv);
      }
    }

    // Relation to the self note
    for (const name of Object.keys(notes)) {
      const v = notes[name].fm.relation;
      if (v) link(self, name, "relation", "relation");
    }

    /* When the same pair is stored both directly and as a refinement (step
       parent/child/sibling, spouse vs. partner), keep the refined relation.
       Otherwise the graph would draw two parallel lines for one relationship. */
    const REFINED_OVER = [
      ["step_parents", "parents"], ["step_children", "children"],
      ["step_siblings", "siblings"], ["spouses", "partner"], ["ex_spouses", "partner_ex"],
    ];
    const directInv = (f) => f === "parents" ? "children" : f === "children" ? "parents" : f;
    for (const name of Object.keys(rel)) {
      for (const [ref, direct] of REFINED_OVER) {
        if (!(rel[name][ref] || []).length) continue;
        for (const other of rel[name][ref]) {
          if (rel[name][direct]) rel[name][direct] = rel[name][direct].filter((x) => x !== other);
          if (rel[other] && rel[other][directInv(direct)]) {
            rel[other][directInv(direct)] = rel[other][directInv(direct)].filter((x) => x !== name);
          }
        }
      }
    }

    this._cache = { notes, rel, self };
    this._cacheAt = Date.now();
    return this._cache;
  }
  walk(rel, notes, center, depth, familyOnly, treeOnly) {
    const FAMILY = new Set(["spouses", "ex_spouses", "partner", "partner_ex", "parents", "children", "siblings",
      "step_parents", "step_children", "step_siblings", "uncles", "nephews", "relatives", "grandparents",
      "cousins", "godparents", "godchildren"]);
    const famOnly = familyOnly === undefined
      ? this.settings.expandFamily !== false
      : familyOnly;
    const familyReach = new Map([[center, true]]);
    const found = new Map([[center, { depth: 0, path: [], parent: null }]]);
    const edges = new Map();
    const enabled = this.settings.types;

    const addEdge = (a, b, kind) => {
      if (!a || !b || a === b) return;
      let key, from = a, to = b, type = kind;
      const dir = FIELD_DIRECTION[kind];
      if (dir) {
        // Directional pair (parent/child, step, godparent): one edge, senior -> junior
        const senior = dir.lister === "parent" ? a : b;
        const junior = dir.lister === "parent" ? b : a;
        from = senior; to = junior; type = dir.canonical;
        key = `${type}:${senior}|${junior}`;
      } else {
        const s = [a, b].sort();
        key = `${kind}:${s[0]}|${s[1]}`;
        from = s[0]; to = s[1];
      }
      const t = enabled[settingsTypeKey(type)];
      if (t && t.enabled === false) return;
      if (!edges.has(key)) edges.set(key, { from, to, kind: type });
    };

    let frontier = [center];
    for (let d = 1; d <= depth; d++) {
      /* Gather candidates per node, then pick the most important relation as
         the layout parent so important links become the short tree edge. */
      const best = new Map();
      for (const name of frontier) {
        // Only resolve family branches further — friends and colleagues are terminals
        if (famOnly && !familyReach.get(name)) continue;
        // The self note may be passed through (e.g. a grandchild reaching the
        // grandparents via its parent), so its real family edges are followed.
        // Only its generic "relation" label — which links it to everyone — is
        // not used as a hub, otherwise any graph would fan out to all contacts.
        const selfGateway = name === this.settings.selfNote && center !== this.settings.selfNote;
        const data = rel[name] || {};
        const kinds = (this.settings.relTypes || DEFAULT_REL_TYPES).map((r) => r.field).concat(["relation"]);
        for (const kind of kinds) {
          if (treeOnly && !TREE_KINDS.has(kind)) continue;
          if (selfGateway && kind === "relation") continue;
          for (const other of data[kind] || []) {
            if (other === name || !(other in notes)) continue;
            const famNext = !!familyReach.get(name) && FAMILY.has(kind);
            const allowed = !famOnly || famNext || d === 1;
            if (!allowed) continue;
            addEdge(name, other, kind);
            if (found.has(other)) continue;
            const prio = KIND_PRIORITY[kind] || 999;
            const cur = best.get(other);
            if (!cur || prio < cur.prio) best.set(other, { parent: name, kind, famNext, prio });
          }
        }
      }
      const next = [];
      for (const [other, c] of best) {
        if (found.has(other)) continue;
        found.set(other, { depth: d, path: [...found.get(c.parent).path, c.kind], parent: c.parent });
        familyReach.set(other, c.famNext);
        next.push(other);
      }
      frontier = next;
      if (!frontier.length) break;
    }
    return { found, edges };
  }
  planCompletion() {
    const REL_FIELDS = [...new Set((this.settings.relTypes || DEFAULT_REL_TYPES).map((r) => r.field))]
      .concat(["grandparents"]);
    const notes = this.contacts();
    const raw = {};
    for (const name of Object.keys(notes)) {
      if (notes[name].ghost) continue;
      raw[name] = {};
      for (const f of REL_FIELDS) raw[name][f] = asList(notes[name].fm[f]);
    }
    const know = (n) => raw[n] !== undefined;

    const want = {};
    for (const name of Object.keys(raw)) {
      want[name] = {};
      for (const f of REL_FIELDS) want[name][f] = new Set(raw[name][f]);
    }
    const addTo = (name, field, value) => {
      if (!know(name) || !know(value) || name === value) return false;
      if (want[name][field].has(value)) return false;
      want[name][field].add(value);
      return true;
    };

    /* Fixed point: mutual (inverse) directions for every relation type,
       then sibling parents and grandparents as family-only inferences. */
    const relTypes = (this.settings.relTypes || DEFAULT_REL_TYPES);
    for (let pass = 0; pass < 6; pass++) {
      let changed = false;
      for (const name of Object.keys(raw)) {
        for (const rt of relTypes) {
          const inv = rt.inverse || rt.field;
          for (const t of [...want[name][rt.field]]) {
            if (addTo(t, inv, name)) changed = true;
          }
        }
        /* grandparents: through parents in both directions */
        for (const p of [...want[name].parents]) {
          for (const g of (want[p] ? want[p].parents : [])) if (addTo(name, "grandparents", g)) changed = true;
        }
        for (const c of [...want[name].children]) {
          for (const g of want[name].parents) if (addTo(c, "grandparents", g)) changed = true;
        }
        /* siblings share parents */
        for (const sib of [...want[name].siblings]) {
          if (!know(sib)) continue;
          for (const p of want[name].parents) if (addTo(sib, "parents", p)) changed = true;
          for (const p of want[sib].parents) if (addTo(name, "parents", p)) changed = true;
        }
        /* uncles/aunts are siblings of a parent; nephews/nieces are children of a sibling */
        for (const p of [...want[name].parents]) {
          if (!want[p]) continue;
          for (const s of want[p].siblings) if (addTo(name, "uncles", s)) changed = true;
        }
        for (const sib of [...want[name].siblings]) {
          if (!want[sib]) continue;
          for (const c of want[sib].children) if (addTo(name, "nephews", c)) changed = true;
        }
      }
      if (!changed) break;
    }

    /* Diff: only additions */
    const plan = [];
    for (const name of Object.keys(want)) {
      for (const f of REL_FIELDS) {
        const add = [...want[name][f]].filter((x) => !raw[name][f].includes(x));
        if (add.length) plan.push({ kind: "relation", name, field: f, add: add.sort() });
      }
    }

    for (const item of this.auxIssues(notes)) plan.push(item);
    for (const item of this.conflictIssues(notes)) plan.push(item);
    return plan;
  }

  /* Pairs linked through two or more relation groups (e.g. partner + colleague) */
  conflictIssues(notes) {
    const pairGroups = new Map();
    const keyOf = (a, b) => [a, b].sort().join("\u0000");
    for (const name of Object.keys(notes)) {
      if (notes[name].ghost) continue;
      const fm = notes[name].fm || {};
      for (const rt of (this.settings.relTypes || DEFAULT_REL_TYPES)) {
        for (const t of asList(fm[rt.field])) {
          if (!t || t === name) continue;
          const key = keyOf(name, t);
          if (!pairGroups.has(key)) pairGroups.set(key, { a: [name, t].sort()[0], b: [name, t].sort()[1], groups: new Set() });
          pairGroups.get(key).groups.add(rt.group);
        }
      }
    }
    const out = [];
    for (const rec of pairGroups.values()) {
      if (rec.groups.size > 1) {
        out.push({ kind: "conflict", name: rec.a, other: rec.b, groups: [...rec.groups].sort(), action: "warn" });
      }
    }
    return out;
  }

  /* Additions needed so that `name` and its contacts are mutually linked */
  syncPlan(name) {
    const notes = this.contacts();
    const relTypes = (this.settings.relTypes || DEFAULT_REL_TYPES);
    const know = (n) => notes[n] && !notes[n].ghost;
    const raw = {};
    const load = (n) => {
      if (raw[n] !== undefined || !know(n)) return;
      raw[n] = {};
      for (const rt of relTypes) raw[n][rt.field] = new Set(asList((notes[n].fm || {})[rt.field]));
    };
    load(name);
    const plan = [];
    for (const rt of relTypes) {
      const inv = rt.inverse || rt.field;
      for (const t of asList((notes[name].fm || {})[rt.field])) {
        load(t);
        if (!know(t) || raw[t][inv].has(name)) continue;
        raw[t][inv].add(name);
        plan.push({ kind: "relation", name: t, field: inv, add: [name] });
      }
    }
    return plan;
  }
  /* Circle/group for a contact. */
  circleOf(name, notes) {
    const fm = (notes[name] && notes[name].fm) || {};
    const field = this.settings.circleField || "circle";
    const raw = fm[field];
    if (raw !== undefined && raw !== null && raw !== "") {
      const list = asList(raw).map(normalizeGroup).filter(Boolean);
      if (list.length) return list;
    }
    if (this.settings.circleFallback === false) return [];
    const auto = this.autoMeta ? this.autoMeta(name) : null;
    if (auto && auto.group) return [auto.group];
    if (["partner", "parents", "children", "siblings"].some((f) => asList(fm[f]).length)) return ["family"];
    return ["none"];
  }
  autoMeta(name) {
    const me = this.settings.selfNote;
    if (!name || name === me) return null;
    const { rel } = this.buildGraph();
    const mine = rel[me] || {};
    const order = ["family", "friends", "work", "neighborhood", "acquaintances", "other"];
    let best = null;
    for (const rt of (this.settings.relTypes || DEFAULT_REL_TYPES)) {
      if (rt.field === "relation") continue;
      if (!(mine[rt.field] || []).includes(name)) continue;
      const rank = order.indexOf(rt.group);
      if (!best || rank < best.rank) {
        best = { field: rt.field, key: rt.key, label: rt.n, group: rt.group, rank: rank < 0 ? 99 : rank };
      }
    }
    return best;
  }

  auxIssues(notes) {
    const folder = this.settings.folder;
    const images = new Map();
    for (const f of this.app.vault.getFiles()) {
      if (!f.path.startsWith(`${folder}/Anhänge/`)) continue;
      if (!/\.(png|jpe?g|webp)$/i.test(f.name)) continue;
      images.set(f.name.toLowerCase(), f.name);
    }

    const out = [];

    /* Ambiguous names: same first and last name in multiple notes */
    const byPair = new Map();
    for (const n of Object.keys(notes)) {
      if (notes[n].ghost) continue;
      const fm = notes[n].fm || {};
      const pair = `${String(fm.first_name || "").toLowerCase()} ${String(fm.last_name || "").toLowerCase()}`.trim();
      if (!pair) continue;
      if (!byPair.has(pair)) byPair.set(pair, []);
      byPair.get(pair).push(n);
    }
    for (const [pair, list] of byPair) {
      if (list.length < 2) continue;
      for (const n of list) {
        out.push({ kind: "duplicate_name", name: n, field: "__name", value: pair, action: "warn", others: list.filter((x) => x !== n) });
      }
    }

    for (const name of Object.keys(notes)) {
      if (notes[name].ghost) continue;
      const fm = notes[name].fm || {};

      /* Profile picture */
      const declared = [fm.image, fm.image_embedded].find(Boolean);
      if (!declared) {
        const hit = [".png", ".jpg", ".jpeg", ".webp"]
          .map((ext) => images.get((name + ext).toLowerCase()))
          .find(Boolean);
        if (hit) out.push({ kind: "image", name, field: "image", value: `[[${hit}]]`, action: "set" });
      } else {
        const m = String(declared).match(/\[\[([^\]|]+)/);
        const target = m ? m[1].trim() : String(declared).trim();
        if (target && !images.has(target.toLowerCase())) {
          out.push({ kind: "image", name, field: "image", value: target, action: "missing" });
        }
      }

      /* Circle */
      const derived = this.circleOf(name, notes).filter((k) => k !== "none");
      if (!fm.circle && derived.length) {
        out.push({ kind: "circle", name, field: "circle", value: derived[0], action: "set" });
      }

      /* Derive relation to the self note from relations */
      if (!fm.relation) {
        const meta = this.autoMeta(name);
        if (meta && meta.label) {
          out.push({ kind: "name", name, field: "relation", value: meta.key || meta.label, action: "set" });
        }
      }

      /* Names */
      const parts = name.trim().split(/\s+/);
      const lastName = parts.length > 1 ? parts[parts.length - 1] : "";
      const firstName = parts.length > 1 ? parts.slice(0, -1).join(" ") : parts[0];
      if (!fm.first_name && firstName) out.push({ kind: "name", name, field: "first_name", value: firstName, action: "set" });
      if (!fm.last_name && lastName) out.push({ kind: "name", name, field: "last_name", value: lastName, action: "set" });
      const aliases = asList(fm.aliases);
      if (!aliases.length && firstName && firstName !== name) {
        out.push({ kind: "name", name, field: "aliases", value: firstName, action: "set" });
      }
    }
    return out;
  }
}

module.exports = { sectorOfField, sectorLayout, treeLayout, GraphBuilder };
