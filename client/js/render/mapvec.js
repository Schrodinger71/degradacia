'use strict';

const MAPV = { ready: false, towns: [], roads: [], lines: [] };

function bboxOf(pts) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y }
  return { x0, y0, x1, y1 };
}

function blob(c, seed) {
  const R = cityR(c), n = 22, pts = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2;
    const k = .72 + .5 * vnoise(Math.cos(a) * 1.7 + seed, Math.sin(a) * 1.7 + seed * .3, 41);
    pts.push({ x: c.x + Math.cos(a) * R * k, y: c.y + Math.sin(a) * R * k * .86 });
  }
  return pts;
}

function prepMapVec() {
  if (MAPV.ready) return;
  let seed = 1;
  const all = [...WD.cities.map(c => ({ c, big: 1 })), ...WD.towns.map(c => ({ c, big: 0 }))];
  MAPV.towns = all.map(({ c, big }) => {
    seed += 7.3;
    const shape = blob(c, seed);
    const ang = vnoise(c.x * .1, c.y * .1, 5) * Math.PI;
    const inner = big ? blob({ x: c.x, y: c.y, pop: c.pop * .45, town: c.town }, seed + 3) : null;
    return { c, big, shape, inner, ang, bb: bboxOf(shape), step: big ? .55 : .7 };
  });
  const rank = r => r.main ? 3 : r.sec ? 2 : r.dirt ? 0 : 1;
  MAPV.roads = WD.roads.map(r => ({ r, bb: bboxOf(r.pts), rank: rank(r) })).sort((a, b) => a.rank - b.rank);
  MAPV.lines = WD.lines.map(l => ({ l, bb: bboxOf(l.pts) }));
  MAPV.rivers = WD.rivers.map(r => ({ r, bb: bboxOf(r.pts) }));
  MAPV.vill = WD.villages.map((v, i) => {
    const n = 3 + (i * 7) % 5, hs = [];
    for (let k = 0; k < n; k++) {
      const a = h2(i, k, 3) * 6.28, d = Math.sqrt(h2(i, k, 9)) * (.35 + v.s * .45);
      hs.push({ x: v.x + Math.cos(a) * d, y: v.y + Math.sin(a) * d, w: .09 + h2(i, k, 4) * .08, a: h2(i, k, 6) });
    }
    return { v, hs };
  });
  MAPV.ready = true;
}

function visBB(bb, s, pad) {
  const a = w2s({ x: bb.x0, y: bb.y0 }), b = w2s({ x: bb.x1, y: bb.y1 });
  const m = (pad || 0) * s;
  return b.x >= -m && a.x <= CW + m && b.y >= -m && a.y <= CH + m;
}

function polyPath(pts, close) {
  cx.beginPath();
  for (let i = 0; i < pts.length; i++) { const q = w2s(pts[i]); i ? cx.lineTo(q.x, q.y) : cx.moveTo(q.x, q.y) }
  if (close) cx.closePath();
}

function drawMapVec(s) {
  prepMapVec();
  cx.save();
  cx.lineJoin = 'round'; cx.lineCap = 'round';

  for (const { r, bb } of MAPV.rivers) {
    if (!visBB(bb, s, 4)) continue;
    polyPath(r.pts);
    cx.strokeStyle = '#0f2f3d'; cx.lineWidth = Math.max(1.6, (r.w + .5) * s * .55); cx.stroke();
    cx.strokeStyle = '#2a6585'; cx.lineWidth = Math.max(1, r.w * s * .32); cx.stroke();
  }

  for (const t of MAPV.towns) {
    if (!visBB(t.bb, s, 2)) continue;
    polyPath(t.shape, true);
    cx.fillStyle = t.c.enemy ? 'rgba(104,70,64,.55)' : t.big ? 'rgba(112,104,88,.62)' : 'rgba(104,98,82,.55)';
    cx.fill();
    cx.strokeStyle = t.c.enemy ? 'rgba(150,100,90,.5)' : 'rgba(170,160,135,.45)'; cx.lineWidth = 1; cx.stroke();
    if (t.inner) { polyPath(t.inner, true); cx.fillStyle = 'rgba(130,120,100,.45)'; cx.fill() }
    if (s > 4.5) {
      cx.save();
      polyPath(t.shape, true); cx.clip();
      const R = cityR(t.c) * 1.3, ca = Math.cos(t.ang), sa = Math.sin(t.ang);
      cx.strokeStyle = `rgba(30,28,24,${clamp((s - 4.5) / 6, .25, .7)})`;
      cx.lineWidth = clamp(s * .05, .6, 2.2);
      cx.beginPath();
      for (let d = -R; d <= R; d += t.step) {
        for (const [ux, uy, vx, vy] of [[ca, sa, -sa, ca], [-sa, ca, ca, sa]]) {
          const a = w2s({ x: t.c.x + ux * d - vx * R, y: t.c.y + uy * d - vy * R }), b = w2s({ x: t.c.x + ux * d + vx * R, y: t.c.y + uy * d + vy * R });
          cx.moveTo(a.x, a.y); cx.lineTo(b.x, b.y);
        }
      }
      cx.stroke();
      cx.restore();
    }
  }

  if (s > 2.6) {
    const hs = s > 7;
    cx.fillStyle = 'rgba(150,138,108,.85)';
    for (const { v, hs: houses } of MAPV.vill) {
      const q = w2s(v);
      if (q.x < -20 || q.y < -20 || q.x > CW + 20 || q.y > CH + 20) continue;
      if (!hs) { const r = clamp(s * .6, 2, 4); cx.fillRect(q.x - r / 2, q.y - r / 2, r, r); continue }
      for (const h of houses) {
        const p = w2s(h), w = Math.max(2.6, h.w * s * 1.4);
        cx.fillRect(p.x - w / 2, p.y - w / 2, w, w * .8);
      }
    }
  }

  if (s > 2.8) {
    cx.setLineDash([Math.max(3, s * .9), Math.max(3, s * .9)]);
    cx.strokeStyle = 'rgba(150,140,190,.32)'; cx.lineWidth = 1;
    for (const { l, bb } of MAPV.lines) { if (!visBB(bb, s, 2)) continue; polyPath(l.pts); cx.stroke() }
    cx.setLineDash([]);
  }

  const W = { 3: [clamp(s * .55, 2.4, 9), clamp(s * .36, 1.4, 6.4), '#d9b56a'], 2: [clamp(s * .42, 1.9, 7), clamp(s * .26, 1.1, 4.8), '#cbb88a'], 1: [clamp(s * .34, 1.6, 5.6), clamp(s * .2, .9, 3.8), '#b8a98a'], 0: [0, clamp(s * .16, .8, 3), '#a8987a'] };
  for (const pass of [0, 1]) {
    for (const { r, bb, rank } of MAPV.roads) {
      if (rank === 0 && s < 2.2) continue;
      if (!visBB(bb, s, 2)) continue;
      const [cw, fw, col] = W[rank];
      polyPath(r.pts);
      if (pass === 0) {
        if (!cw) continue;
        cx.strokeStyle = 'rgba(14,16,12,.85)'; cx.lineWidth = cw; cx.stroke();
      } else {
        cx.strokeStyle = col; cx.lineWidth = fw;
        if (rank === 0) cx.setLineDash([Math.max(2, s * .6), Math.max(2, s * .45)]);
        cx.globalAlpha = rank === 0 ? .8 : .95;
        cx.stroke();
        cx.setLineDash([]); cx.globalAlpha = 1;
      }
    }
  }

  for (const b of WD.bridges) {
    const q = w2s(b), w = clamp(s * .9, 4, 14);
    if (!onScreen(q, 20)) continue;
    cx.strokeStyle = 'rgba(230,220,190,.9)'; cx.lineWidth = clamp(s * .25, 1.4, 4);
    cx.beginPath(); cx.moveTo(q.x - w / 2, q.y - w * .35); cx.lineTo(q.x + w / 2, q.y - w * .35); cx.moveTo(q.x - w / 2, q.y + w * .35); cx.lineTo(q.x + w / 2, q.y + w * .35); cx.stroke();
  }
  cx.restore();
}

