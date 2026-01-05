const DB_KEY = 'messenger_db_v1';
const SESSION_KEY = 'messenger_session_v1';

const $ = (id) => document.getElementById(id);

const el = {
  chatList: $('chatList'),
  searchInput: $('searchInput'),
  messages: $('messages'),
  peerName: $('peerName'),
  peerSub: $('peerSub'),
  peerAvatar: $('peerAvatar'),
  addFriendBtn: $('addFriendBtn'),
  loginBtn: $('loginBtn'),
  registerBtn: $('registerBtn'),
  logoutBtn: $('logoutBtn'),
  shareScreenBtn: $('shareScreenBtn'),
  stopShareBtn: $('stopShareBtn'),
  screen: $('screen'),
  screenTitle: $('screenTitle'),
  screenHint: $('screenHint'),
  screenVideo: $('screenVideo'),
  messageInput: $('messageInput'),
  composerForm: $('composerForm'),
  sendBtn: $('sendBtn'),
  deleteChatBtn: $('deleteChatBtn'),
  meSub: $('meSub'),
  clearBtn: $('clearBtn'),
  meName: $('meName'),
  meAvatar: $('meAvatar'),
  modal: $('modal'),
  modalBody: $('modalBody'),
  modalActions: $('modalActions'),
  modalTitle: $('modalTitle'),
};

const now = () => Date.now();
const pad2 = (n) => String(n).padStart(2, '0');
const fmtTime = (ts) => {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

function normalizeUsername(u) {
  return String(u || '').trim().toLowerCase();
}

function defaultDb() {
  const ts = now();
  return {
    users: {},
    convs: {},
    updatedAt: ts,
  };
}

function loadDb() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) return defaultDb();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaultDb();
    if (!parsed.users || typeof parsed.users !== 'object') return defaultDb();
    if (!parsed.convs || typeof parsed.convs !== 'object') parsed.convs = {};
    if (typeof parsed.updatedAt !== 'number') parsed.updatedAt = now();
    return parsed;
  } catch {
    return defaultDb();
  }
}

function saveDb(db) {
  const next = { ...db, updatedAt: now() };
  localStorage.setItem(DB_KEY, JSON.stringify(next));
  return next;
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return { username: null };
    const parsed = JSON.parse(raw);
    const username = normalizeUsername(parsed?.username);
    return { username: username || null };
  } catch {
    return { username: null };
  }
}

