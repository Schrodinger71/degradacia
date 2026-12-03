'use strict';
/* ============================================================
   ВОЗДУШНЫЕ ЦЕЛИ: полёт, барражирование, наведение антирадарных БпЛА, попадания.
   ============================================================ */

/* профиль крылатой ракеты (HI_ALT_SP — shared/data/launch.js): высокий — быстрее и точнее,
   но на виду у всей сети РЛС; предельно малая высота — скрытно, но шанс задеть рельеф (на км пути) */
const LOW_CRASH = .00022;

/* ---------- полёт с разворотом ----------
   Радиус разворота по классу, км: борт не меняет курс мгновенно, а
   поворачивает с угловой скоростью v / R. К промежуточной точке маршрута
   не «прилипает»: за R до неё уже доворачивает на следующую — излом
   срезается дугой, как у настоящего аппарата. На подлёте к цели
   (последняя точка) поворот круче, а вплотную — пикирование прямо в неё,
   чтобы не кружить вокруг. Баллистика летит по прямой. */
const TURN_R = { drone: 1.2, decoy: 1.2, loiter: .8, jet: 2.5, recon: 1.5, ewuav: 1.8, arm: 1.5, cruise: 3, fpv: .15, mother: 1.2, kab: 4, bomber: 5 };

function flyTurning(th, step, r) {
  while (th.path.length > 1 && dist(th, th.path[0]) < Math.max(r * .9, step)) th.path.shift();
  const p = th.path[0];
  if (!p) return;
  const d = dist(th, p), last = th.path.length === 1;
  if (last && d <= step) { th.x = p.x; th.y = p.y; th.path.shift(); return }
  const cur = Math.atan2(th.hy, th.hx), want = Math.atan2(p.y - th.y, p.x - th.x);
  const da = ((want - cur + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  let w = step / r;
  if (last && d < r * 3) w *= 1 + 3 * (1 - d / (r * 3));
  if (last && d < r) w = Math.max(w, Math.abs(da));          /* терминальное пикирование */
  const a = cur + Math.max(-w, Math.min(w, da));
  th.hx = Math.cos(a); th.hy = Math.sin(a);
  th.x += th.hx * step; th.y += th.hy * step;
}

function spawnThreat(q) {
  const T = TT[q.k];
  if (T.carrier && !q.drop) { carrierSortie(q); return }
  let alt = T.prof;
  /* игрок налёта может поднять дроны на 2–3 км (флаг пакета) */
  if ((T.cls === 'drone' || T.cls === 'decoy') && q.high) alt = 'mid';
  else if ((T.cls === 'drone' || T.cls === 'decoy') && chance(E.adapt.highAlt)) alt = 'mid';
  /* крылатая ракета высоким профилем: игрок налёта выбирает сам, ИИ — иногда */
  const hiAlt = T.cls === 'cruise' && (q.high || (!MODE.humans.includes('atk') && chance(.2)));
  if (hiAlt) alt = 'high';
  const th = {
    id: G.idc++, k: q.k, cls: T.cls, x: q.x, y: q.y, sx: q.x, sy: q.y,
    path: q.path.map(p => ({ x: p.x, y: p.y })), tgt: q.tgt, gid: q.gid,
    hx: 1, hy: 0, seen: -1e9, first: null, eng: 0, dead: false, lost: false,
    alt, idDecoy: false, idLv: 0, obs: 0, t0: G.t, vis: false,
    armTgt: null, loiterT: 0, retgt: 0, degraded: false, hunt: null
  };
  if (q.mom != null) { th.mom = q.mom; th.flown = q.flown || 0 }
  if (hiAlt) th.hiAlt = 1;
  const p = th.path[0], d = Math.hypot(p.x - th.x, p.y - th.y) || 1;
  th.hx = (p.x - th.x) / d; th.hy = (p.y - th.y) / d;
  if (T.carrier && chance(KAB_DUD)) {
    th.lost = true; th.dud = 1;
    const k = R(.15, .6);
    th.path = [{ x: th.x + (p.x - th.x) * k + R(-2, 2), y: th.y + (p.y - th.y) * k + R(-2, 2) }];
  }
  G.threats.push(th);
  S.launched[q.k]++;
  const g = E.groups.find(g => g.id === q.gid);
  if (g) g.launched++;
  return th;
}

const KAB_DUD = .08;
const BOMB_GAP = [5, 9];

function carrierSortie(q) {
  const g = E.groups.find(x => x.id === q.gid);
  if (g && g.carrier === 'lost') { g.lost++; return }
  const bombs = [q, ...E.queue.filter(x => x.gid === q.gid)];
  E.queue = E.queue.filter(x => x.gid !== q.gid);
  const D = { x: clamp(q.x + R(-7, 5), 300, borderX(q.y) + 14), y: clamp(q.y + R(-9, 9), 8, WH - 20) };
  const a = R(-.6, .6), a2 = a + R(-.7, .7);
  const S0 = { x: D.x + Math.cos(a) * R(60, 80), y: D.y + Math.sin(a) * R(60, 80) };
  const exit = { x: D.x + Math.cos(a2) * R(70, 90), y: D.y + Math.sin(a2) * R(70, 90) };
  const b = {
    id: G.idc++, k: 'grifon', cls: 'bomber', x: S0.x, y: S0.y, sx: S0.x, sy: S0.y,
    path: [D, exit], tgt: null, gid: q.gid, hx: -1, hy: 0, seen: -1e9, first: null, eng: 0, dead: false, lost: false,
    alt: 'high', idDecoy: false, idLv: 2, obs: 0, t0: G.t, vis: false, armTgt: null, loiterT: 0, retgt: 0, degraded: false, hunt: null,
    drop: { x: D.x, y: D.y }, dz: { x: D.x + R(-4, 4), y: D.y + R(-4, 4), r: 9 }, bombs, nextDrop: 0
  };
  const d0 = dist(S0, D) || 1;
  b.hx = (D.x - S0.x) / d0; b.hy = (D.y - S0.y) / d0;
  G.threats.push(b);
  S.launched.grifon++;
  if (g) g.carrier = 'air';
  if (MODE.humans.includes('atk')) asSide('atk', () => hq(`«${TT.grifon.n}» взлетел с ${bombs.length}× «${TT[q.k].n}», сброс над кв. ${sq(D)} примерно через ${fmtDur(d0 / TT.grifon.sp)}.`, 'hq'));
}

function bomberStep(th, dt) {
  const T = TT[th.k];
  const D = th.drop;
  if (th.bombs.length && dist(th, D) < 4.5) {
    if (G.t >= th.nextDrop) {
      const q = th.bombs.shift();
      th.nextDrop = G.t + R(BOMB_GAP[0], BOMB_GAP[1]);
      const bomb = spawnThreat({ ...q, drop: 1, x: th.x + R(-.3, .3), y: th.y + R(-.3, .3) });
      fx({ k: 'drop', x: th.x, y: th.y, d: 900, a: Math.atan2(th.hy, th.hx) });
      if (bomb && bomb.dud && MODE.humans.includes('atk')) asSide('atk', () => sayDud(bomb));
    }
    th.orb = (th.orb == null ? Math.atan2(th.y - D.y, th.x - D.x) : th.orb) + dt * T.sp / 3.2;
    const nx = D.x + Math.cos(th.orb) * 3.2, ny = D.y + Math.sin(th.orb) * 3.2;
    const L = Math.hypot(nx - th.x, ny - th.y) || 1;
    const st = Math.min(L, T.sp * dt);
    th.hx = (nx - th.x) / L; th.hy = (ny - th.y) / L;
    th.x += th.hx * st; th.y += th.hy * st;
    if (!th.bombs.length) { th.path = [th.path[th.path.length - 1]]; th.home = 1 }
    return;
  }
  flyTurning(th, T.sp * dt, TURN_R.bomber);
  if (!th.path.length) th.dead = true;
}

function sayDud(bomb) {
  if (G.t - (G.dudT || -1e9) < 60) return;
  G.dudT = G.t;
  hq(`«${TT[bomb.k].n}»: отказ планирующего модуля, бомба уходит с недолётом.`, 'w');
}

function bomberDown(th, u) {
  const g = E.groups.find(x => x.id === th.gid);
  const left = th.bombs.length;
  th.bombs = [];
  if (g) { g.lost += left; if (left) g.carrier = 'lost' }
  S.jets = (S.jets || 0) + 1;
  if (MODE.humans.includes('def')) asSide('def', () => {
    say(u, left ? `Есть! Сбит бомбардировщик «${TT.grifon.n}», ${left} ${left > 4 ? 'бомб' : 'бомбы'} не сброшены!` : `Цель — бомбардировщик «${TT.grifon.n}», поражён! Падает за линией фронта.`, 'g');
    moraleAdd(3);
  });
  if (MODE.humans.includes('atk')) asSide('atk', () => hq(`✖ «${TT.grifon.n}» сбит над передним краем${left ? `, несброшенных бомб: ${left}` : ''}.`, 'crit'));
}

/** антирадарный БпЛА ищет работающий излучатель */
function armSeek(th) {
  let best = null, bs = -1e9;
  for (const u of G.units) {
    if ((!u.rOn && !(u.k === 'ew' && u.st === 'ready')) || u.hp <= 0) continue;
    const d = dist(u, th);
    if (d > 70) continue;
    const s = (UT[u.k].pw || .5) * 2 - d / 40;
    if (s > bs) { bs = s; best = u }
  }
  if (best) {
    th.armTgt = best.id;
    th.armSeen = G.t;
    /* точность наведения выше, когда цель мощнее и ближе */
    const err = clamp(2.2 - (UT[best.k].pw || .5), .2, 2.2);
    th.path = [{ x: best.x + gauss() * err, y: best.y + gauss() * err }];
  } else if (th.armTgt && G.t - (th.armSeen || 0) > 240) {
    /* цель замолчала — идём по последним данным с ошибкой */
    th.armTgt = null;
    const p = th.path[th.path.length - 1];
    th.path = [{ x: p.x + gauss() * 3.5, y: p.y + gauss() * 3.5 }];
  }
}

/** барражирующий боеприпас выбирает, во что воткнуться */
function loiterPick(th) {
  /* сначала — вскрытая техника ПВО рядом */
  let best = null, bs = -1e9;
  for (const id in E.know) {
    const k = E.know[id];
    if (k.conf < .35) continue;
    const d = Math.hypot(k.x - th.x, k.y - th.y);
    if (d > 26) continue;
    const s = (UT[k.type] ? UT[k.type].cost : 1) * k.conf / (1 + d / 12);
    if (s > bs) { bs = s; best = { x: k.x, y: k.y, uid: k.uid } }
  }
  if (best && chance(.7)) {
    th.tgt = { aim: best };
    th.path = [{ x: best.x, y: best.y }];
    th.retgt = 1;
    return;
  }
  /* иначе — ближайший неповреждённый объект */
  let o = null, bd = 1e9;
  for (const ob of G.objs) { if (ob.hp <= 20) continue; const d = dist(ob, th); if (d < bd) { bd = d; o = ob } }
  if (o) { th.tgt = { obj: o }; th.path = [{ x: o.x, y: o.y }] }
}

function threatsStep(dt) {
  for (const th of G.threats) {
    if (th.dead) continue;
    const T = TT[th.k];
    if (th.cls === 'bomber') { bomberStep(th, dt); continue }
    if (T.brood && motherStep(th, dt)) continue;

    if (T.arm && !th.lost && (G.t - (th.armT || 0)) > 20) { th.armT = G.t; armSeek(th) }
    if (T.hunt && fpvStep(th, dt)) continue;
    /* обледенение: лёгкие дроны в снег и низкую облачность падают */
    if (WIND_CLS[th.cls] && !th.lost && G.weather.ice && chance(G.weather.ice / 3600 * dt)) {
      th.lost = true; th.iced = true;
      th.path = [{ x: th.x + Math.cos(G.wind.a) * R(1, 4), y: th.y + Math.sin(G.wind.a) * R(1, 4) }];
      S.ice = (S.ice || 0) + 1;
    }

    /* барражирование: покрутиться и выбрать цель */
    if (T.loiter && !th.lost && !th.retgt && th.path.length === 1 && dist(th, th.path[0]) < 14) {
      th.loiterT += dt;
      th.orb = (th.orb || R(0, 6.28)) + dt * .004;
      const c = th.path[0];
      const nx = c.x + Math.cos(th.orb) * 7, ny = c.y + Math.sin(th.orb) * 7;
      th.hx = nx - th.x; th.hy = ny - th.y;
      const L = Math.hypot(th.hx, th.hy) || 1; th.hx /= L; th.hy /= L;
      th.x = nx; th.y = ny;
      if (th.loiterT > R(300, 900)) loiterPick(th);
      continue;
    }

    /* крылатая на предельно малой высоте: на долгом маршруте может задеть рельеф (в плохую видимость — чаще) */
    if (th.cls === 'cruise' && !th.hiAlt && !th.lost && chance(T.sp * dt * LOW_CRASH * (G.weather.eo < .8 ? 1.8 : 1))) {
      th.lost = true; th.crashed = true;
      th.path = [{ x: th.x + th.hx * R(.3, 1.5), y: th.y + th.hy * R(.3, 1.5) }];
      S.crash = (S.crash || 0) + 1;
      if (MODE.onCrash) MODE.onCrash(th);
    }

    const stepLen = T.sp * windMul(th) * (th.hiAlt ? HI_ALT_SP : 1) * dt;
    if (TURN_R[th.cls]) flyTurning(th, stepLen, TURN_R[th.cls]);
    else {
      let rem = stepLen;
      while (rem > 0 && th.path.length) {
        const p = th.path[0], dx = p.x - th.x, dy = p.y - th.y, d = Math.hypot(dx, dy);
        if (d <= rem) { th.x = p.x; th.y = p.y; rem -= d; th.path.shift() }
        else { th.hx = dx / d; th.hy = dy / d; th.x += th.hx * rem; th.y += th.hy * rem; rem = 0 }
      }
    }
    if (!th.path.length) impact(th);
  }
  G.threats = G.threats.filter(th => !th.dead);
}

function impact(th) {
  th.dead = true;
  const T = TT[th.k], g = E.groups.find(g => g.id === th.gid);

  /* разведчик, постановщик помех и опустевший носитель уходят домой — без взрыва */
  if (th.cls === 'recon' || th.cls === 'ewuav' || th.cls === 'mother' || th.cls === 'bomber') return;

  if (th.lost) {
    const c = settleAt(th);
    if (c && T.wh && chance(.6)) {
      const v = civHit(c, T.wh * .8);
      civLoss(v);
      hq(`Потерявший навигацию ${thLabel(th)} упал ${c.city ? 'в черте города ' + c.gen : 'на окраине ' + c.gen}.${civText(v, ' Без пострадавших.')}`, 'w');
      fx({ k: 'boom', x: th.x, y: th.y, d: 900, w: T.wh });
    } else if (T.wh) fx({ k: 'boom', x: th.x, y: th.y, d: 700, small: 1, w: T.wh });
    return;
  }
  if (!T.wh) return;

  const cep = ({ drone: .12, loiter: .09, jet: .1, cruise: .06, arm: .1, ballistic: .08, aeroball: .1, fpv: .02, kab: .08 }[th.cls] || .1)
    * (th.hiAlt ? .6 : 1)  /* высокий профиль: точнее выходит на цель */
    * (th.degraded ? 3.5 : 1);   /* РЭБ сбила спутниковую поправку: ракета идёт по инерциальной системе, промах больше */
  const p = { x: th.x + R(-1, 1) * cep * 3, y: th.y + R(-1, 1) * cep * 3 };
  const town = settleAt(p);
  fx({ k: 'boom', x: p.x, y: p.y, d: 1200, w: T.wh, city: !!town });
  S.hits[th.k]++;
  if (g) g.hit++;

  /* попадание по технике ПВО */
  for (const u of G.units.slice()) {
    const d = dist(u, p);
    if (d < .9) {
      let dmg = T.hunt
        ? UT[u.k].hp * R(.45, .95) * (1 - d / 1.2)          /* FPV бьёт точно в машину */
        : T.wh * 2.6 * R(.7, 1.3) * (1 - d / 1);
      /* дивизионы ЗРК рассредоточены: одним попаданием всё не уничтожить */
      if (UT[u.k].spread) dmg = Math.min(dmg, UT[u.k].hp * UT[u.k].spread);
      if (u.fix && crewHit(u, u.fix, '«' + u.crew.cs + '»')) u.fix = null;
      u.hp -= dmg; u.dmgT = G.t;
      if (u.hp <= 0) unitDestroyed(u, th);
      else if (ignite(u, th.cls, dmg, UT[u.k].hp)) say(u, pick(['Горим! Тушим своими силами.', 'Техника горит, тушим!', 'Пожар на позиции! Работаем огнетушителями.']), 'w');
      else say(u, phr('hitUs', { hp: Math.round(u.hp / UT[u.k].hp * 100) }, u), 'w');
    }
  }
  /* удар по позиции ПВО (в том числе по пустой) */
  const aimed = (th.tgt && th.tgt.aim) || th.cls === 'arm';
  if (town && (aimed || !G.objs.some(ob => dist(ob, p) < 1.3))) {
    const v = civHit(town, T.wh * (T.hunt ? .25 : 1));
    civLoss(v);
    if (v.k + v.w || town.city) hq(`${T.n}: прилёт ${town.village ? 'по ' + town.n : 'в жилой застройке (' + town.n + ')'}${aimed && G.units.some(u => dist(u, p) < 1.5) ? ' — били по позиции ПВО среди домов' : ''}.${civText(v, ' Без пострадавших.')}`, 'w');
  }
  if (aimed) {
    const hitU = G.units.some(u => dist(u, p) < .9);
    if (!hitU) {
      hq(`Удар «${T.n}» по позиции в кв. ${sq(p)}: там уже никого нет.`, 'g');
      const uid = th.tgt && th.tgt.aim ? th.tgt.aim.uid : th.armTgt;
      const k = E.know[uid];
      if (k && chance(.7)) { k.conf *= .3; E.learn.emptySEAD++ }
    } else S.armHits++;
    return;
  }
  /* попадание по объекту */
  let o = null, bd = 1.3;
  for (const ob of G.objs) { const d = dist(ob, p); if (d < bd) { bd = d; o = ob } }
  if (o && o.hp > 0) {
    /* под тревогой объект переведён в аварийный режим: агрегаты остановлены, люди в укрытиях — ущерб меньше */
    /* FPV бьёт слабо, но точно: трансформатор подстанции выводит из строя всерьёз */
    const fpvK = T.hunt ? (o.type === 'sub' ? 1.1 : .5) : 1;
    const dmg = T.wh * R(.7, 1.3) / OT[o.type].hard / OBJ_TOUGH * fpvK * (G.alarm ? .8 : 1);
    const before = o.hp;
    o.hp = Math.max(0, o.hp - dmg);
    o.hitT = G.t;
    S.objDmg += (before - o.hp) * o.v / 100;
    hq(`⚠ Попадание: ${T.n} (${CLS_N[T.cls]}) — «${esc(o.n)}». Состояние ${Math.round(o.hp)}%.`, 'w');
    fx({ k: 'fire', x: o.x, y: o.y, d: 12000 });
    if (o.hp <= 0) hq(`«${esc(o.n)}» выведен из строя полностью.`, 'crit');
    S.objHit[o.id] = (S.objHit[o.id] || 0) + dmg;
    if (ignite(o, th.cls, dmg)) hq(`«${esc(o.n)}»: после прилёта начался пожар.`, 'w');
    if (o.ff && crewHit(o, o.ff, o.n)) o.ff = null;
    if (o.rw && crewHit(o, o.rw, o.n)) o.rw = null;
    const c = settleAt(o) || (dist(o, o.city || o) < 12 && o.city ? settleAt(o.city) : null);
    if (c && chance(.45)) {
      const v = civHit(c, T.wh * .35);
      civLoss(v);
      if (v.k + v.w) hq(`${c.n}: пострадавшие в прилегающих кварталах.${civText(v)}`, 'w');
    }
    const staff = Math.round(dmg * R(.04, .12) * (G.alarm ? .5 : 1));
    if (staff) { const v = { k: Math.round(staff * R(.1, .3)), w: 0 }; v.w = staff - v.k; civLoss(v); hq(`«${esc(o.n)}»: пострадал персонал смены.${civText(v)}`, 'w') }
  }
}

function unitDestroyed(u, th, how) {
  u.hp = 0;
  /* память о погибших расчётах (макеты — не люди) */
  if (!UT[u.k].fake) (G.fallen = G.fallen || []).push({ cs: u.crew.cs, n: UT[u.k].n, night: G.night, kills: u.kills, how: how || (th ? TT[th.k].n : '') });
  if (u.fix) G.crews.rep++;
  S.lost.push(u.k);
  G.units.splice(G.units.indexOf(u), 1); UIDX_N = -1;
  if (UT[u.k].fake) hq(`«${esc(u.crew.cs)}»: макет ЗРК ${th ? `уничтожен. Противник потратил «${TT[th.k].n}» на муляж.` : 'сгорел.'}`, 'g');
  else hq(`✖ Потерян расчёт «${esc(u.crew.cs)}» (${UT[u.k].n})${how ? ': ' + how : ''}.`, 'crit');
  const k = E.know[u.id];
  if (k) {
    const nc = nearCity(k);
    mind(`Объективный контроль: ${UT[k.type] ? UT[k.type].n : 'цель'} ${nc ? 'у ' + nc.gen : ''} поражён. ${UT[u.k].fake ? '(Позже выяснится, что это был макет.)' : 'Сектор ослаб.'}`);
    delete E.know[u.id];
  }
  G.reqs = G.reqs.filter(r => r.u !== u);
  uiDirty();
}

/* ---------- FPV: ищет технику ----------
   Летит к точке, по пути и на месте осматривается камерой (дальность
   зависит от погоды), выбирает самую ценную машину в поле зрения и идёт
   в неё. Всё, что увидела камера, оператор передаёт в разведку (E.know).
   Батарея кончается через range км от точки пуска (у сброшенных «Ульем» —
   свой остаток). FPV из «Улья» держат связь через носитель: сбили носитель —
   рой без управления. Возвращает true, если шаг уже сделан. */
const FPV_EYE = 5;
const MOTHER_ORBIT = 13, MOTHER_RELAY = 18, MOTHER_EYE = 5, MOTHER_TIME = 2700;

function fpvStep(th, dt) {
  const T = TT[th.k];
  if (th.lost) return false;
  /* связь через носитель */
  const mom0 = th.mom != null ? thrById(th.mom) : null;
  if (th.mom != null && !(mom0 && !mom0.dead && !mom0.lost)) {
    th.lost = true;
    th.path = [{ x: th.x + R(-.8, .8), y: th.y + R(-.8, .8) }];
    return false;
  }
  /* батарея и погода */
  const mom = mom0;
  const relay = mom && dist(mom, th) < MOTHER_RELAY ? (th.hunt ? .55 : .3) : 1;
  const flown = (th.flown = (th.flown || 0) + T.sp * windMul(th) * dt * relay);
  if (flown > T.range || !G.weather.fpv) {
    th.lost = true;
    th.path = [{ x: th.x + R(-.5, .5), y: th.y + R(-.5, .5) }];
    return false;
  }
  if (G.t - (th.lookT || -1e9) > 6) {
    th.lookT = G.t;
    const eye = FPV_EYE * G.weather.fpv * (G.weather.eo || 1);
    let best = null, bs = 0, bd = 0;
    for (const u of G.units) {
      if (u.hp <= 0 || UT[u.k].air || (u.st === 'air')) continue;
      const d = dist(u, th);
      if (d > eye) continue;
      if (urbanOf(u) && d > eye * .4) continue;
      fpvSpot(th, u);
      /* дорогая техника важнее ближней: «Щит» в 4 км лучше поста в 1 км */
      const sc = Math.sqrt(UT[u.k].cost + 1) / (1 + d / 2) * (u.id === th.hunt ? 1.3 : 1);
      if (sc > bs) { bs = sc; best = u; bd = d }
    }
    if (best) {
      if (th.hunt !== best.id) {
        th.hunt = best.id;
        if (!UT[best.k].fake) sayT(best, 'fpv', 60, phr('fpvOver', { d: num(bd, 1) }, best), 'w');
      }
      th.tgt = { aim: { x: best.x, y: best.y, uid: best.id } };
      th.path = [{ x: best.x, y: best.y }];
    }
  }
  if (!th.hunt && mom && mom.spot && G.t - mom.spot.t < 60) {
    const v = unitById(mom.spot.uid);
    if (v && v.hp > 0 && dist(v, th) < 14) {
      th.hunt = v.id;
      th.tgt = { aim: { x: v.x, y: v.y, uid: v.id } };
      th.path = [{ x: v.x, y: v.y }];
    }
  }
  /* дошёл до точки без цели — кружит и ищет (по объекту — бьёт в объект) */
  if (!th.hunt && !(th.tgt && th.tgt.obj) && th.path.length === 1 && dist(th, th.path[0]) < 1) {
    const a = R(0, 6.28), c = mom && dist(mom, th) > MOTHER_RELAY * .7 ? { x: (th.x + mom.x) / 2, y: (th.y + mom.y) / 2 } : th;
    th.path = [{ x: c.x + Math.cos(a) * 3, y: c.y + Math.sin(a) * 3 }];
  }
  return false;
}

/** камера FPV: оператор видит технику вблизи и передаёт координаты */
function fpvSpot(th, u) {
  const k = eKnow(u);
  const urb = urbanOf(u);
  if (k.conf >= .85 && G.t - k.t < 120) return;
  /* макет вблизи на видео выдаёт себя — но не всегда */
  if (u.k === 'decoy') k.type = chance(.85) ? 'decoy' : 'shield';
  else k.type = u.k;
  k.conf = Math.max(k.conf, urb ? .6 : .85); k.src = 'FPV';
  setKnowPos(k, u, urb ? .9 : .25);
  if (['bastion', 'shield', 'krom', 'spaag', 'horizon', 'ew'].includes(k.type) && !k.fpvRep) {
    k.fpvRep = 1;
    const nc = nearCity(u);
    mind(`Камера FPV, кв. ${sq(u)}: ${UT[k.type].n}${nc ? ' у ' + nc.gen : ''}. Координаты уточнены.`);
  }
}

/* ---------- «Улей»: носитель FPV ----------
   Летит к цели как обычный дрон. За T.drop км до неё сбрасывает T.brood
   FPV и кружит рядом ретранслятором, пока рой жив (не дольше получаса),
   потом уходит домой. Возвращает true, если шаг уже сделан. */
function motherStep(th, dt) {
  const T = TT[th.k];
  if (th.lost) return false;
  if (!th.dropped) {
    const aim = th.tgt ? aimOf(th.tgt) : null;
    if (!aim || dist(th, aim) > T.drop || !G.weather.fpv) return false;
    th.dropped = G.t;
    th.orbC = { x: th.x, y: th.y };
    const F = TT.fpv;
    for (let i = 0; i < T.brood; i++) {
      const a = R(0, 6.28);
      const p = { x: aim.x + Math.cos(a) * R(0, 2), y: aim.y + Math.sin(a) * R(0, 2) };
      const c = {
        id: G.idc++, k: 'fpv', cls: 'fpv', x: th.x + R(-.3, .3), y: th.y + R(-.3, .3), sx: th.x, sy: th.y,
        path: [p], tgt: th.tgt, gid: th.gid, hx: th.hx, hy: th.hy, seen: -1e9, first: null, eng: 0, dead: false, lost: false,
        alt: 'low', idDecoy: false, idLv: 0, obs: 0, t0: G.t, vis: false,
        armTgt: null, loiterT: 0, retgt: 0, degraded: false, hunt: null,
        mom: th.id, flown: F.range - T.broodRange
      };
      G.threats.push(c);
      S.launched.fpv++;
    }
    if (MODE.onBrood) MODE.onBrood(th);
    return false;
  }
  /* ретранслятор: кружит у точки сброса, пока рой в воздухе */
  const alive = G.threats.some(c => c.mom === th.id && !c.dead && !c.lost);
  if (alive && G.t - th.dropped < MOTHER_TIME) {
    const aim = th.tgt ? aimOf(th.tgt) || th.orbC : th.orbC;
    const Rm = MOTHER_ORBIT;
    if (th.orb == null) th.orb = Math.atan2(th.y - aim.y, th.x - aim.x);
    th.orb += dt * T.sp * windMul(th) / Rm;
    const nx = aim.x + Math.cos(th.orb) * Rm, ny = aim.y + Math.sin(th.orb) * Rm;
    const L = Math.hypot(nx - th.x, ny - th.y) || 1, st = Math.min(L, T.sp * windMul(th) * dt * 1.2);
    th.hx = (nx - th.x) / L; th.hy = (ny - th.y) / L;
    th.x += th.hx * st; th.y += th.hy * st;
    if (G.t - (th.lookT || -1e9) > 6) {
      th.lookT = G.t;
      const eye = MOTHER_EYE * G.weather.eo;
      let best = null, bs = 0;
      for (const u of G.units) {
        if (u.hp <= 0 || (UT[u.k].air && u.st === 'air')) continue;
        const d = dist(u, th);
        if (d > eye || (urbanOf(u) && d > eye * .4)) continue;
        const sc = Math.sqrt(UT[u.k].cost + 1) / (1 + d / 3);
        if (sc > bs) { bs = sc; best = u }
      }
      if (best) th.spot = { uid: best.id, t: G.t };
    }
    return true;
  }
  if (!th.home) { th.home = 1; th.path = [{ x: th.sx, y: th.sy }] }
  return false;
}
