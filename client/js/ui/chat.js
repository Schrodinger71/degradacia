'use strict';

const Nick = (() => {
  const KEY = 'nr.nick';
  let v = '';
  try { v = localStorage.getItem(KEY) || '' } catch (e) { v = '' }
  const clean = s => String(s || '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
  function set(n) {
    v = clean(n);
    try { localStorage.setItem(KEY, v) } catch (e) { }
    if (Game.room) Net.send({ t: 'nick', nick: v });
    Chat.refresh();
    return v;
  }
  return { get: () => v, set, clean };
})();

const Chat = (() => {
  const messages = { all: [], side: [] };
  const unread = { all: 0, side: 0 };
  let room = null, channel = 'all', expanded = false, sending = false, me = null, editing = false;
  let players = [];
  let error = '';
  const el = id => document.getElementById(id);
  const SIDE = { def: 'ПВО', atk: 'Налёт', spec: 'Зритель' };

  function status() {
    const secure = location.protocol === 'https:';
    el('chatStatus').textContent = error || (!Game.link ? 'Нет связи. Переподключение…' : secure ? 'Соединение зашифровано · TLS' : 'Соединение без шифрования · нужен HTTPS');
    el('chatStatus').classList.toggle('error', !!error);
    el('chatSend').disabled = !Game.link || sending;
    el('chatSide').disabled = Game.role === 'spec';
  }

  function badges() {
    const count = unread.all + unread.side;
    el('chatBadge').hidden = !count;
    el('chatBadge').textContent = count > 99 ? '99+' : String(count);
    el('chatAll').textContent = 'Общий' + (unread.all ? ' · ' + unread.all : '');
    el('chatSide').textContent = 'Своя сторона' + (unread.side ? ' · ' + unread.side : '');
    el('chatPeople').textContent = 'Игроки · ' + (players.length || 1);
    const mb = document.getElementById('mbChatBadge');
    if (mb) { mb.hidden = !count; mb.textContent = count > 99 ? '99+' : String(count) }
  }

  function nickRow() {
    const box = el('chatNick');
    if (editing) return;
    box.replaceChildren();
    const lbl = document.createElement('span');
    lbl.className = 'mu';
    lbl.textContent = 'Вы:';
    const name = document.createElement('b');
    name.className = 'nick side-' + (Game.role || 'spec');
    name.textContent = Nick.get() || 'без ника';
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn sm'; btn.textContent = Nick.get() ? 'Сменить' : 'Указать ник';
    btn.addEventListener('click', editNick);
    box.append(lbl, name, btn);
    if (!Nick.get()) {
      const tip = document.createElement('span');
      tip.className = 'mu chat-nick-tip';
      tip.textContent = 'Без ника вас видят как «Игрок XXXX».';
      box.append(tip);
    }
  }

  function editNick() {
    editing = true;
    const box = el('chatNick');
    box.replaceChildren();
    const inp = document.createElement('input');
    inp.type = 'text'; inp.maxLength = 24; inp.value = Nick.get(); inp.placeholder = 'Ваш ник'; inp.className = 'chat-nick-in';
    inp.setAttribute('aria-label', 'Ваш ник');
    const ok = document.createElement('button');
    ok.type = 'button'; ok.className = 'btn sm pri'; ok.textContent = 'Сохранить';
    const done = save => { editing = false; if (save) Nick.set(inp.value); nickRow() };
    ok.addEventListener('click', () => done(true));
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(true) } else if (e.key === 'Escape') { e.preventDefault(); done(false) } });
    box.append(inp, ok);
    inp.focus(); inp.select();
  }

  function time(at) { return new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) }

  function row(m, prev) {
    const item = document.createElement('div');
    const mine = m.sender === me;
    const cont = prev && prev.sender === m.sender && m.at - prev.at < 180000;
    item.className = 'chat-message side-' + m.role + (mine ? ' mine' : '') + (cont ? ' cont' : '');
    if (!cont) {
      const head = document.createElement('div');
      head.className = 'chat-meta';
      const who = document.createElement('b');
      who.className = 'nick';
      who.textContent = m.nick || ('Игрок ' + String(m.sender || '').slice(0, 4).toUpperCase());
      who.title = 'ID ' + m.sender;
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = SIDE[m.role] || 'Игрок';
      const tm = document.createElement('small');
      tm.textContent = time(m.at);
      head.append(who, tag);
      if (mine) { const y = document.createElement('span'); y.className = 'you'; y.textContent = 'вы'; head.append(y) }
      head.append(tm);
      item.append(head);
    }
    const text = document.createElement('div');
    text.className = 'chat-text';
    text.textContent = m.text;
    if (cont) text.title = time(m.at);
    item.append(text);
    return item;
  }

  function renderPlayers() {
    const box = el('chatMessages');
    box.replaceChildren();
    const head = document.createElement('div');
    head.className = 'chat-empty';
    head.textContent = 'В партии сейчас: ' + players.length + '. Ник меняется кнопкой выше.';
    box.append(head);
    const order = { def: 0, atk: 1, spec: 2 };
    for (const p of players.slice().sort((a, b) => (order[a.role] - order[b.role]) || a.at - b.at)) {
      const it = document.createElement('div');
      it.className = 'chat-player side-' + p.role + (p.id === me ? ' mine' : '');
      const dot = document.createElement('span'); dot.className = 'dot';
      const nm = document.createElement('b'); nm.className = 'nick'; nm.textContent = p.nick;
      const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = SIDE[p.role] || p.role;
      const since = document.createElement('small'); since.className = 'mu'; since.textContent = p.at ? 'с ' + time(p.at) : '';
      it.append(dot, nm, tag);
      if (p.id === me) { const y = document.createElement('span'); y.className = 'you'; y.textContent = 'вы'; it.append(y) }
      it.append(since);
      box.append(it);
    }
  }

  function render() {
    nickRow();
    for (const [id, key] of [['chatAll', 'all'], ['chatSide', 'side'], ['chatPeople', 'people']]) el(id).setAttribute('aria-pressed', String(channel === key));
    el('chatForm').hidden = channel === 'people';
    if (channel === 'people') { renderPlayers(); badges(); status(); return }
    const box = el('chatMessages');
    box.replaceChildren();
    if (!messages[channel].length) {
      const empty = document.createElement('div');
      empty.className = 'chat-empty';
      empty.textContent = channel === 'all' ? 'Здесь общаются все участники партии, включая зрителей.' : 'Сообщения видят только игроки вашей стороны.';
      box.appendChild(empty);
    }
    let prev = null;
    for (const m of messages[channel]) { box.appendChild(row(m, prev)); prev = m }
    box.scrollTop = box.scrollHeight;
    badges();
    status();
  }

  function toggle(on) {
    expanded = on;
    el('chatPanel').hidden = !on;
    el('chatToggle').setAttribute('aria-expanded', String(on));
    document.body.classList.toggle('chat-open', on);
    if (on) {
      if (channel !== 'people') unread[channel] = 0;
      render();
    } else if (el('chatPanel').contains(document.activeElement)) {
      el('chatToggle').focus();
    }
  }

  function join(id) {
    if (id !== room) {
      messages.all = []; messages.side = [];
      unread.all = 0; unread.side = 0;
      el('chatInput').value = '';
      channel = 'all';
    }
    room = id;
    if (Game.role === 'spec' && channel === 'side') channel = 'all';
    error = '';
    el('chatToggle').hidden = false;
    render();
  }

  function history(m) {
    messages.all = m.all || [];
    messages.side = m.side || [];
    if (m.me) me = m.me;
    render();
  }

  function roster(list, id) {
    players = Array.isArray(list) ? list : [];
    if (id) me = id;
    if (expanded && channel === 'people') renderPlayers();
    badges();
  }

  function receive(m) {
    const key = m.channel;
    if (!messages[key] || messages[key].some(item => item.id === m.id))
      return;
    const box = el('chatMessages');
    const atBottom = box.scrollHeight - box.clientHeight - box.scrollTop < 30;
    const prev = messages[key][messages[key].length - 1] || null;
    messages[key].push(m);
    if (messages[key].length > 80)
      messages[key].shift();
    if (expanded && channel === key) {
      if (box.querySelector('.chat-empty'))
        box.replaceChildren();
      box.appendChild(row(m, prev));
      while (box.children.length > 80)
        box.firstChild.remove();
      if (atBottom || m.sender === me)
        box.scrollTop = box.scrollHeight;
    } else if (m.sender !== me) {
      unread[key]++;
    }
    badges();
  }

  function viewport() {
    const v = window.visualViewport;
    if (!v)
      return;
    document.documentElement.style.setProperty('--chat-viewport', v.height + 'px');
    document.documentElement.style.setProperty('--chat-lift', Math.max(0, window.innerHeight - v.height - v.offsetTop) + 'px');
    document.body.classList.toggle('chat-compact', v.height < 300);
  }

  function init() {
    el('chatToggle').addEventListener('click', () => toggle(!expanded));
    el('chatClose').addEventListener('click', () => toggle(false));
    for (const [id, key] of [['chatAll', 'all'], ['chatSide', 'side'], ['chatPeople', 'people']]) {
      el(id).addEventListener('click', () => {
        channel = key;
        if (key !== 'people') unread[key] = 0;
        error = '';
        render();
      });
    }
    el('chatPanel').addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        toggle(false);
      }
    });
    el('chatForm').addEventListener('submit', async e => {
      e.preventDefault();
      const input = el('chatInput'), text = input.value.trim();
      if (!text || sending || channel === 'people')
        return;
      const sentRoom = room;
      sending = true;
      error = '';
      status();
      const result = await Net.cmd('chat', { channel, text });
      sending = false;
      if (room === sentRoom) {
        if (result.ok && input.value.trim() === text)
          input.value = '';
        error = result.ok ? '' : result.error || 'Не удалось отправить';
      }
      status();
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', viewport);
      window.visualViewport.addEventListener('scroll', viewport);
    }
    viewport();
  }

  function refresh() { if (room) { nickRow(); if (expanded) render() } }

  return { init, join, history, receive, roster, refresh, toggle, players: () => players, open: () => expanded, link: status, people() { channel = 'people'; toggle(true) } };
})();
