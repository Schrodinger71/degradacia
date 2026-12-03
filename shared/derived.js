'use strict';
/* ============================================================
   ПРОИЗВОДНЫЕ ВЕЛИЧИНЫ (общие для сервера и клиента)
   Чистые функции от состояния: не меняют его, считают то, что нужно
   и правилам на сервере, и подписям на экране у клиента.
   Клиент получает уже отфильтрованное состояние (см. game/views.js),
   поэтому те же функции у него видят только то, что игроку положено.
   ============================================================ */

/* ---------- как цель называют в эфире ---------- */
const percCls = th => (th.cls === 'decoy' && !th.idDecoy) ? 'drone' : th.cls;

function thLabel(th) {
  if (th.idLv <= 0) return 'неопознанная цель';
  if (th.cls === 'decoy') return th.idDecoy ? 'имитатор' : '«мопед»';
  return CLS_SHORT[th.cls];
}

function thTitle(th) {
  if (th.idLv <= 0) return 'Неопознанный воздушный объект';
  const c = percCls(th);
  if (th.idLv >= 2 && TT[th.k]) return CLS_N[th.cls] + ' «' + TT[th.k].n + '»';
  if (c === 'drone') return 'Ударный БпЛА (тип не установлен)';
  return CLS_N[c] + ' (тип не установлен)';
}

/** высотный профиль → предел радиогоризонта, км */
const HORIZON = { low: 58, mid: 125, high: 1e9 };

/** какой объект, судя по курсу, под ударом */
function predictObj(th) {
  if (th.cls === 'ballistic' || th.cls === 'aeroball') {
    const p = th.path[th.path.length - 1];
    if (!p) return null;
    let b = null, bd = 4;
    for (const o of G.objs) { const d = dist(o, p); if (d < bd) { bd = d; b = o } }
    return b;
  }
  let best = null, bs = 1e9;
  for (const o of G.objs) {
    if (o.hp <= 0) continue;
    const dx = o.x - th.x, dy = o.y - th.y, al = dx * th.hx + dy * th.hy;
    if (al < -1 || al > 150) continue;
    const pr = Math.abs(dx * th.hy - dy * th.hx);
    if (pr < 5 + al * .07 && al + pr * 3 < bs) { bs = al + pr * 3; best = o }
  }
  return best;
}

/* ---------- цвета состояния (подписи и разборы) ---------- */
const hpCol = h => h > 65 ? '#6fd18d' : h > 30 ? '#f2b33d' : '#ff5b47';

/* ---------- объекты ---------- */
/** состояние энергосистемы края, % */
function energy() {
  let s = 0, n = 0;
  for (const o of G.objs) if (OT[o.type].en) { s += o.hp * o.v; n += 100 * o.v }
  return n ? s / n * 100 : 100;
}

/** суммарная целость всех объектов с учётом важности */
function integrity() {
  let s = 0, n = 0;
  for (const o of G.objs) { s += o.hp * o.v; n += 100 * o.v }
  return n ? s / n * 100 : 100;
}

const REGION_W = { en: .28, obj: .2, mor: .14, civ: .16, def: .22 };

function regionState() {
  const civK = G.civK || 0, civW = G.civW != null ? G.civW : Math.max(0, (G.civTotal || 0) - civK);
  const str = (G.units || []).reduce((a, u) => a + (UT[u.k].fake ? 0 : UT[u.k].cost * clamp(u.hp / UT[u.k].hp, 0, 1)), 0);
  const parts = {
    en: energy(),
    obj: integrity(),
    mor: G.morale == null ? 70 : G.morale,
    civ: clamp(100 - civK * .9 - civW * .12, 0, 100),
    def: G.str0 ? clamp(str / G.str0 * 100, 0, 100) : 100
  };
  let v = 0;
  for (const k in REGION_W) v += parts[k] * REGION_W[k];
  return { v, parts };
}

const REGION_N = { en: 'энергосистема', obj: 'объекты', mor: 'дух края', civ: 'население', def: 'силы ПВО' };

const regionCollapse = () => { const r = regionState(); return r.v < 28 && Object.values(r.parts).filter(x => x < 30).length >= 2 };

function objF(type) {
  let s = 0, n = 0;
  for (const o of G.objs) if (o.type === type) { s += o.hp * o.v; n += 100 * o.v }
  return n ? s / n : 1;
}

const OBJ_FX = {
  reloadMul: () => 1 + (1 - objF('port')) * .8,
  offersN: () => objF('port') >= .5 ? 3 : objF('port') >= .2 ? 2 : 1,
  marchMul: () => .55 + .45 * objF('oil'),
  refuelMul: () => 1 + (1 - objF('oil')) * 1.5,
  jets: () => objF('air') >= .7 ? 2 : objF('air') >= .35 ? 1 : 0,
  haulMul: () => 1 + (1 - objF('rail')) * 1.2,
  poolDay: () => Math.round(ICPT_POOL_DAY * (.4 + .6 * objF('rail'))),
  formMul: () => 1 + (1 - objF('rail')),
  plantBudget: () => Math.round(30 * objF('plant')),
  unitRepMul: () => 1.6 - .6 * objF('plant'),
  waterFire: () => .35 + .65 * objF('water'),
  waterMorale: () => (1 - objF('water')) * 8
};

