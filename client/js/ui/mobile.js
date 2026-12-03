'use strict';

const MAP_INSET = { b: 0 };

const Mobile = (() => {
  const mq = window.matchMedia ? window.matchMedia('(max-width: 760px), (max-height: 520px) and (max-width: 1100px) and (pointer: coarse)') : null;
  let on = false, sheet = null, lastSel = null, popOpen = false, lastMode = null, prevSheet = null;
  const el = id => document.getElementById(id);

  function measure() {
    const top = el('top');
    if (top && top.getBoundingClientRect) {
      const h = Math.round(top.getBoundingClientRect().height) || 44;
      document.documentElement.style.setProperty('--thx', h + 'px');
    }
    const nav = el('mnav');
    MAP_INSET.b = on && nav && !nav.hidden && nav.getBoundingClientRect ? Math.round(nav.getBoundingClientRect().height) + 44 : 0;
  }

  function apply() {
    const m = !!(mq && mq.matches);
    if (m !== on) {
      on = m;
      document.body.classList.toggle('mobile', on);
      el('mnav').hidden = !on || !Game.room;
      if (!on) setSheet(null);
      if (typeof resizeCanvas === 'function' && cv) resizeCanvas();
      tabsDirty = true; lastRC = ''; uiDirty();
    }
    measure();
  }

  function setSheet(v) {
    if (v === 'chat') {
      sheet = null;
      document.body.dataset.sheet = '';
      el('mMore').hidden = true;
      Chat.toggle(!Chat.open());
      return;
    }
    if (Chat.open() && on) Chat.toggle(false);
    sheet = v === 'map' || !v ? null : v;
    document.body.dataset.sheet = sheet || '';
    if (!sheet) document.body.classList.remove('sheet-full');
    el('mMore').hidden = sheet !== 'more';
    if (sheet === 'more') renderMore(el('mMoreBody'), true);
    for (const b of document.querySelectorAll('#mnav button')) b.classList.toggle('on', b.dataset.v === (sheet || (Chat.open() ? 'chat' : 'map')));
  }

  function moreHTML(mobile) {
    if (!G || !MODE) return '';
    const h = MODE.hud, duel = Game.humans.length > 1;
    const item = (a, label, active, extra) => `<button class="btn ${active ? 'on' : ''}" data-a="${a}" ${extra || ''}>${label}</button>`;
    let s = '';
    if (mobile) {
      const civ = S ? S.civ : 0;
      s += `<div class="gh">Обстановка</div>
        <div class="row"><span>${esc(h.labels.en)}</span><b style="color:${hpCol(energy())}">${Math.round(energy())}%</b></div>
        ${Game.role !== 'atk' ? `<div class="row"><span>${esc(h.labels.civ)}</span><b>${civ}${G.civTotal ? ' / ' + G.civTotal : ''}${G.morale != null ? ' · дух ' + Math.round(G.morale) + '%' : ''}</b></div>` : ''}
        <div class="row" data-a="wx" style="cursor:pointer"><span>Погода ⓘ</span><b>${esc(G.weather.n)}</b></div>`;
    }
    s += '<div class="gh">Карта</div><div class="acts">';
    s += item('zones', h.zonesText, G.showZones, `title="${esc(h.zonesTitle)}"`);
    if (h.aimBtn) s += item('aim', 'Прогноз удара', G.showAim !== false);
    if (h.spoilBtn && !duel && G.spoilable) s += item('spoil', 'Замысел противника', G.spoil);
    s += item('routes', 'Маршруты', G.showRoutes);
    s += '</div><div class="gh">Партия</div><div class="acts">';
    if (Game.role !== 'spec') s += item('pace', 'Авто-темп', !!G.auto, 'title="Замедлять время при появлении целей и запросах"');
    s += item('saveGame', '💾 Сохранить');
    s += item('sound', '🔊 Звук и экран');
    s += item('players', 'Игроки · ' + ((Game.players || []).length || 1));
    s += item('help', 'Справка');
    s += item('menu', 'Меню');
    s += '</div>';
    if (mobile && Game.room) {
      s += `<div class="gh">Пригласить · партия ${esc(Game.room)}</div><div class="acts">`;
      if (duel && Game.role !== 'spec') s += item('copyLink', 'Соперника', false, 'data-v="other"');
      if (Game.role !== 'spec') s += item('copyLink', 'Напарника', false, 'data-v="mate"');
      s += item('copyLink', 'Зрителей', false, 'data-v="spec"') + '</div>';
      s += `<div class="hint mu">Версия ${GAME_VERSION}${Game.link ? '' : ' · <span class="bad">нет связи</span>'}</div>`;
    }
    return s;
  }

  function renderMore(box, mobile) {
    const h = moreHTML(mobile);
    if (box.__h !== h) { box.innerHTML = h; box.__h = h }
  }

  function togglePop(v) {
    popOpen = v == null ? !popOpen : v;
    const pop = el('morePop');
    pop.hidden = !popOpen;
    el('btnMore').setAttribute('aria-expanded', String(popOpen));
    if (popOpen) {
      renderMore(pop, false);
      const r = el('btnMore').getBoundingClientRect();
      pop.style.top = (r.bottom + 6) + 'px';
      pop.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
    }
  }

  function badges() {
    if (!on || !G) return;
    const L = (G.unread && (G.unread.radio || 0) + (G.unread.intel || 0)) || 0;
    const R = G.reqs ? G.reqs.length : 0;
    const bl = el('mbLeft'), br = el('mbRight');
    bl.hidden = !L; bl.textContent = L > 99 ? '99+' : L;
    br.hidden = !R; br.textContent = R;
    el('mnRight').textContent = Game.role === 'atk' ? 'Удары' : Game.role === 'spec' ? 'Сводка' : 'Штаб';
    if (sheet === 'more') renderMore(el('mMoreBody'), true);
  }

  const MODE_N = { place: 'Выбор позиции', move: 'Перемещение', patrol: 'Район патрулирования', jetcap: 'Район дежурства истребителей', route: 'Маршрут', retarget: 'Новая цель пакета' };

  function modeBar() {
    const bar = el('modebar');
    const m = G && G.mode;
    let h = '';
    if (m) {
      const extra = MODE.input.modeButtons ? MODE.input.modeButtons() : [];
      h = `<span class="mb-t">${MODE_N[m.t] || 'Режим'}</span>`
        + extra.map(b => `<button class="btn ${b.pri ? 'pri' : ''}" data-a="${b.a}" ${b.off ? 'disabled' : ''}>${b.l}</button>`).join('')
        + '<button class="btn warn" data-a="mbCancel">Отмена</button>';
    }
    if (bar.__h !== h) { bar.innerHTML = h; bar.__h = h; bar.hidden = !h; document.body.classList.toggle('in-mode', !!h) }
  }

  function update() {
    modeBar();
    if (popOpen) renderMore(el('morePop'), false);
    if (!on || !G) return;
    el('mnav').hidden = !Game.room;
    const key = G.sel ? G.sel.type + ':' + G.sel.id : null;
    if (key && key !== lastSel && sheet !== 'right') setSheet('right');
    lastSel = key;
    const mk = G.mode ? G.mode.t : null;
    if (mk && !lastMode) { prevSheet = sheet; if (sheet) setSheet(null) }
    else if (!mk && lastMode && prevSheet && !sheet) { setSheet(prevSheet); prevSheet = null }
    lastMode = mk;
    badges();
  }

  function init() {
    if (mq) {
      if (mq.addEventListener) mq.addEventListener('change', apply); else if (mq.addListener) mq.addListener(apply);
    }
    window.addEventListener('resize', () => { apply(); measure() });
    if (window.ResizeObserver) new ResizeObserver(measure).observe(el('top'));
    document.addEventListener('click', e => {
      const t = e.target.closest('[data-a]');
      if (popOpen && !e.target.closest('#morePop') && !(t && t.dataset.a === 'more')) togglePop(false);
      if (!t) return;
      const a = t.dataset.a;
      if (a === 'players' && on) { sheet = null; document.body.dataset.sheet = ''; el('mMore').hidden = true }
      if (a === 'more') { if (on) setSheet(sheet === 'more' ? null : 'more'); else togglePop() }
      else if (a === 'msheet') {
        const v = t.dataset.v;
        if (v === 'toggle') document.body.classList.toggle('sheet-full');
        else setSheet(sheet === v ? null : v);
      }
      else if (a === 'routes' && G) { G.showRoutes = !G.showRoutes; uiDirty() }
      else if (a === 'mbCancel' && G) { G.mode = null; hint(''); lastRC = ''; uiDirty() }
      else if (a === 'mbUndo' && G && MODE.input.undo) MODE.input.undo()
      else if (a === 'mbDone' && G && MODE.input.done) MODE.input.done()
      else if (a === 'pace' && G) cmd('autoPace', { v: !G.auto });
      if (on && sheet === 'more' && ['menu', 'help', 'sound', 'wx', 'saveGame', 'players'].includes(a)) {
        sheet = null; document.body.dataset.sheet = ''; el('mMore').hidden = true;
      }
    });
    apply();
  }

  return { init, apply, update, setSheet, isOn: () => on, sheet: () => sheet };
})();
