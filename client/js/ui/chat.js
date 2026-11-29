'use strict';

const Chat = (() => {
  const messages = { all: [], side: [] };
  const unread = { all: 0, side: 0 };
  let room = null, channel = 'all', expanded = false, sending = false;
  let error = '';
  const el = id => document.getElementById(id);
  const names = { def: 'ПВО', atk: 'Налёт', spec: 'Зритель' };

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
    el('chatAll').textContent = 'Общий' + (unread.all ? ' (' + unread.all + ')' : '');
    el('chatSide').textContent = 'Своя сторона' + (unread.side ? ' (' + unread.side + ')' : '');
  }

  function row(m) {
    const item = document.createElement('div');
    item.className = 'chat-message';
    const meta = document.createElement('small');
    meta.textContent = new Date(m.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) + ' · ' + (names[m.role] || 'Игрок') + ' #' + m.sender;
    const text = document.createElement('div');
    text.textContent = m.text;
    item.append(meta, text);
    return item;
  }

  function render() {
    const box = el('chatMessages');
    box.replaceChildren();
    if (!messages[channel].length) {
      const empty = document.createElement('div');
      empty.className = 'chat-empty';
      empty.textContent = channel === 'all' ? 'Здесь общаются все участники партии, включая зрителей.' : 'Сообщения видят только игроки вашей стороны.';
      box.appendChild(empty);
    }
    for (const m of messages[channel])
      box.appendChild(row(m));
    box.scrollTop = box.scrollHeight;
    el('chatAll').setAttribute('aria-pressed', String(channel === 'all'));
    el('chatSide').setAttribute('aria-pressed', String(channel === 'side'));
    badges();
    status();
  }

  function toggle(on) {
    expanded = on;
    el('chatPanel').hidden = !on;
    el('chatToggle').setAttribute('aria-expanded', String(on));
    document.body.classList.toggle('chat-open', on);
    if (on) {
      unread[channel] = 0;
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
    if (Game.role === 'spec')
      channel = 'all';
    error = '';
    el('chatToggle').hidden = false;
    render();
  }

  function history(m) {
    messages.all = m.all || [];
    messages.side = m.side || [];
    render();
  }

  function receive(m) {
    const key = m.channel;
    if (!messages[key] || messages[key].some(item => item.id === m.id))
      return;
    const box = el('chatMessages');
    const atBottom = box.scrollHeight - box.clientHeight - box.scrollTop < 30;
    messages[key].push(m);
    if (messages[key].length > 80)
      messages[key].shift();
    if (expanded && channel === key) {
      if (box.querySelector('.chat-empty'))
        box.replaceChildren();
      box.appendChild(row(m));
      while (box.children.length > 80)
        box.firstChild.remove();
      if (atBottom)
        box.scrollTop = box.scrollHeight;
    } else {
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
    for (const key of ['all', 'side']) {
      el(key === 'all' ? 'chatAll' : 'chatSide').addEventListener('click', () => {
        channel = key;
        unread[key] = 0;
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
      if (!text || sending)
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

  return { init, join, history, receive, link: status };
})();
