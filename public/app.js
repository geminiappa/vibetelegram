(() => {
  'use strict';

  const root = document.getElementById('app');
  const state = {
    token: localStorage.getItem('exlent_token') || '',
    me: null,
    chats: [],
    activeChat: null,
    messages: [],
    socket: null,
    authMode: 'login',
    view: 'chats',
    filter: '',
    contactQuery: '',
    contactResults: [],
    typingUser: null,
    sending: false
  };

  const icons = {
    chats: '<svg viewBox="0 0 24 24"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-4 2v-5.5A7.5 7.5 0 1 1 20 11.5Z"/></svg>',
    contacts: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.3 2.6-5 6.5-5s6 1.7 6.5 5M16 5.2a3.5 3.5 0 0 1 0 6.6M17 15c2.7.4 4.2 2 4.5 4.5"/></svg>',
    profile: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20c.7-3.7 3.2-5.5 7.5-5.5s6.8 1.8 7.5 5.5"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
    send: '<svg viewBox="0 0 24 24"><path d="m21 3-7.4 18-3.4-7.2L3 10.4 21 3Z"/><path d="M10.2 13.8 15 9"/></svg>',
    smile: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 14s1.3 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/></svg>',
    more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
    logout: '<svg viewBox="0 0 24 24"><path d="M10 17l5-5-5-5M15 12H3M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="m4 12 5 5L20 6"/></svg>',
    sparkle: '<svg viewBox="0 0 24 24"><path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2ZM19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z"/></svg>'
  };

  const icon = (name, extra) => '<span class="icon ' + (extra || '') + '">' + (icons[name] || '') + '</span>';
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
  const initials = (name) => String(name || 'E').trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
  const avatar = (user, size) => {
    const name = user && (user.displayName || user.name || user.username) || 'EXLENT';
    const url = user && (user.avatarUrl || user.avatar) || '';
    return '<div class="avatar ' + (size || '') + '">' +
      (url ? '<img src="' + esc(url) + '" alt="" onerror="this.remove()">' : '') +
      '<span>' + esc(initials(name)) + '</span></div>';
  };
  const formatTime = (date) => {
    if (!date) return '';
    const d = new Date(date);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };
  const dateLabel = (date) => {
    if (!date) return '';
    const d = new Date(date);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return formatTime(date);
    return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
  };

  async function api(url, options) {
    const opts = options || {};
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    if (state.token) opts.headers.Authorization = 'Bearer ' + state.token;
    const response = await fetch(url, opts);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Не удалось выполнить запрос.');
    return payload;
  }

  function showToast(message) {
    const old = document.querySelector('.toast');
    if (old) old.remove();
    const node = document.createElement('div');
    node.className = 'toast';
    node.textContent = message;
    document.body.appendChild(node);
    setTimeout(() => node.remove(), 3200);
  }

  function renderBoot() {
    root.innerHTML = '<div class="boot-screen"><div class="brand-mark">E</div><div class="boot-name">EXLENT</div><div class="boot-caption">a calmer place to talk</div></div>';
  }

  function renderAuth() {
    const register = state.authMode === 'register';
    root.innerHTML =
      '<main class="auth-screen">' +
        '<section class="auth-card">' +
          '<div class="auth-brand"><div class="brand-mark">E</div><div><div class="brand-word">EXLENT</div><div class="brand-sub">a calmer place to talk</div></div></div>' +
          '<div class="auth-copy"><div class="eyebrow">YOUR SPACE, YOUR PEOPLE</div><h1>' + (register ? 'Создайте свой<br>мир общения.' : 'Хорошо, что<br>вы вернулись.') + '</h1>' +
            '<p>' + (register ? 'Один аккаунт — и вы на связи.' : 'Войдите, чтобы продолжить общение.') + '</p></div>' +
          '<form id="auth-form" class="auth-form">' +
            (register ? '<label>Как вас зовут<input name="displayName" maxlength="60" placeholder="Ваше имя" autocomplete="name" required></label>' : '') +
            '<label>Ваш @username<input name="username" minlength="3" maxlength="32" placeholder="например, alex" autocomplete="username" required></label>' +
            '<label>Пароль<input name="password" type="password" minlength="8" maxlength="128" placeholder="Не менее 8 символов" autocomplete="' + (register ? 'new-password' : 'current-password') + '" required></label>' +
            '<div class="auth-error" id="auth-error" aria-live="polite"></div>' +
            '<button class="primary-btn auth-submit" type="submit">' + (register ? 'Создать аккаунт' : 'Войти в EXLENT') + '<span>→</span></button>' +
          '</form>' +
          '<div class="auth-switch">' + (register ? 'Уже есть аккаунт?' : 'Впервые здесь?') +
            '<button type="button" data-action="auth-toggle">' + (register ? 'Войти' : 'Создать аккаунт') + '</button></div>' +
          '<div class="auth-foot">Приватное пространство для ваших разговоров</div>' +
        '</section>' +
        '<aside class="auth-art"><div class="art-orbit orbit-one"></div><div class="art-orbit orbit-two"></div><div class="art-glass"><div class="art-dot"></div><div class="art-lines"><i></i><i></i><i></i></div><div class="art-orb"></div></div><div class="art-note">Less noise.<br><strong>More connection.</strong></div></aside>' +
      '</main>';
  }

  function activeTitle(chat) {
    const peer = chat && chat.peer;
    return peer ? peer.displayName : (chat && chat.title || 'Новый чат');
  }

  function renderChatList() {
    const filtered = state.chats.filter((chat) => {
      const text = (activeTitle(chat) + ' ' + (chat.peer && chat.peer.username || '')).toLowerCase();
      return text.includes(state.filter.toLowerCase());
    });
    if (!filtered.length) {
      return '<div class="empty-list"><div class="empty-icon">' + icon('chats') + '</div><strong>' + (state.filter ? 'Ничего не найдено' : 'Пока тихо') + '</strong><span>' + (state.filter ? 'Попробуйте другой запрос.' : 'Начните разговор с кем-нибудь.') + '</span>' +
        (!state.filter ? '<button class="text-action" data-action="contacts">Найти людей</button>' : '') + '</div>';
    }
    return filtered.map((chat) => {
      const peer = chat.peer || {};
      return '<button class="chat-row ' + (state.activeChat && state.activeChat.id === chat.id ? 'selected' : '') + '" data-action="open-chat" data-id="' + esc(chat.id) + '">' +
        avatar(peer, 'chat-avatar') +
        '<span class="chat-row-copy"><span class="chat-row-top"><strong>' + esc(activeTitle(chat)) + '</strong><time>' + esc(dateLabel(chat.lastMessageAt)) + '</time></span>' +
        '<span class="chat-row-bottom"><span>' + esc(chat.lastMessage || ('@' + (peer.username || ''))) + '</span>' +
        (Number(chat.unreadCount) > 0 ? '<b class="unread-count">' + esc(chat.unreadCount) + '</b>' : '') + '</span></span></button>';
    }).join('');
  }

  function renderSidebar() {
    return '<aside class="sidebar">' +
      '<div class="sidebar-head"><div class="brand-lockup"><div class="brand-mark small">E</div><span>EXLENT</span></div><button class="icon-btn add-chat" data-action="contacts" aria-label="Новый чат">' + icon('plus') + '</button></div>' +
      '<div class="sidebar-intro"><div class="eyebrow">MESSAGES</div><div class="sidebar-title-row"><h1>Сообщения</h1><span class="online-indicator"></span></div></div>' +
      '<div class="search-wrap">' + icon('search') + '<input id="chat-filter" type="search" placeholder="Поиск переписок" value="' + esc(state.filter) + '"></div>' +
      '<div class="list-heading"><span>ВСЕ ЧАТЫ</span><span>' + state.chats.length + '</span></div>' +
      '<div class="chat-list" id="chat-list">' + renderChatList() + '</div>' +
      '<div class="sidebar-profile">' + avatar(state.me, 'profile-avatar') + '<div class="profile-mini"><strong>' + esc(state.me.displayName) + '</strong><span>@' + esc(state.me.username) + '</span></div>' +
        '<button class="icon-btn logout-btn" data-action="logout" aria-label="Выйти">' + icon('logout') + '</button></div>' +
    '</aside>';
  }

  function renderBottomNav() {
    return '<nav class="bottom-nav">' +
      '<button data-tab="chats" class="' + (state.view === 'chats' ? 'active' : '') + '">' + icon('chats') + '<span>Чаты</span></button>' +
      '<button data-tab="contacts" class="' + (state.view === 'contacts' ? 'active' : '') + '">' + icon('contacts') + '<span>Люди</span></button>' +
      '<button data-tab="profile" class="' + (state.view === 'profile' ? 'active' : '') + '">' + icon('profile') + '<span>Профиль</span></button>' +
    '</nav>';
  }

  function renderEmptyChat() {
    return '<section class="empty-chat"><div class="empty-chat-art"><div class="empty-chat-orbit"></div><div class="empty-chat-mark">E</div><span class="spark spark-a">✦</span><span class="spark spark-b">✧</span></div>' +
      '<div class="eyebrow">YOUR CONVERSATIONS</div><h2>Каждый хороший<br>разговор начинается<br>с привет.</h2><p>Выберите чат слева или найдите человека, чтобы начать общение.</p>' +
      '<button class="primary-btn start-chat" data-action="contacts">' + icon('plus') + ' Начать разговор</button></section>';
  }

  function renderMessage(message) {
    const mine = message.senderId === state.me.id;
    return '<div class="message-line ' + (mine ? 'mine' : '') + '">' +
      '<div class="message-bubble"><div class="message-text">' + esc(message.content).replace(/\n/g, '<br>') + '</div>' +
      '<div class="message-meta"><time>' + esc(formatTime(message.createdAt)) + '</time>' + (mine ? '<span class="read-check">' + icon('check') + '</span>' : '') + '</div></div></div>';
  }

  function renderMessages() {
    if (!state.messages.length) return '<div class="messages-empty"><div class="messages-empty-icon">' + icon('sparkle') + '</div><strong>Здесь начинается история</strong><span>Отправьте первое сообщение.</span></div>';
    return state.messages.map(renderMessage).join('');
  }

  function renderChatView() {
    const chat = state.activeChat;
    if (!chat) return renderEmptyChat();
    const peer = chat.peer || {};
    const status = state.typingUser ? 'печатает…' : 'в EXLENT';
    return '<section class="chat-view">' +
      '<header class="chat-header">' +
        '<button class="icon-btn back-btn" data-action="back" aria-label="Назад">' + icon('back') + '</button>' +
        avatar(peer, 'header-avatar') +
        '<div class="chat-header-copy"><strong>' + esc(activeTitle(chat)) + '</strong><span class="chat-status">' + status + '</span></div>' +
        '<button class="icon-btn" data-action="chat-info" aria-label="Информация">' + icon('more') + '</button>' +
      '</header>' +
      '<div class="message-scroll" id="message-scroll"><div class="message-day"><span>СООБЩЕНИЯ</span></div><div class="messages" id="messages">' + renderMessages() + '</div></div>' +
      '<form class="composer" id="message-form"><button type="button" class="icon-btn composer-plus" data-action="attach" aria-label="Вложения">' + icon('plus') + '</button>' +
        '<div class="composer-field"><textarea id="message-input" rows="1" maxlength="4000" placeholder="Напишите сообщение…" aria-label="Сообщение"></textarea><span class="composer-hint">Enter — отправить</span></div>' +
        '<button class="send-btn" type="submit" aria-label="Отправить">' + icon('send') + '</button></form>' +
    '</section>';
  }

  function renderContacts() {
    return '<section class="content-page"><div class="page-heading"><div><div class="eyebrow">DISCOVER</div><h1>Люди</h1><p>Найдите друзей по имени или @username.</p></div></div>' +
      '<div class="people-search">' + icon('search') + '<input id="people-search" type="search" value="' + esc(state.contactQuery) + '" placeholder="Введите имя или @username"></div>' +
      '<div class="people-caption">РЕЗУЛЬТАТЫ ПОИСКА</div><div id="people-results" class="people-results">' +
      (state.contactResults.length ? state.contactResults.map(renderPerson).join('') : '<div class="people-placeholder"><div class="people-placeholder-icon">' + icon('contacts') + '</div><strong>Кого ищем сегодня?</strong><span>Введите хотя бы 2 символа, чтобы найти пользователя EXLENT.</span></div>') +
      '</div></section>';
  }

  function renderPerson(person) {
    return '<div class="person-row">' + avatar(person, 'person-avatar') + '<div class="person-copy"><strong>' + esc(person.displayName) + '</strong><span>@' + esc(person.username) + '</span></div>' +
      '<button class="outline-btn" data-action="start-dm" data-username="' + esc(person.username) + '">Написать</button></div>';
  }

  function renderProfile() {
    return '<section class="content-page profile-page"><div class="eyebrow">YOUR ACCOUNT</div><h1>Профиль</h1><div class="profile-card">' +
      avatar(state.me, 'profile-large') + '<div class="profile-name">' + esc(state.me.displayName) + '</div><div class="profile-handle">@' + esc(state.me.username) + '</div>' +
      '<div class="profile-about">' + esc(state.me.bio || 'Расскажите немного о себе.') + '</div>' +
      '<div class="profile-stat"><span>Аккаунт EXLENT</span><b>Активен</b></div>' +
      '<button class="outline-btn profile-logout" data-action="logout">' + icon('logout') + ' Выйти из аккаунта</button></div></section>';
  }

  function renderMainContent() {
    if (state.view === 'contacts') return renderContacts();
    if (state.view === 'profile') return renderProfile();
    return renderChatView();
  }

  function renderApp() {
    root.innerHTML = '<main class="app-shell ' + (state.activeChat && state.view === 'chats' ? 'chat-open' : '') + '">' +
      renderSidebar() + '<section class="main-panel">' + renderMainContent() + '</section>' +
      renderBottomNav() + '</main>';
    if (state.view === 'chats' && state.activeChat) scrollMessagesToBottom();
    if (state.view === 'contacts' && state.contactQuery.length >= 2) renderPeopleResults();
  }

  function renderPeopleResults() {
    const target = document.getElementById('people-results');
    if (!target) return;
    target.innerHTML = state.contactResults.length
      ? state.contactResults.map(renderPerson).join('')
      : '<div class="people-placeholder"><div class="people-placeholder-icon">' + icon('search') + '</div><strong>Никого не нашли</strong><span>Проверьте написание или попробуйте другой запрос.</span></div>';
  }

  function renderLiveMessages() {
    const target = document.getElementById('messages');
    if (!target) return;
    target.innerHTML = renderMessages();
    scrollMessagesToBottom();
  }

  function scrollMessagesToBottom() {
    const scroller = document.getElementById('message-scroll');
    if (scroller) requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight; });
  }

  async function loadChats() {
    const data = await api('/api/chats');
    state.chats = data.chats || [];
  }

  async function openChat(chat) {
    state.activeChat = chat;
    state.view = 'chats';
    state.typingUser = null;
    renderApp();
    try {
      const data = await api('/api/chats/' + encodeURIComponent(chat.id) + '/messages');
      state.messages = data.messages || [];
      renderLiveMessages();
      if (state.socket) state.socket.emit('chat:join', chat.id);
      api('/api/chats/' + encodeURIComponent(chat.id) + '/read', { method: 'POST', body: '{}' }).catch(() => {});
      loadChats().then(() => {
        const list = document.getElementById('chat-list');
        if (list) list.innerHTML = renderChatList();
      }).catch(() => {});
    } catch (error) {
      showToast(error.message);
    }
  }

  function connectSocket() {
    if (state.socket) state.socket.disconnect();
    state.socket = io({ auth: { token: state.token } });
    state.socket.on('connect_error', (error) => {
      if (error.message === 'UNAUTHORIZED') {
        state.token = '';
        localStorage.removeItem('exlent_token');
      }
    });
    state.socket.on('message:new', (message) => {
      if (state.activeChat && state.activeChat.id === message.conversationId) {
        if (!state.messages.some((item) => item.id === message.id)) state.messages.push(message);
        renderLiveMessages();
        if (message.senderId !== state.me.id) {
          api('/api/chats/' + encodeURIComponent(message.conversationId) + '/read', { method: 'POST', body: '{}' }).catch(() => {});
        }
      }
      loadChats().then(() => {
        const list = document.getElementById('chat-list');
        if (list) list.innerHTML = renderChatList();
      }).catch(() => {});
    });
    state.socket.on('typing', (event) => {
      if (!state.activeChat || state.activeChat.id !== event.chatId) return;
      state.typingUser = event.active ? event.name : null;
      const status = document.querySelector('.chat-status');
      if (status) status.textContent = state.typingUser ? 'печатает…' : 'в EXLENT';
    });
    state.socket.on('chat:read', (event) => {
      if (event.chatId === (state.activeChat && state.activeChat.id) && event.by !== state.me.id) {
        const checks = document.querySelectorAll('.mine .read-check');
        checks.forEach((node) => node.classList.add('read'));
      }
    });
  }

  async function enterApp(token, user) {
    state.token = token;
    state.me = user;
    localStorage.setItem('exlent_token', token);
    await loadChats();
    connectSocket();
    state.view = 'chats';
    renderApp();
  }

  async function submitAuth(form) {
    const button = form.querySelector('button[type="submit"]');
    const errorNode = document.getElementById('auth-error');
    const formData = new FormData(form);
    const body = Object.fromEntries(formData.entries());
    body.username = String(body.username || '').replace(/^@/, '');
    if (button) button.disabled = true;
    if (errorNode) errorNode.textContent = '';
    try {
      const data = await api(state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login', {
        method: 'POST', body: JSON.stringify(body)
      });
      await enterApp(data.token, data.user);
    } catch (error) {
      if (errorNode) errorNode.textContent = error.message;
      else showToast(error.message);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function searchPeople(query) {
    state.contactQuery = query;
    if (query.trim().length < 2) {
      state.contactResults = [];
      renderPeopleResults();
      return;
    }
    try {
      const result = await api('/api/users/search?q=' + encodeURIComponent(query.trim()));
      state.contactResults = result.users || [];
      renderPeopleResults();
    } catch (error) {
      showToast(error.message);
    }
  }

  async function startDm(username) {
    try {
      const data = await api('/api/chats', { method: 'POST', body: JSON.stringify({ username }) });
      await loadChats();
      const chat = state.chats.find((item) => item.id === data.chat.id) || {
        id: data.chat.id, type: 'dm', peer: data.chat.peer, lastMessage: ''
      };
      state.activeChat = chat;
      state.view = 'chats';
      await openChat(chat);
    } catch (error) {
      showToast(error.message);
    }
  }

  async function sendMessage(form) {
    if (!state.activeChat || state.sending) return;
    const input = document.getElementById('message-input');
    const content = input ? input.value.trim() : '';
    if (!content) return;
    state.sending = true;
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      const data = await api('/api/chats/' + encodeURIComponent(state.activeChat.id) + '/messages', {
        method: 'POST', body: JSON.stringify({ content })
      });
      if (!state.messages.some((item) => item.id === data.message.id)) state.messages.push(data.message);
      if (input) input.value = '';
      renderLiveMessages();
      loadChats().then(() => {
        const list = document.getElementById('chat-list');
        if (list) list.innerHTML = renderChatList();
      }).catch(() => {});
    } catch (error) {
      showToast(error.message);
    } finally {
      state.sending = false;
      if (submit) submit.disabled = false;
      const field = document.getElementById('message-input');
      if (field) field.focus();
    }
  }

  async function logout() {
    try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch (_) {}
    if (state.socket) state.socket.disconnect();
    state.token = '';
    state.me = null;
    state.chats = [];
    state.activeChat = null;
    state.messages = [];
    localStorage.removeItem('exlent_token');
    renderAuth();
  }

  root.addEventListener('click', async (event) => {
    const actionNode = event.target.closest('[data-action], [data-tab]');
    if (!actionNode) return;
    const action = actionNode.dataset.action;
    if (action === 'auth-toggle') {
      state.authMode = state.authMode === 'login' ? 'register' : 'login';
      renderAuth();
    } else if (action === 'contacts') {
      state.view = 'contacts';
      state.activeChat = null;
      renderApp();
      const input = document.getElementById('people-search');
      if (input) input.focus();
    } else if (action === 'back') {
      state.activeChat = null;
      state.view = 'chats';
      renderApp();
    } else if (action === 'open-chat') {
      const chat = state.chats.find((item) => item.id === actionNode.dataset.id);
      if (chat) await openChat(chat);
    } else if (action === 'start-dm') {
      await startDm(actionNode.dataset.username);
    } else if (action === 'logout') {
      await logout();
    } else if (action === 'attach') {
      showToast('Вложения добавим следующим обновлением.');
    } else if (action === 'chat-info') {
      showToast('Информация о чате появится в следующем обновлении.');
    }

    if (actionNode.dataset.tab) {
      state.view = actionNode.dataset.tab;
      if (state.view !== 'chats') state.activeChat = null;
      renderApp();
    }
  });

  root.addEventListener('submit', (event) => {
    if (event.target.id === 'auth-form') {
      event.preventDefault();
      submitAuth(event.target);
    } else if (event.target.id === 'message-form') {
      event.preventDefault();
      sendMessage(event.target);
    }
  });

  root.addEventListener('input', (event) => {
    if (event.target.id === 'chat-filter') {
      state.filter = event.target.value;
      const list = document.getElementById('chat-list');
      if (list) list.innerHTML = renderChatList();
    }
    if (event.target.id === 'people-search') {
      const query = event.target.value;
      clearTimeout(root.searchTimer);
      root.searchTimer = setTimeout(() => searchPeople(query), 240);
    }
    if (event.target.id === 'message-input' && state.socket && state.activeChat) {
      state.socket.emit('typing:start', state.activeChat.id);
      clearTimeout(root.typingTimer);
      root.typingTimer = setTimeout(() => state.socket && state.activeChat && state.socket.emit('typing:stop', state.activeChat.id), 900);
    }
  });

  async function boot() {
    if (!state.token) {
      renderAuth();
      return;
    }
    renderBoot();
    try {
      const data = await api('/api/me');
      state.me = data.user;
      await loadChats();
      connectSocket();
      renderApp();
    } catch (error) {
      state.token = '';
      localStorage.removeItem('exlent_token');
      renderAuth();
    }
  }

  boot();
})();
