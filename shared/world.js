'use strict';
/* ============================================================
   ВЫМЫШЛЕННАЯ ГЕОГРАФИЯ
   Процедурная, но стабильная от запуска к запуску: один и тот же край, чтобы игрок его выучил.
   Единица координат = 1 км. Мир 480×360 км.
   ============================================================ */

const WW = 480, WH = 360, PX = 3;

/* южный берег: море внизу */
const coastY = x => 294 + 20 * (fbm(x * .013, 3.3, 11, 4) - .5) * 2.2 - (x < 70 ? 14 * (1 - x / 70) : 0);

/* восточная граница с Аскенией */
const borderX = y => 401 + 24 * (fbm(2.1, y * .012, 23, 4) - .5) * 2.2;

/* полуостров Сарма — аскенийский, вдаётся в наше море */
const PEN = { x: 390, y: 324, rx: 50, ry: 28 };

function penIn(x, y) {
  const dx = (x - PEN.x) / PEN.rx, dy = (y - PEN.y) / PEN.ry;
  return dx * dx + dy * dy + (fbm(x * .06, y * .06, 5, 3) - .5) * .5 < 1;
}

const isLand = (x, y) => y < coastY(x) || penIn(x, y);

/** 0 — вода, 1 — наша территория, 2 — территория противника */
function side(x, y) {
  if (x < 0 || y < 0 || x > WW || y > WH) return x > WW ? 2 : 0;
  if (!isLand(x, y)) return 0;
  if (x > borderX(y)) return 2;
  if (y > coastY(x) - 2 && penIn(x, y)) return 2;
  return 1;
}

const WD = { cities: [], towns: [], rivers: [], roads: [], villages: [], bridges: [], lines: [], forests: [], graph: null };

const TOWN_DEF = [
  ['Ольховка', 'Ольховки'], ['Березань', 'Березани'], ['Красноселье', 'Красноселья'], ['Заречное', 'Заречного'],
  ['Липовец', 'Липовца'], ['Сосновка', 'Сосновки'], ['Яблонов', 'Яблонова'], ['Тихий Брод', 'Тихого Брода'],
  ['Каменка', 'Каменки'], ['Вишнёвое', 'Вишнёвого'], ['Медведовка', 'Медведовки'], ['Луговое', 'Лугового'],
  ['Глинск', 'Глинска'], ['Ракитное', 'Ракитного'], ['Дубровка', 'Дубровки'], ['Озёрное', 'Озёрного'],
  ['Верхняя Ирва', 'Верхней Ирвы'], ['Ясенево', 'Ясенева'], ['Подгорное', 'Подгорного'], ['Калиновка', 'Калиновки'],
  ['Межгорье', 'Межгорья'], ['Белая Криница', 'Белой Криницы'], ['Лесное', 'Лесного'], ['Новоселица', 'Новоселицы'],
  ['Рудня', 'Рудни'], ['Солонцы', 'Солонцов'], ['Старый Вал', 'Старого Вала'], ['Гречаники', 'Гречаников'],
  ['Полесье', 'Полесья'], ['Хуторок', 'Хуторка'], ['Пристань', 'Пристани'], ['Зелёный Гай', 'Зелёного Гая'],
  ['Криничное', 'Криничного'], ['Боровое', 'Борового'], ['Ивановка', 'Ивановки'], ['Плёсы', 'Плёсов']
];

const cityR = c => c.town ? 1.4 + c.pop * 1.6 : c.pop * 2.2 + 1.6;

/* название, родительный падеж, x, y, «вес» (размер), enemy? */
const CITY_DEF = [
  ['Вельград', 'Вельграда', 205, 158, 3],
  ['Ставна', 'Ставны', 342, 84, 2],
  ['Солемар', 'Солемара', 150, -1, 2],
  ['Дарень', 'Дареня', 92, 108, 1],
  ['Лисова', 'Лисовой', 118, 214, 1],
  ['Тарновец', 'Тарновца', 292, 188, 1],
  ['Белояр', 'Белояра', 300, -1, 1],
  ['Кремнев', 'Кремнева', 256, 98, 1],
  ['Зорянск', 'Зорянска', 48, 244, 1],
  ['Бродно', 'Бродно', 360, 168, 1],
  ['Ясногорь', 'Ясногоря', 160, 58, 1],
  ['Горинь', 'Гориня', 62, 40, 1],
  ['Тарск', 'Тарска', 452, 58, 2, 1],
  ['Бельск', 'Бельска', 458, 196, 2, 1],
  ['Сарма', 'Сармы', 398, 334, 1, 1]
];