function saveSession(session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function convIdFor(a, b) {
  const x = normalizeUsername(a);
  const y = normalizeUsername(b);
  return [x, y].sort().join('|');
}

function cryptoRandomId() {
  if (window.crypto && crypto.getRandomValues) {
    const arr = new Uint32Array(3);
    crypto.getRandomValues(arr);
    return Array.from(arr).map((x) => x.toString(16)).join('');
  }
  return String(Math.random()).slice(2) + String(Date.now());
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  const a = parts[0]?.[0] ?? '?';
  const b = parts[1]?.[0] ?? '';
  return (a + b).toUpperCase();
}

function openModal({ title, bodyNodes, actions }) {
  el.modalTitle.textContent = title;
  el.modalBody.innerHTML = '';
  el.modalActions.innerHTML = '';
  for (const n of bodyNodes) el.modalBody.appendChild(n);
  for (const a of actions) el.modalActions.appendChild(a);
  el.modal.hidden = false;
}

function closeModal() {
  el.modal.hidden = true;
}

function textNodeInput({ label, placeholder, value }) {
  const wrap = document.createElement('div');
  wrap.style.display = 'grid';
  wrap.style.gap = '10px';

  const l = document.createElement('div');
  l.textContent = label;
  l.style.color = 'var(--muted)';
  l.style.fontSize = '12px';

  const input = document.createElement('input');
  input.className = 'input';
  input.placeholder = placeholder;
  input.value = value ?? '';

  wrap.appendChild(l);
  wrap.appendChild(input);

  return { wrap, input };
}

let db = loadDb();
let session = loadSession();
let activePeer = null;

let screenStream = null;

const bc = 'BroadcastChannel' in window ? new BroadcastChannel('messenger_db_v1') : null;

function broadcast(type, payload) {
  if (!bc) return;
  bc.postMessage({ type, payload, ts: now() });
}

function getMe() {
  const u = normalizeUsername(session.username);
  if (!u) return null;
  const user = db.users[u];
  if (!user) return null;
  return { username: u, displayName: user.displayName || u };
}

function ensureSeedDemoData() {
  if (Object.keys(db.users).length > 0) return;

  const ts = now();
  db.users['alice'] = { password: '1234', displayName: 'Алиса', friends: ['bob'] };
  db.users['bob'] = { password: '1234', displayName: 'Боб', friends: ['alice'] };
  const id = convIdFor('alice', 'bob');
  db.convs[id] = {
    messages: [
      { id: cryptoRandomId(), from: 'alice', text: 'Привет! Зарегистрируйся или войди как alice/bob (пароль 1234).', ts: ts - 1000 * 60 * 8 },
      { id: cryptoRandomId(), from: 'bob', text: 'Добавляй друзей по логину и пиши сообщения.', ts: ts - 1000 * 60 * 7 },
    ],
  };
  db = saveDb(db);
}

function setActivePeer(peer) {
  activePeer = normalizeUsername(peer) || null;
  render();
}

function clearAll() {
  localStorage.removeItem(DB_KEY);
  localStorage.removeItem(SESSION_KEY);
  db = defaultDb();
  session = { username: null };
  activePeer = null;
  db = saveDb(db);
  broadcast('db', db);
  render();
}

function ensureConv(meUser, peerUser) {
  const id = convIdFor(meUser, peerUser);
  if (!db.convs[id]) db.convs[id] = { messages: [] };
  return id;
}

function sendMessage(text) {
  const me = getMe();
  if (!me) return;
  if (!activePeer) return;
  const peer = normalizeUsername(activePeer);
  if (!db.users[peer]) return;
  const msgText = String(text || '').trim();
  if (!msgText) return;

  const id = ensureConv(me.username, peer);
  db.convs[id].messages.push({ id: cryptoRandomId(), from: me.username, text: msgText, ts: now() });
  db = saveDb(db);
  broadcast('db', db);
  renderMessages();
  renderChatList();
  el.messageInput.value = '';
  el.messageInput.focus();
}

function renderMe() {
  const me = getMe();
  if (!me) {
    el.meName.textContent = 'Гость';
    el.meAvatar.textContent = 'Я';
    el.meSub.textContent = 'Войди или зарегистрируйся';
    el.loginBtn.hidden = false;
    el.registerBtn.hidden = false;
    el.logoutBtn.hidden = true;
    el.addFriendBtn.disabled = true;
    return;
  }

  el.meName.textContent = me.displayName;
  el.meAvatar.textContent = initials(me.displayName);
  el.meSub.textContent = '@' + me.username;
  el.loginBtn.hidden = true;
  el.registerBtn.hidden = true;
  el.logoutBtn.hidden = false;
  el.addFriendBtn.disabled = false;
}

function renderChatList() {
  const me = getMe();
  const query = String(el.searchInput.value || '').trim().toLowerCase();

  el.chatList.innerHTML = '';

  if (!me) {
    const empty = document.createElement('div');
    empty.style.color = 'var(--muted)';
    empty.style.padding = '12px';
    empty.textContent = 'Войди или зарегистрируйся, чтобы увидеть друзей и чаты.';
    el.chatList.appendChild(empty);
    return;
  }

  const friends = Array.isArray(db.users[me.username]?.friends) ? db.users[me.username].friends.slice() : [];
  const chats = friends
    .map((u) => normalizeUsername(u))
    .filter(Boolean)
    .filter((u) => db.users[u])
    .map((u) => {
      const id = convIdFor(me.username, u);
      const conv = db.convs[id] || { messages: [] };
      const last = conv.messages[conv.messages.length - 1] || null;
      return { peer: u, last };
    })
    .sort((a, b) => ((b.last?.ts || 0) - (a.last?.ts || 0)))
    .filter((c) => {
      if (!query) return true;
      const n = String(db.users[c.peer]?.displayName || c.peer).toLowerCase();
      const p = String(c.last?.text || '').toLowerCase();
      return n.includes(query) || p.includes(query) || c.peer.includes(query);
    });

  if (chats.length === 0) {
    const empty = document.createElement('div');
    empty.style.color = 'var(--muted)';
    empty.style.padding = '12px';
    empty.textContent = 'Друзей нет. Нажми “+” чтобы добавить.';
    el.chatList.appendChild(empty);
    return;
  }

  for (const chat of chats) {
    const item = document.createElement('div');
    item.className = 'chat' + (chat.peer === activePeer ? ' chat--active' : '');
    item.setAttribute('role', 'listitem');
    item.tabIndex = 0;

    const av = document.createElement('div');
    av.className = 'avatar';
    const displayName = db.users[chat.peer]?.displayName || chat.peer;
    av.textContent = initials(displayName);

    const meta = document.createElement('div');
    meta.className = 'chat__meta';

    const name = document.createElement('div');
    name.className = 'chat__name';
    name.textContent = displayName;

    const preview = document.createElement('div');
    preview.className = 'chat__preview';
    preview.textContent = chat.last ? ((chat.last.from === me.username ? 'Я: ' : '') + String(chat.last.text || '')) : 'Нет сообщений';

    meta.appendChild(name);
    meta.appendChild(preview);

    const time = document.createElement('div');
    time.className = 'chat__time';
    const ts = chat.last?.ts || 0;
    time.textContent = ts ? fmtTime(ts) : '';

    item.appendChild(av);
    item.appendChild(meta);
    item.appendChild(time);

    item.addEventListener('click', () => setActivePeer(chat.peer));
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') setActivePeer(chat.peer);
    });

    el.chatList.appendChild(item);
  }
}