function objEffect(type) {
  const f = Math.round(objF(type) * 100);
  switch (type) {
    case 'port': return `пополнение БК ×${OBJ_FX.reloadMul().toFixed(2)} к цене, поставок на выбор: ${OBJ_FX.offersN()}`;
    case 'oil': return `марши ${Math.round(OBJ_FX.marchMul() * 100)}% скорости, заправка вертолёта ×${OBJ_FX.refuelMul().toFixed(1)}`;
    case 'air': return `дежурных вылетов истребителей за ночь: ${OBJ_FX.jets()}`;
    case 'rail': return `подвоз БК ×${OBJ_FX.haulMul().toFixed(1)} по времени, перехватчиков в день: ${OBJ_FX.poolDay()}, новые расчёты ночью ×${OBJ_FX.formMul().toFixed(1)} дольше`;
    case 'plant': return `доход +${OBJ_FX.plantBudget()} млн в день, ремонт техники ×${OBJ_FX.unitRepMul().toFixed(2)} к цене`;
    case 'water': return `пожарные работают на ${Math.round(OBJ_FX.waterFire() * 100)}%${f < 100 ? `, дух края −${num(OBJ_FX.waterMorale())} в день` : ''}`;
    default: return `энергосистема края ${Math.round(energy())}%`;
  }
}

const FX_TYPES = ['port', 'oil', 'air', 'rail', 'plant', 'water'];

/* ---------- оборона ---------- */
/** тяжёлая техника ходит только по дорогам */
const HEAVY_UNITS = ['shield', 'bastion', 'horizon', 'spaag', 'decoy', 'krom', 'cp'];
/** как далеко от дороги тяжёлая техника может встать, км */
const ROAD_REACH = 3;
/** точка, где расчёт уже стоял: туда он вернётся тем же путём, даже если она в поле */
const SPOT_R = 1.5;

/**
 * может ли расчёт встать в точке p: лёгкие — везде на своей земле,
 * тяжёлые — у дороги или на позиции, где уже стояли (у расчёта u.spots)
 */
function reachable(u, p) {
  if (!HEAVY_UNITS.includes(u.k)) return true;
  if ((u.spots || []).some(s => dist(s, p) < SPOT_R)) return true;
  const st = settleAt(p);
  if (st && !st.village) return true;
  return roadDist(p).d <= ROAD_REACH;
}

/** сколько секунд расчёт ждёт ответа штаба на запрос */
const REQ_TTL = 210;

/** ремонт объекта за день: +35% состояния */
const repCost = o => Math.round(4 + o.v * .04);
const REPAIR_HP = 30;
/** ремонтных бригад на день: за день можно восстановить не больше стольких объектов */
const DAY_REP = 2;
/** сколько даст дневной ремонт: разрушенное (меньше 25%) восстанавливают вдвое медленнее */
const repGain = o => o.hp < 25 ? REPAIR_HP / 2 : REPAIR_HP;
/** стоимость ремонта техники днём (мгновенно) */
const unitRepCost = u => Math.max(1, Math.round(UT[u.k].cost * .15 * (1 - u.hp / UT[u.k].hp) * OBJ_FX.unitRepMul()));

const canBuy = k => G.budget >= UT[k].cost;

/* ---------- налёт ---------- */
const ATK_KINDS = ['fpv', 'ulei', 'plita', 'jalo', 'moth', 'shershen', 'strizh', 'sova', 'vual', 'grach', 'krechet', 'albatros', 'molot', 'garpia'];

/** залп по умолчанию для каждого средства */
const ATK_N = { fpv: 4, ulei: 2, plita: 4, jalo: 8, moth: 4, shershen: 2, strizh: 2, sova: 1, vual: 1, grach: 2, krechet: 2, albatros: 4, molot: 1, garpia: 1 };

/** «Сова» и «Вуаль» идут только по точкам маршрута */
function routeOnly(k) {
  const c = TT[k] && TT[k].cls;
  return c === 'recon' || c === 'ewuav';
}

const isBallistic = k => TT[k] && (TT[k].cls === 'ballistic' || TT[k].cls === 'aeroball');

function arsenalValue() {
  let s = 0;
  for (const k in E.stock) s += (E.stock[k] || 0) * TT[k].cost;
  return s;
}

function knowById(id) {
  if (!E || !E.know) return null;
  id = +id;
  if (E.know[id]) return E.know[id];
  for (const key in E.know) if (E.know[key].uid === id) return E.know[key];
  return null;
}

function aimOf(tgt) {
  if (!tgt) return null;
  if (tgt.obj && tgt.obj.hp > 0) return { x: tgt.obj.x, y: tgt.obj.y };
  if (tgt.aim) return { x: tgt.aim.x, y: tgt.aim.y };
  return null;
}

function zonesFor(k) { return ZONES.filter(z => z.k.includes(k)) }