/** сдвинуть точку внутрь нашей территории */
function nudgeOwn(p) {
  const q = { x: p.x, y: p.y };
  for (let i = 0; i < 90 && side(q.x, q.y) !== 1; i++) { q.x += (210 - q.x) * .05; q.y += (150 - q.y) * .05 }
  return q;
}

function riverPath(x0, y0, tx, ty, s, join) {
  const pts = [{ x: x0, y: y0 }];
  let x = x0, y = y0;
  for (let i = 0; i < 600; i++) {
    const a = Math.atan2(ty - y, tx - x) + (fbm(x * .025, y * .025, s, 3) - .5) * 2.3;
    x += Math.cos(a) * 1.5; y += Math.sin(a) * 1.5;
    pts.push({ x, y });
    if (y > 2 && !isLand(x, y)) break;
    if (Math.hypot(tx - x, ty - y) < 2) break;
    if (join && join.some(p => Math.hypot(p.x - x, p.y - y) < 1.4)) break;
  }
  return pts;
}

/** извилистая дорога из a в b: n отрезков, отклонение до amp км (от зерна) */
function bendy(a, b, n, amp, seed) {
  const L = dist(a, b) || 1, nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L, pts = [];
  for (let q = 0; q <= n; q++) {
    const t = q / n, o = (q && q < n) ? (fbm(seed * .13 + t * 2.7, seed * .07, 91, 2) - .5) * amp * 2 * Math.sin(Math.PI * t) : 0;
    pts.push({ x: a.x + (b.x - a.x) * t + nx * o, y: a.y + (b.y - a.y) * t + ny * o });
  }
  return pts;
}

/** площадки защищаемых объектов: { n, type, x, y, v } (данные — OBJ_SITES) */
function objectSites() {
  const dam = nearestOn(WD.rivers[0].pts, { x: 225, y: 240 });
  return OBJ_SITES.map(([n, type, at, dx, dy, v]) => {
    const c = at === 'dam' ? dam : WD.cities.find(x => x.n === at);
    const p = nudgeOwn({ x: c.x + dx, y: c.y + dy });
    return { n, type, x: p.x, y: p.y, v };
  });
}

function nearestOn(pts, p) {
  let b = pts[0], bd = 1e9;
  for (const q of pts) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; b = q } }
  return b;
}