function renderHeader() {
  const me = getMe();
  const active = Boolean(me && activePeer && db.users[activePeer]);

  el.messageInput.disabled = !active;
  el.sendBtn.disabled = !active;
  el.deleteChatBtn.disabled = !active;
  el.shareScreenBtn.disabled = !active;

  if (!me) {
    el.peerName.textContent = 'Выбери чат';
    el.peerSub.textContent = 'Войди, чтобы начать переписку';
    el.peerAvatar.textContent = '?';
    return;
  }

  if (!activePeer || !db.users[activePeer]) {
    el.peerName.textContent = 'Выбери друга';
    el.peerSub.textContent = 'Нажми “+” чтобы добавить друга';
    el.peerAvatar.textContent = '?';
    return;
  }

  const displayName = db.users[activePeer]?.displayName || activePeer;
  el.peerName.textContent = displayName;
  el.peerSub.textContent = '@' + activePeer;
  el.peerAvatar.textContent = initials(displayName);
}

function setScreenUISharing(isSharing) {
  el.screen.hidden = !isSharing;
  el.stopShareBtn.hidden = !isSharing;
  el.shareScreenBtn.hidden = isSharing;
}

function stopScreenShare() {
  if (screenStream) {
    for (const t of screenStream.getTracks()) t.stop();
  }
  screenStream = null;
  if (el.screenVideo) {
    el.screenVideo.pause();
    el.screenVideo.srcObject = null;
  }
  setScreenUISharing(false);
}

async function startScreenShare() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
    openModal({
      title: 'Демонстрация экрана',
      bodyNodes: [Object.assign(document.createElement('div'), { textContent: 'Браузер не поддерживает демонстрацию экрана.' })],
      actions: [Object.assign(document.createElement('button'), { className: 'primary', type: 'button', textContent: 'Ок' })],
    });
    el.modalActions.firstChild.addEventListener('click', closeModal);
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 30 },
      audio: false,
    });

    stopScreenShare();
    screenStream = stream;
    el.screenTitle.textContent = 'Демонстрация экрана';
    el.screenHint.textContent = 'Трансляция активна (локальное превью)';
    el.screenVideo.srcObject = stream;
    setScreenUISharing(true);

    const [track] = stream.getVideoTracks();
    if (track) {
      track.addEventListener('ended', () => {
        stopScreenShare();
      });
    }
  } catch (err) {
    stopScreenShare();
    const msg = err && err.name === 'NotAllowedError'
      ? 'Доступ отклонён. Разреши демонстрацию экрана и попробуй снова.'
      : 'Не удалось начать демонстрацию экрана.';

    const p = document.createElement('div');
    p.style.color = 'var(--muted)';
    p.style.lineHeight = '1.4';
    p.textContent = msg;

    const ok = document.createElement('button');
    ok.className = 'primary';
    ok.type = 'button';
    ok.textContent = 'Ок';
    ok.addEventListener('click', closeModal);

    openModal({ title: 'Демонстрация экрана', bodyNodes: [p], actions: [ok] });
  }
}

