// ------------------------------------------------------------
// ГЛОБАЛЬНЫЕ ПЕРЕМЕННЫЕ
// ------------------------------------------------------------
let socket = null;
let myPhone = '';
let myToken = '';
let currentContact = null;
let messagesCache = {};

let ringtone = null;

// DOM
const messageInput = document.getElementById('message-input');
const sendBtn = document.getElementById('send-btn');
const messagesContainer = document.getElementById('messages-container');

// ------------------------------------------------------------
// 🔔 УВЕДОМЛЕНИЯ
// ------------------------------------------------------------
if ("Notification" in window) {
  Notification.requestPermission();
}

function showNotification(msg) {
  if (Notification.permission === "granted") {
    const notification = new Notification("Новое сообщение", {
      body: msg.text || "📩 Сообщение",
      icon: "/icon.png"
    });

    notification.onclick = () => {
      window.focus();
      openChat(msg.from);
    };
  }

  playNotificationSound();
}

function playNotificationSound() {
  const audio = new Audio('/notification.mp3');
  audio.play().catch(() => {});
}

// ------------------------------------------------------------
// 📞 РИНГТОН
// ------------------------------------------------------------
function playRingtone() {
  ringtone = new Audio('/ringtone.mp3');
  ringtone.loop = true;
  ringtone.play().catch(() => {});
}

function stopRingtone() {
  if (ringtone) {
    ringtone.pause();
    ringtone.currentTime = 0;
  }
}

// ------------------------------------------------------------
// 💬 ОТПРАВКА СООБЩЕНИЯ
// ------------------------------------------------------------
function sendTextMessage() {
  const text = messageInput.value.trim();
  if (!text || !currentContact) return;

  const msg = {
    to: currentContact,
    text,
    type: 'text'
  };

  socket.emit('send-message', msg);
  addMessage(msg, true);

  messageInput.value = '';

  // 🔥 НЕ ЗАКРЫВАЕМ КЛАВУ
  messageInput.focus();

  setTimeout(() => {
    messageInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 100);
}

// Enter фикс
messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendTextMessage();
  }
});

sendBtn.onclick = sendTextMessage;

// ------------------------------------------------------------
// 📩 ПОЛУЧЕНИЕ СООБЩЕНИЙ
// ------------------------------------------------------------
function receiveMessage(msg) {
  if (!messagesCache[msg.from]) {
    messagesCache[msg.from] = [];
  }

  messagesCache[msg.from].push(msg);

  if (currentContact === msg.from) {
    renderMessages(messagesCache[msg.from]);
  } else {
    showNotification(msg); // 🔔
  }
}

// ------------------------------------------------------------
// 📞 ВХОДЯЩИЙ ЗВОНОК
// ------------------------------------------------------------
function handleIncomingCall(data) {
  playRingtone();

  if (Notification.permission === "granted") {
    new Notification("📞 Входящий звонок", {
      body: data.from,
      icon: "/icon.png"
    });
  }

  showCallUI(data);
}

// ------------------------------------------------------------
// 📞 ЗАВЕРШЕНИЕ ЗВОНКА
// ------------------------------------------------------------
function endCall() {
  stopRingtone();
  hideCallUI();
}

// ------------------------------------------------------------
// UI (заглушки если нет)
// ------------------------------------------------------------
function addMessage(msg, mine) {
  const div = document.createElement('div');
  div.textContent = (mine ? "Я: " : "Он: ") + msg.text;
  messagesContainer.appendChild(div);
}

function renderMessages(list) {
  messagesContainer.innerHTML = '';
  list.forEach(m => addMessage(m, m.to === currentContact));
}

function openChat(user) {
  currentContact = user;
}

function showCallUI() {}
function hideCallUI() {}