const MARK_SHAPE = { missile: 'tri', gun: 'circ', drone: 'x', radar: 'dia', ew: 'zig', sup: 'sq', air: 'chev', post: 'eye', fake: 'tri' };

function unitShape(k) {
  const T = UT[k];
  if (T.fake) return 'fake';
  if (T.air) return 'air';
  if (T.w) return T.w.kind;
  if (T.radar) return 'radar';
  if (T.ewr) return 'ew';
  if (k === 'post') return 'post';
  return 'sup';
}

const UNIT_LOD = 7;
const unitPx = s => s < UNIT_LOD ? 0 : clamp(s * 3, 28, 100);
const objPx = s => s < UNIT_LOD ? 0 : clamp(s * 3.6, 34, 120);

function drawMarker(g, x, y, kind, col, sel, r) {
  r = r || 6;
  g.save(); g.translate(x, y);
  if (sel) { g.strokeStyle = '#f2b33d'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, r + 4, 0, 7); g.stroke() }
  g.fillStyle = 'rgba(8,13,18,.9)'; g.strokeStyle = col; g.lineWidth = 1.6;
  g.beginPath();
  const sh = MARK_SHAPE[kind] || 'sq';
  if (sh === 'tri') { g.moveTo(0, -r); g.lineTo(r * .95, r * .75); g.lineTo(-r * .95, r * .75); g.closePath() }
  else if (sh === 'circ') g.arc(0, 0, r * .85, 0, 7);
  else if (sh === 'dia') { g.moveTo(0, -r); g.lineTo(r, 0); g.lineTo(0, r); g.lineTo(-r, 0); g.closePath() }
  else if (sh === 'chev') { g.moveTo(0, -r); g.lineTo(r, r * .7); g.lineTo(0, r * .2); g.lineTo(-r, r * .7); g.closePath() }
  else if (sh === 'eye') g.ellipse(0, 0, r, r * .6, 0, 0, 7);
  else rr(g, -r * .8, -r * .8, r * 1.6, r * 1.6, 2);
  g.fill(); g.stroke();
  g.fillStyle = col;
  if (sh === 'x') { g.lineWidth = 1.4; g.beginPath(); g.moveTo(-r * .45, -r * .45); g.lineTo(r * .45, r * .45); g.moveTo(r * .45, -r * .45); g.lineTo(-r * .45, r * .45); g.stroke() }
  else if (kind === 'fake') { g.setLineDash([2, 2]); g.beginPath(); g.arc(0, r * .15, r * .3, 0, 7); g.stroke(); g.setLineDash([]) }
  else if (sh === 'zig') { g.lineWidth = 1.3; g.beginPath(); g.moveTo(-r * .5, r * .2); g.lineTo(-r * .15, -r * .3); g.lineTo(r * .15, r * .3); g.lineTo(r * .5, -r * .2); g.stroke() }
  else { g.beginPath(); g.arc(0, sh === 'tri' ? r * .15 : 0, r * .28, 0, 7); g.fill() }
  g.restore();
}

const airPx = (s, big) => clamp(s * (big ? 2.6 : 2), big ? 15 : 11, big ? 60 : 44);