function renderMessages() {
  const me = getMe();
  el.messages.innerHTML = '';

  if (!me) {
    const hint = document.createElement('div');
    hint.style.color = 'var(--muted)';
    hint.style.marginTop = '18px';
    hint.textContent = 'Войди или зарегистрируйся, чтобы писать сообщения.';
    el.messages.appendChild(hint);
    return;
  }

  if (!activePeer || !db.users[activePeer]) {
    const hint = document.createElement('div');
    hint.style.color = 'var(--muted)';
    hint.style.marginTop = '18px';
    hint.textContent = 'Выбери друга слева.';
    el.messages.appendChild(hint);
    return;
  }

  const id = convIdFor(me.username, activePeer);
  const conv = db.convs[id] || { messages: [] };

  if (conv.messages.length === 0) {
    const hint = document.createElement('div');
    hint.style.color = 'var(--muted)';
    hint.style.marginTop = '18px';
    hint.textContent = 'Сообщений пока нет. Напиши первое.';
    el.messages.appendChild(hint);
    return;
  }

  for (const m of conv.messages) {
    const b = document.createElement('div');
    b.className = 'bubble ' + (m.from === me.username ? 'bubble--me' : 'bubble--peer');

    const text = document.createElement('div');
    text.className = 'bubble__text';
    text.textContent = String(m.text || '');

    const meta = document.createElement('div');
    meta.className = 'bubble__meta';
    const fromUser = normalizeUsername(m.from);
    const who = fromUser === me.username ? (me.displayName || 'Я') : (db.users[fromUser]?.displayName || fromUser);
    meta.textContent = `${who} · ${fmtTime(m.ts || now())}`;

    b.appendChild(text);
    b.appendChild(meta);
    el.messages.appendChild(b);
  }

  el.messages.scrollTop = el.messages.scrollHeight;
}

function render() {
  renderMe();
  renderChatList();
  renderHeader();
  renderMessages();
}

function askAuth({ mode }) {
  const isRegister = mode === 'register';

  const wrap = document.createElement('div');
  wrap.style.display = 'grid';
  wrap.style.gap = '10px';

  const u = textNodeInput({ label: 'Логин (латиница/цифры)', placeholder: 'например: zahar', value: '' });
  const p = textNodeInput({ label: 'Пароль', placeholder: 'например: 1234', value: '' });
  p.input.type = 'password';

  wrap.appendChild(u.wrap);
  wrap.appendChild(p.wrap);

  const cancel = document.createElement('button');
  cancel.className = 'btn';
  cancel.type = 'button';
  cancel.textContent = 'Отмена';
  cancel.addEventListener('click', closeModal);

  const ok = document.createElement('button');
  ok.className = 'primary';
  ok.type = 'button';
  ok.textContent = isRegister ? 'Создать' : 'Войти';
  ok.addEventListener('click', () => {
    const username = normalizeUsername(u.input.value);
    const password = String(p.input.value || '');
    if (!username || !password) return;
    if (!/^[a-z0-9_]{3,20}$/.test(username)) return;

    if (isRegister) {
      if (db.users[username]) return;
      db.users[username] = { password, displayName: username, friends: [] };
      db = saveDb(db);
      broadcast('db', db);
    }

    const user = db.users[username];
    if (!user || user.password !== password) return;

    session = { username };
    saveSession(session);
    activePeer = null;
    closeModal();
    render();
  });

  openModal({ title: isRegister ? 'Регистрация' : 'Вход', bodyNodes: [wrap], actions: [cancel, ok] });
  setTimeout(() => u.input.focus(), 0);
}

function askAddFriend() {
  const me = getMe();
  if (!me) return;

  const { wrap, input } = textNodeInput({
    label: 'Логин друга',
    placeholder: 'например: alice',
    value: '',
  });

  const cancel = document.createElement('button');
  cancel.className = 'btn';
  cancel.type = 'button';
  cancel.textContent = 'Отмена';
  cancel.addEventListener('click', closeModal);

  const ok = document.createElement('button');
  ok.className = 'primary';
  ok.type = 'button';
  ok.textContent = 'Добавить';
  ok.addEventListener('click', () => {
    const friend = normalizeUsername(input.value);
    if (!friend || friend === me.username) return;
    if (!db.users[friend]) return;
    const list = Array.isArray(db.users[me.username].friends) ? db.users[me.username].friends : [];
    if (!list.includes(friend)) list.push(friend);
    db.users[me.username].friends = list;
    db = saveDb(db);
    broadcast('db', db);
    activePeer = friend;
    closeModal();
    render();
  });

  openModal({ title: 'Добавить друга', bodyNodes: [wrap], actions: [cancel, ok] });
  setTimeout(() => input.focus(), 0);
}

