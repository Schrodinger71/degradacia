'use strict';
/* ============================================================
   ОБОРОНА: ввод (клиент)
   Выбор на карте, приказы по клику, подсказки, покупки и приказы из правой панели.
   Приказы и покупки уходят серверу командами (game/commands.js).
   ============================================================ */

const DefenseInput = (() => {
  function pickAt(sp) {
    const p = s2w(sp);
    /* расчёты — самый мелкий, но самый важный объект выбора */
    let best = null, bd = 1e9;
    for (const u of G.units) {
      const q = w2s(u), d = Math.hypot(q.x - sp.x, q.y - sp.y);
      const W = unitPx(G.view.s) || 16;
      if (Math.abs(q.x - sp.x) < W / 2 && Math.abs(q.y - sp.y) < Math.max(W * .31, 8) && d < bd) { bd = d; best = { type: 'u', id: u.id } }
    }
    if (best) return best;
    for (const th of G.threats) {
      if (th.dead || G.t - th.seen > 200) continue;
      const q = w2s(th), d = Math.hypot(q.x - sp.x, q.y - sp.y);
      if (d < 20 && d < bd) { bd = d; best = { type: 't', id: th.id } }
    }
    if (best) return best;
    for (const o of G.objs) {
      const q = w2s(o), d = Math.hypot(q.x - sp.x, q.y - sp.y);
      const r = (objPx(G.view.s) || 18) * .6;
      if (d < r && d < bd) { bd = d; best = { type: 'o', id: o.id } }
    }
    return best;
  }

  function mapClick(sp) {
    if (G.phase === 'debrief' || G.phase === 'final') return;
    const p = s2w(sp);
    const m = G.mode;
    if (m) {
      if (m.t === 'place') {
        cmd('place', { k: m.k, x: p.x, y: p.y, gift: m.gift ? 1 : 0 }).then(res => {
          if (!res.ok) return;
          G.sel = { type: 'u', id: res.uid };
          const more = m.gift ? G.gifts.includes(m.k) : (G.phase === 'prep' && canBuy(m.k));
          if (!more && G.mode === m) { G.mode = null; hint('') }
          lastRC = ''; uiDirty();
        });
        return;
      }
      if (m.t === 'patrol') {
        /* сектор можно привязать к объекту или своему расчёту — клик по нему;
           клики по карте собирают маршрут из зон (до PATROL_MAX) */
        const hit = pickAt(sp);
        if (!(m.pts && m.pts.length) && hit && (hit.type === 'o' || (hit.type === 'u' && hit.id !== m.id))) {
          const o = { t: 'patrol', p };
          if (hit.type === 'o') o.obj = hit.id; else o.uid = hit.id;
          G.mode = null; hint('');
          cmd('order', { id: m.id, o });
          uiDirty(); return;
        }
        m.pts = (m.pts || []).concat([{ x: p.x, y: p.y }]);
        if (m.pts.length >= PATROL_MAX) { sendPatrol(); return }
        hint(`Зона ${m.pts.length} из ${PATROL_MAX}. Кликайте следующую или ПКМ / Enter — готово${m.pts.length === 1 ? ' (одна зона — обычный сектор)' : ''}.`);
        uiDirty(); return;
      }
      if (m.t === 'jetcap') {
        G.mode = null; hint('');
        cmd('jetcap', { x: p.x, y: p.y }).then(() => { lastRC = ''; uiDirty() });
        uiDirty(); return;
      }
      if (m.t === 'move') {
        G.mode = null; hint('');
        cmd('order', { id: m.id, o: { t: 'move', p } });
        uiDirty(); return;
      }
      if (m.t === 'cover') {
        const hit = pickAt(sp);
        if (hit && hit.type === 'o') { G.mode = null; hint(''); cmd('order', { id: m.id, o: { t: 'cover', obj: hit.id } }) }
        else toast('Укажите защищаемый объект', 'i');
        uiDirty(); return;
      }
    }
    const hit = pickAt(sp);
    G.sel = hit || null;
    if (hit) { G.tabR = 'ord'; tabsDirty = true }
    uiDirty();
  }

  /** отдать вертолёту собранный маршрут патруля */
  function sendPatrol() {
    const m = G.mode;
    if (!m || m.t !== 'patrol' || !m.pts || !m.pts.length) return false;
    G.mode = null; hint('');
    cmd('order', { id: m.id, o: m.pts.length > 1 ? { t: 'patrol', pts: m.pts } : { t: 'patrol', p: m.pts[0] } }).then(() => { lastRC = ''; uiDirty() });
    uiDirty();
    return true;
  }

  function onContextMenu() { return sendPatrol() }

  /** выбрать средство для покупки: дальше клик по карте (бюджет проверит сервер) */
  function startBuy(k, gift) {
    if (G.phase !== 'prep' && G.phase !== 'night') return;
    if (!gift && !canBuy(k)) { toast('Не хватает бюджета', 'i'); return }
    G.mode = { t: 'place', k, gift: !!gift };
    hint(`Выберите точку на карте для «${UT[k].n}». ПКМ или Esc — отмена.`);
    uiDirty();
  }

  function onAction(a, el) {
    const v = el.dataset.v, id = el.dataset.id;
    const selU = () => G.sel && G.sel.type === 'u' ? unitById(G.sel.id) : null;
    const sent = () => { lastRC = ''; uiDirty() };
    switch (a) {
      case 'ans': cmd('ans', { id: +id, i: +el.dataset.i }).then(sent); break;
      case 'buy': startBuy(el.dataset.k, el.dataset.gift); break;
      case 'repair': cmd('repair', { id }).then(sent); break;
      case 'offer': cmd('offer', { i: +el.dataset.i }).then(sent); break;
      case 'extinguish': cmd('extinguish', { id }).then(sent); break;
      case 'fixu': cmd('fixu', { id: +id }).then(sent); break;
      case 'sell': { const u = selU(); if (u) cmd('sell', { id: u.id }).then(r => { if (r.ok) G.sel = null; sent() }); break }
      case 'mMove': { const u = selU(); if (u) { G.mode = { t: 'move', id: u.id }; hint('Укажите точку выдвижения. ПКМ — отмена.') } uiDirty(); break }
      case 'mPatrol': { const u = selU(); if (u) { G.mode = { t: 'patrol', id: u.id }; hint(`Патруль: клик по объекту или своему расчёту — прикрывать его. Клики по карте — зоны маршрута (до ${PATROL_MAX}), ПКМ / Enter — готово. Вертолёт сам ищет цели и ходит на заправку.`) } uiDirty(); break }
      case 'mCover': { const u = selU(); if (u) { G.mode = { t: 'cover', id: u.id }; hint('Укажите защищаемый объект на карте.') } uiDirty(); break }
      case 'ord': { const u = selU(); if (u) cmd('order', { id: u.id, o: { t: el.dataset.o } }).then(sent); break }
      case 'roe': { const u = selU(); if (u) cmd('order', { id: u.id, o: { t: 'roe', v } }).then(sent); break }
      case 'radar': { const u = selU(); if (u) cmd('order', { id: u.id, o: { t: 'radar', v } }).then(sent); break }
      case 'assign': cmd('order', { id: +id, o: { t: 'assign', th: +el.dataset.th } }).then(sent); break;
      case 'alarm': cmd('alarm'); break;
      case 'buyIcpt': cmd('buyIcpt').then(sent); break;
      case 'scramble': cmd('scramble', { th: +el.dataset.th }).then(sent); break;
      case 'mJetcap': G.mode = { t: 'jetcap' }; hint('Укажите район дежурства истребителей на карте. ПКМ — отмена.'); uiDirty(); break;
      case 'spoil': G.spoil = !G.spoil; if (!G.spoil && G.tabL === 'mind') G.tabL = 'radio'; tabsDirty = true; uiDirty(); break;
    }
  }

  function tooltip(hit) {
    let t = '';
      if (hit.type === 'u') { const u = unitById(hit.id); if (u) t = `<b>«${esc(u.crew.cs)}»</b> · ${esc(UT[u.k].n)}<br>${unitStatus(u)}${UT[u.k].w ? ' · БК ' + u.am + '/' + UT[u.k].w.am : ''}` }
      else if (hit.type === 't') { const th = thrById(hit.id); if (th) t = `<b>${esc(thTitle(th))}</b><br>${DIRS[dirIdx(th.hx, th.hy)]}, ${Math.round(th.sp * 3600)} км/ч` }
      else if (hit.type === 'o') { const o = objById(hit.id); if (o) t = `<b>${esc(o.n)}</b><br>${OT[o.type].n} · ${Math.round(o.hp)}%` }
    return t;
  }

  function modeTip(sp) {
    const m = G.mode;
    if (!m || (m.t !== 'place' && m.t !== 'move')) return '';
    const k = m.t === 'place' ? m.k : (unitById(m.id) || {}).k;
    if (!k) return '';
    const p = s2w(sp), sd = side(p.x, p.y);
    if (sd !== 1) return `<span class="bad">${sd === 0 ? 'Вода' : 'Территория противника'}</span>`;
    const st = settleAt(p);
    let t = st ? `<b>${esc(st.n)}</b>${st.village ? '' : ' · застройка: разведке трудно найти, но удар заденет жильё'}<br>` : '';
    if (HEAVY_UNITS.includes(k)) {
      const rd = roadDist(p);
      t += rd.d <= ROAD_REACH || (st && !st.village) ? '<span class="good">Подъезд есть</span>' : `<span class="bad">До дороги ${num(rd.d)} км — техника встанет у трассы</span>`;
    } else t += '<span class="mu">Лёгкий расчёт: встанет где угодно</span>';
    if (m.t === 'move' && G.phase === 'night') { const u = unitById(m.id); if (u && !UT[u.k].air) t += `<br><span class="mu">По прямой ${num(dist(u, p), 0)} км, марш по дорогам</span>` }
    return t;
  }

  return {
    modeTip,
    pickAt,
    mapClick,
    tooltip,
    onContextMenu,
    sendPatrol,
    onAction
  };
})();
