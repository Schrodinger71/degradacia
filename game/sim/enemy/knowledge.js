'use strict';
/* ============================================================
   КАРТИНА ОБОРОНЫ у стороны налёта (неточная)
   Радиотехническая разведка, разведчики, замеченные пуски.
   ============================================================ */

/* ---------- картина нашего ПВО в голове противника ---------- */
function eKnow(u) {
  let k = E.know[u.id];
  if (!k) k = E.know[u.id] = {
    uid: u.id, type: u.k === 'decoy' ? 'shield' : u.k,
    x: u.x, y: u.y, conf: 0, t: G.t, ox: gauss(), oy: gauss(), shots: [], src: 'РТР'
  };
  return k;
}

function setKnowPos(k, u, err) { k.x = u.x + k.ox * err; k.y = u.y + k.oy * err; k.t = G.t }

function eSawLaunch(u) {
  const k = eKnow(u);
  k.quiet = 0;
  k.conf = Math.min(1, k.conf + .05);
  k.shots.push(G.t);
  if (k.shots.length > 30) k.shots.shift();
  setKnowPos(k, u, 3.5 * (1 - k.conf) + .2);
}

const RECON_EYE = { recon: 6.5, ewuav: 4, loiter: 2.6, mother: 3.6 };
const RECON_N = { recon: '«Сова»', ewuav: '«Вуаль»', loiter: 'Камера «Шершня»', mother: 'Камера «Улья»' };
const RECON_ERR = { recon: .3, ewuav: .5, loiter: .6, mother: .7 };

function urbanOf(u) {
  if (u._ux !== u.x || u._uy !== u.y) { u._ux = u.x; u._uy = u.y; u._urb = settleAt(u) }
  return u._urb && !u._urb.village ? u._urb : null;
}

function eObserve() {
  /* радиотехническая разведка ловит всё, что излучает */
  for (const u of G.units) {
    const T = UT[u.k];
    const emits = u.rOn || (u.k === 'ew' && u.st === 'ready');
    if (!emits) continue;
    const k = eKnow(u), urb = urbanOf(u);
    k.conf = Math.min(urb ? .7 : 1, k.conf + (T.pw || .6) * .0008 * (urb ? .55 : 1));
    if (k.src !== 'разведчик' && k.src !== 'FPV' && k.src !== 'анализ РТР') k.src = 'РТР';
    setKnowPos(k, u, (3.5 * (1 - k.conf) + .25) * (urb ? 2.2 : 1));
    quietCheck(u, k);
  }
  /* разведчики и постановщики помех смотрят вниз */
  for (const th of G.threats) {
    if (th.dead || th.lost) continue;
    const rr = RECON_EYE[th.cls];
    if (!rr || (th.cls === 'mother' && !th.dropped && chance(.5))) continue;
    const eye = rr * G.weather.eo;
    for (const u of G.units) {
      if (Math.abs(u.x - th.x) > eye || Math.abs(u.y - th.y) > eye || dist(u, th) > eye) continue;
      if (UT[u.k].air && u.st === 'air') continue;
      const urb = urbanOf(u);
      if (urb && !chance(.012 / (1 + urb.dens * 1.6))) continue;
      const k = eKnow(u);
      const fresh = th.cls === 'recon' ? .9 : .75;
      if (k.conf < fresh || G.t - k.t > 300) {
        /* разведчик сверху видит надувную технику: макет распознаёт в 4 случаях из 5 */
        const sharp = th.cls === 'recon' ? .8 : .55;
        k.type = u.k === 'decoy' ? (chance(sharp) ? 'decoy' : 'shield') : u.k;
        k.conf = Math.max(k.conf, urb ? .6 : th.cls === 'recon' ? .92 : .78);
        k.src = th.cls === 'recon' || th.cls === 'ewuav' ? 'разведчик' : 'камера БпЛА';
        setKnowPos(k, u, (RECON_ERR[th.cls] || .5) * (urb ? 3 : 1));
        if (['bastion', 'shield', 'krom', 'spaag', 'horizon', 'ew'].includes(k.type) && !k.rep) {
          k.rep = 1;
          const nc = nearSettle(u);
          mind(`${RECON_N[th.cls]} над кв. ${sq(u)}: вижу ${UT[k.type].n}${nc ? ' у ' + nc.gen : ''}${urb ? ' — среди домов, координаты приблизительные' : '. Координаты точные'}.`);
        }
      }
    }
  }
}

/* ---------- «излучает, но не стреляет» ----------
   Если «ЗРК» долго светит РЛС, пока рядом идут наши борта, и ни разу не
   пускает ракеты — это, скорее всего, макет. Копится время такой тишины
   (k.quiet, сбрасывает eSawLaunch); набралось QUIET_T — аналитики помечают
   позицию как макет. Настоящий ЗРК с запретом огня тоже может попасть под
   подозрение: это честный обман. */
const QUIET_T = 2400;

function quietCheck(u, k) {
  if (k.type === 'decoy' || !['shield', 'bastion', 'krom'].includes(k.type)) return;
  const R0 = (UT[k.type].w ? UT[k.type].w.r : 30) * .8;
  if (!G.threats.some(th => !th.dead && !th.lost && Math.abs(th.x - u.x) < R0 && Math.abs(th.y - u.y) < R0 && th.cls !== 'ballistic' && th.cls !== 'aeroball' && dist(th, u) < R0)) return;
  k.quiet = (k.quiet || 0) + 1;   /* eObserve — раз в игровую секунду */
  if (k.quiet < QUIET_T) return;
  k.type = 'decoy'; k.src = 'анализ РТР'; k.quiet = 0;
  const nc = nearCity(u);
  mind(`Анализ РТР: «ЗРК» в кв. ${sq(u)}${nc ? ' у ' + nc.gen : ''} давно излучает, наши борта шли рядом — и ни одного пуска. Скорее всего, макет.`);
}

function eLoss(th) {
  const key = Math.floor(th.x / 10) + ',' + Math.floor(th.y / 10);
  E.heat[key] = (E.heat[key] || 0) + 1;
  const g = E.groups.find(g => g.id === th.gid);
  if (g) g.lost++;
}