function buildWorld() {
  /* реки */
  const main = riverPath(182, -8, 228, 345, 101);
  WD.rivers.push({ n: 'Вельна', w: 1.35, pts: main });
  const j = nearestOn(main, { x: 215, y: 215 });
  WD.rivers.push({ n: 'Ирва', w: .85, pts: riverPath(376, 66, j.x, j.y, 202, main) });
  WD.rivers.push({ n: 'Лоза', w: .7, pts: riverPath(28, 26, 112, 330, 303) });
  WD.rivers.push({ n: 'Тиша', w: .6, pts: riverPath(330, 240, 250, 300, 404, main) });

  /* города */
  for (const d of CITY_DEF) {
    let p = { x: d[2], y: d[3] };
    if (p.y < 0) p.y = coastY(p.x) - 5;
    if (!d[5]) p = nudgeOwn(p);
    WD.cities.push({ n: d[0], gen: d[1], x: p.x, y: p.y, pop: d[4], enemy: !!d[5] });
  }
  /* столицу края ставим на реке */
  const cap = WD.cities[0], rp = nearestOn(main, cap);
  cap.x = rp.x + 2.2; cap.y = rp.y + .5;

  let sd = 1234;
  const sr = () => { sd = (Math.imul(sd, 1103515245) + 12345) | 0; return ((sd >>> 8) & 0xffff) / 65536 };

  for (const [n, gen] of TOWN_DEF) {
    for (let k = 0; k < 400; k++) {
      const p = { x: 12 + sr() * (WW - 24), y: 10 + sr() * (WH - 20) };
      if (side(p.x, p.y) !== 1 || borderX(p.y) - p.x < 7 || coastY(p.x) - p.y < 3) continue;
      if (WD.cities.some(c => dist(c, p) < 16 + c.pop * 3) || WD.towns.some(t => dist(t, p) < 14)) continue;
      if (WD.rivers.some(r => r.pts.some(q => Math.abs(q.x - p.x) < 1.3 && Math.abs(q.y - p.y) < 1.3))) continue;
      WD.towns.push({ n, gen, x: p.x, y: p.y, pop: .45 + sr() * .55, town: 1 });
      break;
    }
  }

  const cs = WD.cities, edges = new Set();
  cs.forEach((a, i) => {
    const nb = cs.map((b, k) => ({ k, d: dist(a, b) })).filter(o => o.k !== i).sort((x, y) => x.d - y.d).slice(0, 3);
    nb.forEach((o, k) => { if (k < 2 || o.d < 90) edges.add(Math.min(i, o.k) + '-' + Math.max(i, o.k)) });
  });
  for (const e of edges) {
    const [i, k] = e.split('-').map(Number), a = cs[i], b = cs[k];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (!isLand(mid.x, mid.y)) continue;
    if (a.enemy !== b.enemy) continue;
    const pts = [], L = dist(a, b), n = Math.max(12, Math.round(L / 2.5)), nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
    for (let q = 0; q <= n; q++) {
      const t = q / n, o = (q && q < n) ? (fbm(a.x * .1 + t * 3, b.y * .1, 77, 2) - .5) * 14 * Math.sin(Math.PI * t) : 0;
      pts.push({ x: a.x + (b.x - a.x) * t + nx * o, y: a.y + (b.y - a.y) * t + ny * o });
    }
    WD.roads.push({ pts, main: a.pop + b.pop >= 4, a: a.n, b: b.n });
  }
  for (const t of WD.towns) {
    const hubs = [...WD.cities.filter(c => !c.enemy), ...WD.towns.filter(o => o !== t)]
      .map(c => ({ c, d: dist(c, t) })).sort((x, y) => x.d - y.d);
    let made = 0;
    for (const { c, d } of hubs) {
      if (made >= 2 || d > 48) break;
      const key = [t.n, c.n].sort().join('|');
      if (edges.has(key)) continue;
      const mid = { x: (t.x + c.x) / 2, y: (t.y + c.y) / 2 };
      if (side(mid.x, mid.y) !== 1) continue;
      edges.add(key);
      WD.roads.push({ pts: bendy(t, c, Math.max(4, Math.round(d / 3)), 4, t.x * 3 + c.y), main: false, a: t.n, b: c.n, sec: 1 });
      made++;
    }
    if (!made) { const rd = roadDist(t); if (rd.p) joinRoad(t, rd, { main: false, sec: 1 }, 2.5) }
  }

  /* мосты там, где дороги пересекают крупные реки */
  for (const r of WD.rivers) {
    if (r.w < .8) continue;
    for (const rd of WD.roads) {
      for (let i = 1; i < rd.pts.length; i++) {
        const q = nearestOn(r.pts, rd.pts[i]);
        if (dist(q, rd.pts[i]) < 1.6 && !WD.bridges.some(b => dist(b, q) < 12)) {
          WD.bridges.push({ x: q.x, y: q.y, n: 'мост через ' + (r.n === 'Вельна' ? 'Вельну' : r.n), main: rd.main });
        }
      }
    }
  }

  for (let i = 0; i < 420; i++) {
    const x = sr() * WW, y = sr() * WH;
    if (side(x, y) !== 1) continue;
    if ([...WD.cities, ...WD.towns].some(c => dist(c, { x, y }) < cityR(c) + 1.5)) continue;
    WD.villages.push({ x, y, s: .4 + sr() * .8 });
  }

  /* подъезды: от каждого объекта к ближайшей трассе — промышленная площадка без дороги не бывает */
  for (const o of objectSites()) {
    const rd = roadDist(o);
    if (rd.p && rd.d > .8) joinRoad(o, rd, { main: false, spur: 1 }, 3, 6);
  }
  /* грунтовки: деревни подальше от трасс соединены с ними просёлком.
     Тяжёлая техника по ним проходит, поэтому до обжитого места почти всегда есть подъезд. */
  /* сеть растёт от трасс: каждый раз подключаем деревню, ближайшую к уже построенным дорогам */
  const left = WD.villages.map(v => ({ v, ...roadDist(v) }));
  for (let guard = 0; guard < left.length; guard++) {
    let bi = -1;
    for (let i = 0; i < left.length; i++) if (left[i].d >= 2.2 && (bi < 0 || left[i].d < left[bi].d)) bi = i;
    if (bi < 0 || left[bi].d > 45) break;
    const it = left.splice(bi, 1)[0];
    const rd = roadDist(it.v);
    const road = joinRoad(it.v, rd, { main: false, dirt: 1 }, 2.5);
    for (const o of left) for (let i = 1; i < road.pts.length; i++) {
      const g = segDist(o.v, road.pts[i - 1], road.pts[i]);
      if (g.d < o.d) { o.d = g.d; o.p = g.p }
    }
  }
  const lineHubs = [cs[0], cs[1], cs[3], cs[4], cs[7], cs[2], cs[9]];
  for (let i = 1; i < lineHubs.length; i++) {
    const a = lineHubs[0], b = lineHubs[i], pts = [];
    for (let q = 0; q <= 8; q++) {
      const t = q / 8;
      pts.push({ x: a.x + (b.x - a.x) * t + (q && q < 8 ? (sr() - .5) * 8 : 0), y: a.y + (b.y - a.y) * t + (q && q < 8 ? (sr() - .5) * 8 : 0) });
    }
    WD.lines.push({ pts });
  }
  WD.graph = buildRoadGraph();
}