function askConfirm({ title, text, confirmText, danger }) {
  const p = document.createElement('div');
  p.style.color = 'var(--muted)';
  p.style.lineHeight = '1.4';
  p.textContent = text;

  const cancel = document.createElement('button');
  cancel.className = 'btn';
  cancel.type = 'button';
  cancel.textContent = 'Отмена';
  cancel.addEventListener('click', closeModal);

  const ok = document.createElement('button');
  ok.className = danger ? 'btn' : 'primary';
  ok.type = 'button';
  ok.textContent = confirmText;
  ok.style.borderColor = danger ? 'rgba(255,107,107,.5)' : '';
  ok.style.color = danger ? 'var(--danger)' : '';
  ok.addEventListener('click', () => {
    closeModal();
    danger();
  });

  openModal({ title, bodyNodes: [p], actions: [cancel, ok] });
}

el.composerForm.addEventListener('submit', (e) => {
  e.preventDefault();
  sendMessage(el.messageInput.value);
});

el.searchInput.addEventListener('input', () => renderChatList());

el.deleteChatBtn.addEventListener('click', () => {
  const me = getMe();
  if (!me) return;
  if (!activePeer) return;
  if (!db.users[activePeer]) return;
  askConfirm({
    title: 'Удалить диалог',
    text: `Удалить диалог с “${db.users[activePeer]?.displayName || activePeer}” на этом устройстве?`,
    confirmText: 'Удалить',
    danger: () => {
      const id = convIdFor(me.username, activePeer);
      delete db.convs[id];
      db = saveDb(db);
      broadcast('db', db);
      render();
    },
  });
});

el.addFriendBtn.addEventListener('click', () => {
  if (!getMe()) {
    askAuth({ mode: 'login' });
    return;
  }
  askAddFriend();
});

el.loginBtn.addEventListener('click', () => askAuth({ mode: 'login' }));
el.registerBtn.addEventListener('click', () => askAuth({ mode: 'register' }));

el.logoutBtn.addEventListener('click', () => {
  session = { username: null };
  saveSession(session);
  activePeer = null;
  stopScreenShare();
  render();
});

el.shareScreenBtn.addEventListener('click', () => {
  if (!getMe()) return;
  if (!activePeer) return;
  startScreenShare();
});

el.stopShareBtn.addEventListener('click', () => {
  stopScreenShare();
});

el.clearBtn.addEventListener('click', () => {
  askConfirm({
    title: 'Сброс',
    text: 'Удалить всех пользователей/друзей/сообщения на этом устройстве?',
    confirmText: 'Сбросить',
    danger: clearAll,
  });
});

el.modal.addEventListener('click', (e) => {
  const t = e.target;
  if (t && t.dataset && t.dataset.close === 'true') closeModal();
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !el.modal.hidden) closeModal();
});

window.addEventListener('beforeunload', () => {
  stopScreenShare();
});

window.addEventListener('storage', (e) => {
  if (e.key === DB_KEY && e.newValue) {
    try {
      const incoming = JSON.parse(e.newValue);
      if (incoming && typeof incoming.updatedAt === 'number') {
        if (incoming.updatedAt > (db.updatedAt || 0)) {
          db = incoming;
          render();
        }
      }
    } catch {}
  }

  if (e.key === SESSION_KEY) {
    session = loadSession();
    render();
  }
});

if (bc) {
  bc.addEventListener('message', (e) => {
    const msg = e.data;
    if (!msg || !msg.type) return;
    if (msg.type === 'db' && msg.payload && typeof msg.payload.updatedAt === 'number') {
      if (msg.payload.updatedAt > (db.updatedAt || 0)) {
        db = msg.payload;
        render();
      }
    }
  });
}

ensureSeedDemoData();
db = saveDb(db);
setScreenUISharing(false);
render();