function joinRoad(a, rd, kind, amp, n) {
  const host = WD.roads[rd.r];
  if (host) {
    const q = { x: rd.p.x, y: rd.p.y };
    if (dist(q, host.pts[rd.i - 1]) > .05 && dist(q, host.pts[rd.i]) > .05) host.pts.splice(rd.i, 0, q);
    rd.p = q;
  }
  const road = Object.assign({ pts: bendy(a, rd.p, n || Math.max(3, Math.round(dist(a, rd.p) / 2.5)), amp, a.x + a.y) }, kind);
  road.pts[road.pts.length - 1] = rd.p;
  WD.roads.push(road);
  return road;
}

const ROAD_SPEED = { main: 1, sec: .9, plain: .85, spur: .8, dirt: .6 };
const roadSpeed = r => r.main ? ROAD_SPEED.main : r.dirt ? ROAD_SPEED.dirt : r.spur ? ROAD_SPEED.spur : r.sec ? ROAD_SPEED.sec : ROAD_SPEED.plain;

function buildRoadGraph() {
  const nodes = [], idx = new Map();
  const key = p => Math.round(p.x * 20) + ',' + Math.round(p.y * 20);
  const node = p => {
    const k = key(p);
    let i = idx.get(k);
    if (i == null) { i = nodes.length; idx.set(k, i); nodes.push({ x: p.x, y: p.y, e: [] }) }
    return i;
  };
  WD.roads.forEach((r, ri) => {
    const sp = roadSpeed(r);
    let prev = node(r.pts[0]);
    for (let i = 1; i < r.pts.length; i++) {
      const cur = node(r.pts[i]);
      if (cur !== prev) {
        const L = dist(nodes[prev], nodes[cur]);
        nodes[prev].e.push([cur, L / sp, ri]);
        nodes[cur].e.push([prev, L / sp, ri]);
      }
      prev = cur;
    }
  });
  const ends = nodes.map((n, i) => i).filter(i => nodes[i].e.length === 1);
  for (const i of ends) {
    let b = -1, bd = 1.6;
    for (let k = 0; k < nodes.length; k++) {
      if (k === i || nodes[i].e.some(e => e[0] === k)) continue;
      const d = Math.abs(nodes[k].x - nodes[i].x) + Math.abs(nodes[k].y - nodes[i].y);
      if (d < bd) { bd = d; b = k }
    }
    if (b >= 0) { const L = dist(nodes[i], nodes[b]); nodes[i].e.push([b, L / .5, -1]); nodes[b].e.push([i, L / .5, -1]) }
  }
  const cell = 10, grid = new Map();
  nodes.forEach((n, i) => {
    const k = Math.floor(n.x / cell) + ',' + Math.floor(n.y / cell);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  });
  return { nodes, grid, cell };
}

function nearNode(p, maxR) {
  const g = WD.graph;
  if (!g) return -1;
  const cx0 = Math.floor(p.x / g.cell), cy0 = Math.floor(p.y / g.cell);
  let b = -1, bd = maxR || 1e9;
  for (let r = 0; r <= 4; r++) {
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const list = g.grid.get((cx0 + dx) + ',' + (cy0 + dy));
      if (!list) continue;
      for (const i of list) { const d = dist(g.nodes[i], p); if (d < bd) { bd = d; b = i } }
    }
    if (b >= 0 && bd < r * g.cell) break;
  }
  return b;
}

function roadRoute(a, b) {
  const g = WD.graph;
  if (!g) return null;
  const s0 = nearNode(a), t0 = nearNode(b);
  if (s0 < 0 || t0 < 0) return null;
  if (s0 === t0) return { pts: [g.nodes[s0]], cost: 0 };
  const N = g.nodes, n = N.length;
  const cost = new Float64Array(n).fill(Infinity), from = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  const heap = [];
  const push = (i, f) => {
    heap.push([f, i]);
    let c = heap.length - 1;
    while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break;[heap[p], heap[c]] = [heap[c], heap[p]]; c = p }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let c = 0;
      for (;;) {
        const l = c * 2 + 1, r = l + 1;
        let m = c;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === c) break;
        [heap[m], heap[c]] = [heap[c], heap[m]]; c = m;
      }
    }
    return top;
  };
  const T = N[t0];
  cost[s0] = 0; push(s0, dist(N[s0], T));
  while (heap.length) {
    const [, i] = pop();
    if (done[i]) continue;
    done[i] = 1;
    if (i === t0) break;
    for (const [j, w] of N[i].e) {
      const c2 = cost[i] + w;
      if (c2 < cost[j]) { cost[j] = c2; from[j] = i; push(j, c2 + dist(N[j], T)) }
    }
  }
  if (!isFinite(cost[t0])) return null;
  const pts = [];
  for (let i = t0; i >= 0; i = from[i]) pts.push({ x: N[i].x, y: N[i].y });
  pts.reverse();
  return { pts: simplifyPath(pts, .12), cost: cost[t0] };
}

function simplifyPath(pts, eps) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1], b = pts[i + 1];
    if (segDist(pts[i], a, b).d > eps) out.push(pts[i]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** ближайшая дорога — тяжёлая техника не может встать в чистом поле далеко от трассы */
function roadDist(p) {
  let bd = 1e9, bp = null, br = -1, bi = -1;
  for (let r = 0; r < WD.roads.length; r++) {
    const pts = WD.roads[r].pts;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (Math.min(a.x, b.x) - bd > p.x || Math.max(a.x, b.x) + bd < p.x || Math.min(a.y, b.y) - bd > p.y || Math.max(a.y, b.y) + bd < p.y) continue;
      const s = segDist(p, a, b);
      if (s.d < bd) { bd = s.d; bp = s.p; br = r; bi = i }
    }
  }
  return { d: bd, p: bp, r: br, i: bi };
}

const inCity = p => WD.cities.find(c => !c.enemy && dist(c, p) < c.pop * 2.2 + 1.6);

function settleAt(p) {
  for (const c of WD.cities) if (!c.enemy && dist(c, p) < cityR(c)) return { n: c.n, gen: c.gen, dens: c.pop >= 3 ? 3 : c.pop >= 2 ? 2 : 1.2, city: 1, x: c.x, y: c.y };
  for (const t of WD.towns) if (dist(t, p) < cityR(t)) return { n: t.n, gen: t.gen, dens: .45 + t.pop * .4, town: 1, x: t.x, y: t.y };
  for (const v of WD.villages) if (Math.abs(v.x - p.x) < .9 && Math.abs(v.y - p.y) < .9) {
    const t = nearSettle(p);
    return { n: t ? 'деревня у ' + t.gen : 'деревня', gen: t ? 'деревни у ' + t.gen : 'деревни', dens: .22, village: 1, x: v.x, y: v.y };
  }
  return null;
}

const nearCity = p => {
  let b = null, bd = 1e9;
  for (const c of WD.cities) { if (c.enemy) continue; const d = dist(c, p); if (d < bd) { bd = d; b = c } }
  return b;
};

function nearSettle(p) {
  let b = null, bd = 1e9;
  for (const c of WD.cities) { if (c.enemy) continue; const d = dist(c, p) - c.pop * 6; if (d < bd) { bd = d; b = c } }
  for (const t of WD.towns) { const d = dist(t, p); if (d < bd) { bd = d; b = t } }
  return b;
}

/** «в 12 км северо-западнее Дареня» — как говорят в эфире */
function placeName(p) {
  const c = nearSettle(p);
  if (!c) return 'кв. ' + sq(p);
  const d = dist(c, p);
  if (d < cityR(c) + .5) return c.n;
  return Math.round(d) + ' км ' + DIRS[dirIdx(p.x - c.x, p.y - c.y)] + 'нее ' + c.gen;
}
