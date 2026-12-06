const CATEGORY_LABELS = {
  task: 'Công việc',
  event: 'Sự kiện',
  note: 'Ghi chú',
};

const RECURRENCE_LABELS = {
  none: '',
  daily: 'Lặp hằng ngày',
  weekly: 'Lặp hằng tuần',
  monthly: 'Lặp hằng tháng',
};

const MEDIA_TYPE_LABELS = {
  video: '🎬 Video',
  web: '🌐 Web',
  tool: '🛠️ Công cụ',
  doc: '📄 Tài liệu',
};

const LIFE_EVENT_LABELS = {
  birthday: '🎂 Sinh nhật',
  wedding: '💐 Hiếu hỉ / Cưới',
  funeral: '🕯️ Ma chay / Giỗ',
  anniversary: '🎉 Kỷ niệm',
};

const VAULT_CATEGORY_LABELS = {
  work: '💼 Công việc',
  finance: '🏦 Ngân hàng',
  social: '💬 Mạng xã hội',
  shopping: '🛒 Mua sắm',
  other: '📁 Khác',
};

const LOCAL_KEYS = {
  tasks: 'dn_tasks_v2',
  suppliers: 'dn_suppliers_v2',
  bookmarks: 'dn_bookmarks_v2',
  lifeEvents: 'dn_life_events_v2',
  vault: 'dn_vault_v2',
  vaultPin: 'dn_vault_pin_v2',
};

const state = {
  activeTab: 'entry',
  useLocalFallback: false,
  allTasks: [],
  suppliers: [],
  bookmarks: [],
  lifeEvents: [],
  vaultItems: [],
  vaultMeta: { has_pin: false, pin_hash: '', pin_hint: '' },
  unlockedPin: null,
  revealedVaultIds: new Set(),
  notifiedKeys: new Set(),
  overviewMonth: toLocalMonthStr(new Date()),
  calendarMonth: toLocalMonthStr(new Date()),
  selectedDate: toLocalDateStr(new Date()),
};

// ---------- Date & String Helpers ----------
function pad2(n) {
  return String(n).padStart(2, '0');
}

function toLocalDateStr(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function toLocalMonthStr(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

function addDaysStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return toLocalDateStr(dt);
}

function diffDays(fromDateStr, toDateStr) {
  const [y1, m1, d1] = fromDateStr.split('-').map(Number);
  const [y2, m2, d2] = toDateStr.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

function shiftMonth(monthStr, delta) {
  const [y, m] = monthStr.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return toLocalMonthStr(d);
}

function formatDateVN(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

function formatMonthVN(monthStr) {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return monthStr || '';
  const [y, m] = monthStr.split('-');
  return `Tháng ${Number(m)} / ${y}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'default') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3400);
}

async function copyToClipboard(text, label = 'Đã sao chép!') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label, 'success');
  } catch {
    showToast('Trình duyệt không cho phép sao chép tự động.', 'error');
  }
}

// ---------- Sorting & Deadline Helpers ----------
function effectiveTaskDate(task) {
  if (task.deadline_date && task.deadline_date < task.task_date) {
    return task.deadline_date;
  }
  return task.task_date;
}

function sortTasksSmart(tasks) {
  return [...tasks].sort((a, b) => {
    if (a.is_completed !== b.is_completed) return Number(a.is_completed) - Number(b.is_completed);
    // Priority tasks ALWAYS first
    if (a.is_priority !== b.is_priority) return Number(b.is_priority) - Number(a.is_priority);
    // Nearest date next
    const effA = effectiveTaskDate(a);
    const effB = effectiveTaskDate(b);
    if (effA !== effB) return effA.localeCompare(effB);
    const dlA = a.deadline_date || '9999-12-31';
    const dlB = b.deadline_date || '9999-12-31';
    if (dlA !== dlB) return dlA.localeCompare(dlB);
    if ((a.task_time || '') !== (b.task_time || '')) {
      return (a.task_time || '').localeCompare(b.task_time || '');
    }
    return Number(b.id) - Number(a.id);
  });
}

function getDeadlineBadgeInfo(task, todayStr) {
  if (task.is_completed) return null;
  const targetDate = task.deadline_date || task.task_date;
  const delta = diffDays(todayStr, targetDate);
  const prefix = task.deadline_date ? 'Deadline' : 'Ngày làm';

  if (delta < 0) {
    return { text: `⚠️ Quá hạn ${Math.abs(delta)} ngày`, cls: 'badge-danger-pulse' };
  }
  if (delta === 0) {
    return { text: `🔥 ${prefix} hôm nay!`, cls: 'badge-red' };
  }
  if (delta === 1) {
    return { text: `⏳ ${prefix} ngày mai`, cls: 'badge-amber' };
  }
  if (delta <= 3) {
    return { text: `⏳ Còn ${delta} ngày`, cls: 'badge-amber' };
  }
  return null;
}

// Next occurrence in days for a life_event
function getNextLifeEventInfo(ev, todayStr) {
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const [, em, ed] = ev.event_date.split('-').map(Number);

  if (!ev.recur_yearly) {
    const days = diffDays(todayStr, ev.event_date);
    return { nextDate: ev.event_date, daysLeft: days };
  }

  let candidate = `${ty}-${pad2(em)}-${pad2(ed)}`;
  if (candidate < todayStr) {
    candidate = `${ty + 1}-${pad2(em)}-${pad2(ed)}`;
  }
  return { nextDate: candidate, daysLeft: diffDays(todayStr, candidate) };
}

function lifeEventMatchesDate(ev, dateStr) {
  if (ev.recur_yearly) {
    return ev.event_date.slice(5) === dateStr.slice(5);
  }
  return ev.event_date === dateStr;
}

// ---------- Smart Quick-Add Parser ----------
function parseSmartQuickAdd(rawText) {
  const todayStr = toLocalDateStr(new Date());
  let text = rawText.trim();
  let isPriority = false;
  let taskDate = todayStr;
  let deadlineDate = '';
  let taskTime = '';
  let recurrence = 'none';

  // Priority detection
  if (/(^|\s)(!+|ưu tiên|khẩn cấp|gấp)(\s|$)/i.test(text)) {
    isPriority = true;
    text = text.replace(/(^|\s)(!+|ưu tiên|khẩn cấp|gấp)(?=\s|$)/gi, ' ');
  }

  // Recurrence detection
  if (/hằng ngày|mỗi ngày/i.test(text)) {
    recurrence = 'daily';
    text = text.replace(/hằng ngày|mỗi ngày/gi, ' ');
  } else if (/hằng tuần|mỗi tuần/i.test(text)) {
    recurrence = 'weekly';
    text = text.replace(/hằng tuần|mỗi tuần/gi, ' ');
  } else if (/hằng tháng|mỗi tháng/i.test(text)) {
    recurrence = 'monthly';
    text = text.replace(/hằng tháng|mỗi tháng/gi, ' ');
  }

  // Time detection: 14:30 or 9h30 or 14h
  const timeMatch = text.match(/\b([01]?\d|2[0-3])[:h]([0-5]\d)\b/i) || text.match(/\b([01]?\d|2[0-3])h\b/i);
  if (timeMatch) {
    const hh = pad2(Number(timeMatch[1]));
    const mm = timeMatch[2] ? pad2(Number(timeMatch[2])) : '00';
    taskTime = `${hh}:${mm}`;
    text = text.replace(timeMatch[0], ' ');
  }

  // Explicit deadline keyword
  const dlKeywordMatch = text.match(/(?:deadline|hạn(?:\s*chót)?)\s+(\d{1,2}\/\d{1,2}(?:\/\d{4})?|hôm nay|ngày mai|ngày kia)/i);
  if (dlKeywordMatch) {
    deadlineDate = parseVietnameseDateToken(dlKeywordMatch[1], todayStr);
    text = text.replace(dlKeywordMatch[0], ' ');
  }

  // Date tokens for task_date
  if (/ngày kia/i.test(text)) {
    taskDate = addDaysStr(todayStr, 2);
    text = text.replace(/ngày kia/gi, ' ');
  } else if (/ngày mai|mai\b/i.test(text)) {
    taskDate = addDaysStr(todayStr, 1);
    text = text.replace(/ngày mai|\bmai\b/gi, ' ');
  } else if (/hôm nay/i.test(text)) {
    taskDate = todayStr;
    text = text.replace(/hôm nay/gi, ' ');
  } else {
    const dateMatch = text.match(/\b(\d{1,2}\/\d{1,2}(?:\/\d{4})?)\b/);
    if (dateMatch) {
      taskDate = parseVietnameseDateToken(dateMatch[1], todayStr);
      text = text.replace(dateMatch[0], ' ');
    }
  }

  const title = text.replace(/\s+/g, ' ').trim();
  return {
    title,
    category: 'task',
    task_date: taskDate,
    deadline_date: deadlineDate,
    task_time: taskTime,
    recurrence,
    is_priority: isPriority,
    is_completed: false,
    description: '',
  };
}

function parseVietnameseDateToken(token, todayStr) {
  const lower = token.toLowerCase().trim();
  if (lower === 'hôm nay') return todayStr;
  if (lower === 'ngày mai') return addDaysStr(todayStr, 1);
  if (lower === 'ngày kia') return addDaysStr(todayStr, 2);
  const parts = lower.split('/').map(Number);
  if (parts.length >= 2) {
    const day = parts[0];
    const month = parts[1];
    const year = parts[2] || Number(todayStr.slice(0, 4));
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }
  return todayStr;
}

// ---------- Web Crypto Helpers for Password Vault ----------
function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveAesKey(pin, saltBytes) {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptSecret(plainText, pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(pin, salt);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plainText)
  );
  return `v1:${bytesToBase64(salt)}:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

async function decryptSecret(cipherText, pin) {
  if (!cipherText || !cipherText.startsWith('v1:')) return cipherText || '';
  const [, saltB64, ivB64, dataB64] = cipherText.split(':');
  const key = await deriveAesKey(pin, base64ToBytes(saltB64));
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
    key,
    base64ToBytes(dataB64)
  );
  return new TextDecoder().decode(plainBuf);
}

function generateStrongPassword(length = 14) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
  const arr = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(arr, (x) => chars[x % chars.length]).join('');
}

// ---------- Storage & API Layer ----------
function loadLS(key, fallback = []) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveLS(key, val) {
  localStorage.setItem(key, JSON.stringify(val));
}

async function detectBackend() {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) throw new Error('Health failed');
    const data = await res.json();
    if (!data.database_bound) throw new Error('D1 not bound');
    state.useLocalFallback = false;
  } catch {
    state.useLocalFallback = true;
  }
  updateStorageBadges();
}

function updateStorageBadges() {
  const d = document.getElementById('storageModeBadge');
  const m = document.getElementById('mobileStorageBadge');
  if (state.useLocalFallback) {
    d.textContent = 'Local Preview';
    d.classList.add('local');
    m.textContent = 'Local';
    m.classList.add('local');
  } else {
    d.textContent = 'Cloudflare D1';
    d.classList.remove('local');
    m.textContent = 'D1';
    m.classList.remove('local');
  }
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Lỗi kết nối máy chủ');
  return data;
}

// Tasks API
async function fetchAllData() {
  if (state.useLocalFallback) {
    state.allTasks = sortTasksSmart(loadLS(LOCAL_KEYS.tasks));
    state.suppliers = loadLS(LOCAL_KEYS.suppliers);
    state.bookmarks = loadLS(LOCAL_KEYS.bookmarks);
    state.lifeEvents = loadLS(LOCAL_KEYS.lifeEvents);
    state.vaultItems = loadLS(LOCAL_KEYS.vault);
    state.vaultMeta = loadLS(LOCAL_KEYS.vaultPin, { has_pin: false, pin_hash: '', pin_hint: '' });
    return;
  }

  const [tRes, sRes, bRes, lRes, pRes, vRes] = await Promise.all([
    apiJson('/api/tasks', { cache: 'no-store' }),
    apiJson('/api/suppliers', { cache: 'no-store' }),
    apiJson('/api/bookmarks', { cache: 'no-store' }),
    apiJson('/api/life-events', { cache: 'no-store' }),
    apiJson('/api/vault/pin', { cache: 'no-store' }),
    apiJson('/api/vault', { cache: 'no-store' }),
  ]);

  state.allTasks = sortTasksSmart(tRes.tasks || []);
  state.suppliers = sRes.suppliers || [];
  state.bookmarks = bRes.bookmarks || [];
  state.lifeEvents = lRes.life_events || [];
  state.vaultMeta = pRes;
  state.vaultItems = vRes.items || [];
}

async function createTask(payload) {
  if (state.useLocalFallback) {
    const tasks = loadLS(LOCAL_KEYS.tasks);
    const id = tasks.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;
    const item = {
      id,
      ...payload,
      completed_at: payload.is_completed ? new Date().toISOString() : '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    tasks.push(item);
    saveLS(LOCAL_KEYS.tasks, tasks);
    return item;
  }
  const data = await apiJson('/api/tasks', { method: 'POST', body: JSON.stringify(payload) });
  return data.task;
}

async function updateTask(id, payload) {
  if (state.useLocalFallback) {
    const tasks = loadLS(LOCAL_KEYS.tasks);
    const idx = tasks.findIndex((t) => Number(t.id) === Number(id));
    if (idx === -1) throw new Error('Không tìm thấy công việc');
    const prev = tasks[idx];
    const updated = {
      ...prev,
      ...payload,
      completed_at:
        payload.is_completed !== undefined
          ? payload.is_completed
            ? new Date().toISOString()
            : ''
          : prev.completed_at,
      updated_at: new Date().toISOString(),
    };
    tasks[idx] = updated;
    if (
      payload.is_completed === true &&
      !prev.is_completed &&
      prev.recurrence &&
      prev.recurrence !== 'none'
    ) {
      const nextId = tasks.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;
      const offset = prev.recurrence === 'daily' ? 1 : prev.recurrence === 'weekly' ? 7 : 30;
      tasks.push({
        ...prev,
        id: nextId,
        task_date: addDaysStr(prev.task_date, offset),
        deadline_date: prev.deadline_date ? addDaysStr(prev.deadline_date, offset) : '',
        is_completed: false,
        completed_at: '',
      });
    }
    saveLS(LOCAL_KEYS.tasks, tasks);
    return { task: updated };
  }
  return await apiJson(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
}

async function deleteTask(id) {
  if (state.useLocalFallback) {
    saveLS(LOCAL_KEYS.tasks, loadLS(LOCAL_KEYS.tasks).filter((t) => Number(t.id) !== Number(id)));
    return;
  }
  await apiJson(`/api/tasks/${id}`, { method: 'DELETE' });
}

async function rescheduleOverdueTasks() {
  const today = toLocalDateStr(new Date());
  if (state.useLocalFallback) {
    let count = 0;
    const tasks = loadLS(LOCAL_KEYS.tasks).map((t) => {
      if (!t.is_completed && (t.task_date < today || (t.deadline_date && t.deadline_date < today))) {
        count++;
        return {
          ...t,
          task_date: today,
          deadline_date: t.deadline_date && t.deadline_date < today ? today : t.deadline_date,
        };
      }
      return t;
    });
    saveLS(LOCAL_KEYS.tasks, tasks);
    return { updated: count };
  }
  return await apiJson('/api/tasks/reschedule-overdue', {
    method: 'POST',
    body: JSON.stringify({ today }),
  });
}

// Generic Local/API CRUD for Suppliers, Bookmarks, LifeEvents
async function saveModuleItem(endpoint, lsKey, editId, payload) {
  if (state.useLocalFallback) {
    const items = loadLS(lsKey);
    if (editId) {
      const idx = items.findIndex((x) => Number(x.id) === Number(editId));
      if (idx !== -1) items[idx] = { ...items[idx], ...payload, updated_at: new Date().toISOString() };
    } else {
      const id = items.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;
      items.push({ id, ...payload, created_at: new Date().toISOString() });
    }
    saveLS(lsKey, items);
    return;
  }
  if (editId) {
    await apiJson(`${endpoint}/${editId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  } else {
    await apiJson(endpoint, { method: 'POST', body: JSON.stringify(payload) });
  }
}

async function deleteModuleItem(endpoint, lsKey, id) {
  if (state.useLocalFallback) {
    saveLS(lsKey, loadLS(lsKey).filter((x) => Number(x.id) !== Number(id)));
    return;
  }
  await apiJson(`${endpoint}/${id}`, { method: 'DELETE' });
}

// ---------- Refresh & Render All ----------
async function refreshAll() {
  try {
    await fetchAllData();
    renderAll();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderAll() {
  renderSmartReminderSystem();
  renderSidebarStats();
  renderMustNotForgetList();
  renderTrackingKanban();
  renderMonthlyOverview();
  renderCalendar();
  renderSuppliers();
  renderBookmarks();
  renderLifeEvents();
  renderVault();
}

// ---------- Smart Anti-Forgetfulness System ----------
function computeUrgentItems() {
  const todayStr = toLocalDateStr(new Date());
  const pending = state.allTasks.filter((t) => !t.is_completed);

  const overdue = pending.filter((t) => {
    const eff = t.deadline_date || t.task_date;
    return eff < todayStr;
  });

  const dueTodayOrTomorrow = pending.filter((t) => {
    const eff = t.deadline_date || t.task_date;
    return eff === todayStr || eff === addDaysStr(todayStr, 1);
  });

  const priorityPending = pending.filter((t) => t.is_priority);

  const upcomingLife = state.lifeEvents
    .map((ev) => ({ ev, ...getNextLifeEventInfo(ev, todayStr) }))
    .filter((x) => x.daysLeft >= 0 && x.daysLeft <= 7)
    .sort((a, b) => a.daysLeft - b.daysLeft);

  return { overdue, dueTodayOrTomorrow, priorityPending, upcomingLife, todayStr };
}

function renderSmartReminderSystem() {
  const { overdue, dueTodayOrTomorrow, upcomingLife } = computeUrgentItems();
  const urgentCount = overdue.length + dueTodayOrTomorrow.length + upcomingLife.length;
  document.title = urgentCount ? '(' + urgentCount + ') Daily Note Pro' : 'Daily Note Pro';
  for (const id of ['rescheduleOverdueBtn', 'todayRescheduleBtn']) {
    document.getElementById(id).classList.toggle('hidden', overdue.length === 0);
  }
}

function renderSidebarStats() {
  const todayStr = toLocalDateStr(new Date());
  const currentMonth = toLocalMonthStr(new Date());

  document.getElementById('todayDate').textContent = new Intl.DateTimeFormat('vi-VN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  const totalPending = state.allTasks.filter((t) => !t.is_completed).length;
  const monthPriorityPending = state.allTasks.filter(
    (t) => t.task_date.startsWith(currentMonth) && t.is_priority && !t.is_completed
  ).length;
  const upcomingLife = state.lifeEvents.filter((ev) => {
    const d = getNextLifeEventInfo(ev, todayStr).daysLeft;
    return d >= 0 && d <= 7;
  }).length;

  for (const [id, count] of [
    ['navPendingCount', totalPending],
    ['navPriorityCount', monthPriorityPending],
    ['navUpcomingLifeCount', upcomingLife],
  ]) {
    const badge = document.getElementById(id);
    badge.textContent = String(count);
    badge.hidden = count === 0;
  }
}

// ---------- Task Card Renderer ----------
function buildTaskCardHtml(task, { compact = false } = {}) {
  const todayStr = toLocalDateStr(new Date());
  const deadlineBadge = getDeadlineBadgeInfo(task, todayStr);
  const priorityBadge = task.is_priority ? '<span class="badge badge-red">Ưu tiên</span>' : '';
  const categoryBadge = `<span class="badge badge-blue">${escapeHtml(
    CATEGORY_LABELS[task.category] || 'Công việc'
  )}</span>`;
  const recurBadge =
    task.recurrence && task.recurrence !== 'none'
      ? `<span class="badge">🔁 ${escapeHtml(RECURRENCE_LABELS[task.recurrence] || '')}</span>`
      : '';
  const timeText = task.task_time ? ` • ⏰ ${escapeHtml(task.task_time)}` : '';
  const deadlineText = task.deadline_date
    ? ` • <span class="deadline-chip">Hạn: ${formatDateVN(task.deadline_date)}</span>`
    : '';
  const titleClass = task.is_priority ? 'task-title priority-text' : 'task-title';

  return `
    <div class="task-item ${task.is_priority ? 'is-priority' : ''} ${
    task.is_completed ? 'is-completed' : ''
  }" data-id="${task.id}">
      <input
        type="checkbox"
        class="task-check"
        data-action="toggle"
        data-id="${task.id}"
        ${task.is_completed ? 'checked' : ''}
        aria-label="${task.is_completed ? 'Chuyển lại cần làm' : 'Đánh dấu hoàn thành'}: ${escapeHtml(task.title)}"
      />
      <div class="task-body">
        <div class="task-top">
          <span class="${titleClass}">${escapeHtml(task.title)}</span>
          ${priorityBadge}
          ${deadlineBadge ? `<span class="badge ${deadlineBadge.cls}">${deadlineBadge.text}</span>` : ''}
          ${categoryBadge}
          ${recurBadge}
        </div>
        ${
          !compact && task.description
            ? `<p class="task-desc">${escapeHtml(task.description)}</p>`
            : ''
        }
        <div class="task-meta">
          <span>📅 ${formatDateVN(task.task_date)}${timeText}${deadlineText}</span>
          ${task.is_completed ? '<span class="badge badge-green">Đã hoàn thành</span>' : ''}
        </div>
      </div>
      <div class="task-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-action="edit" data-id="${task.id}">
          Sửa
        </button>
        <button type="button" class="btn btn-danger-ghost" data-action="delete" data-id="${task.id}">
          Xóa
        </button>
      </div>
    </div>
  `;
}

function renderMustNotForgetList() {
  const container = document.getElementById('mustNotForgetList');
  const { overdue, dueTodayOrTomorrow, priorityPending, upcomingLife } = computeUrgentItems();

  const seen = new Set();
  const topTasks = [];
  for (const t of [...overdue, ...priorityPending, ...dueTodayOrTomorrow]) {
    if (!seen.has(t.id)) {
      seen.add(t.id);
      topTasks.push(t);
    }
  }
  const sortedTop = sortTasksSmart(topTasks).slice(0, 6);

  const lifeHtml = upcomingLife
    .slice(0, 3)
    .map(({ ev, daysLeft }) => {
      const badge = daysLeft === 0 ? 'Hôm nay!' : `Còn ${daysLeft} ngày`;
      return `
        <div class="task-item life-mini-item">
          <div class="task-body">
            <div class="task-top">
              <span class="task-title">${escapeHtml(LIFE_EVENT_LABELS[ev.event_type] || '')}: ${escapeHtml(
        ev.person_name
      )}</span>
              <span class="badge badge-amber">${badge}</span>
            </div>
            ${ev.gift_note ? `<div class="task-meta">🎁 ${escapeHtml(ev.gift_note)}</div>` : ''}
          </div>
        </div>
      `;
    })
    .join('');

  if (sortedTop.length === 0 && !lifeHtml) {
    container.innerHTML =
      '<div class="empty-state-sm">Chưa có việc cần chú ý. Bạn có thể thêm việc ở trên.</div>';
    return;
  }

  container.innerHTML =
    lifeHtml + sortedTop.map((t) => buildTaskCardHtml(t, { compact: true })).join('');
}

// ---------- TAB 2: KANBAN TRACKING BOARD ----------
function renderTrackingKanban() {
  const pendingCol = document.getElementById('pendingTasksColumn');
  const completedCol = document.getElementById('completedTasksColumn');

  const search = document.getElementById('listSearch').value.trim().toLowerCase();
  const dateFilter = document.getElementById('listDateFilter').value;
  const categoryFilter = document.getElementById('listCategoryFilter').value;
  const priorityOnly = document.getElementById('listPriorityOnly').checked;

  const filtered = state.allTasks.filter((t) => {
    if (dateFilter && t.task_date !== dateFilter && t.deadline_date !== dateFilter) return false;
    if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
    if (priorityOnly && !t.is_priority) return false;
    if (search) {
      const hay = `${t.title} ${t.description}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  // Sort strictly: Priority first -> nearest date next
  const pending = sortTasksSmart(filtered.filter((t) => !t.is_completed));
  const completed = [...filtered.filter((t) => t.is_completed)].sort((a, b) =>
    (b.completed_at || b.updated_at || '').localeCompare(a.completed_at || a.updated_at || '')
  );

  document.getElementById('pendingColumnCount').textContent = String(pending.length);
  document.getElementById('completedColumnCount').textContent = String(completed.length);
  document.getElementById('pendingSwitchCount').textContent = String(pending.length);
  document.getElementById('completedSwitchCount').textContent = String(completed.length);

  pendingCol.innerHTML =
    pending.length === 0
      ? '<div class="empty-state">Không có công việc cần làm trong bộ lọc này.</div>'
      : pending.map((t) => buildTaskCardHtml(t)).join('');

  completedCol.innerHTML =
    completed.length === 0
      ? '<div class="empty-state-sm">Chưa có công việc đã xong trong bộ lọc này.</div>'
      : completed.map((t) => buildTaskCardHtml(t)).join('');
}

// ---------- TAB 3: MONTHLY OVERVIEW ----------
function renderMonthlyOverview() {
  const month = state.overviewMonth;
  document.getElementById('overviewMonthPicker').value = month;
  document.getElementById('overviewMonthLabel').textContent = formatMonthVN(month);

  const monthTasks = sortTasksSmart(
    state.allTasks.filter(
      (t) => t.task_date.startsWith(`${month}-`) || (t.deadline_date && t.deadline_date.startsWith(`${month}-`))
    )
  );
  const total = monthTasks.length;
  const completed = monthTasks.filter((t) => t.is_completed).length;
  const pending = total - completed;
  const priorityTasks = monthTasks.filter((t) => t.is_priority);

  document.getElementById('statTotal').textContent = String(total);
  document.getElementById('statCompleted').textContent = String(completed);
  document.getElementById('statPending').textContent = String(pending);
  document.getElementById('statPriority').textContent = String(priorityTasks.length);

  const pct = total === 0 ? 0 : Math.round((completed / total) * 100);
  document.getElementById('overviewProgressPercent').textContent = `${pct}%`;
  document.getElementById('overviewProgressBar').style.width = `${pct}%`;

  document.getElementById('overviewPriorityBadge').textContent = `${priorityTasks.length} mục`;

  document.getElementById('overviewPriorityList').innerHTML =
    priorityTasks.length === 0
      ? '<div class="empty-state-sm">Không có công việc ưu tiên nào trong tháng này.</div>'
      : priorityTasks.map((t) => buildTaskCardHtml(t)).join('');

  document.getElementById('overviewAllList').innerHTML =
    monthTasks.length === 0
      ? '<div class="empty-state-sm">Chưa có công việc hoặc sự kiện nào trong tháng này.</div>'
      : monthTasks.map((t) => buildTaskCardHtml(t)).join('');
}

// ---------- TAB 4: MONTHLY CALENDAR ----------
function renderCalendar() {
  const month = state.calendarMonth;
  document.getElementById('calMonthPicker').value = month;
  document.getElementById('calendarMonthTitle').textContent = formatMonthVN(month);

  const [year, mon] = month.split('-').map(Number);
  const firstDay = new Date(year, mon - 1, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const gridStart = new Date(year, mon - 1, 1 - startOffset);

  const todayStr = toLocalDateStr(new Date());
  const tasksByDate = new Map();
  for (const t of state.allTasks) {
    if (!tasksByDate.has(t.task_date)) tasksByDate.set(t.task_date, []);
    tasksByDate.get(t.task_date).push(t);
    if (t.deadline_date && t.deadline_date !== t.task_date) {
      if (!tasksByDate.has(t.deadline_date)) tasksByDate.set(t.deadline_date, []);
      tasksByDate.get(t.deadline_date).push({ ...t, _isDeadlineMarker: true });
    }
  }

  const cells = [];
  for (let i = 0; i < 42; i++) {
    const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    const dateStr = toLocalDateStr(cellDate);
    const isCurrentMonth = cellDate.getMonth() === mon - 1;
    const isToday = dateStr === todayStr;
    const isSelected = dateStr === state.selectedDate;

    const dayTasks = sortTasksSmart(tasksByDate.get(dateStr) || []);
    const dayLifeEvents = state.lifeEvents.filter((ev) => lifeEventMatchesDate(ev, dateStr));

    const combinedPills = [];
    for (const ev of dayLifeEvents) {
      const icon = ev.event_type === 'birthday' ? '🎂' : ev.event_type === 'wedding' ? '💐' : ev.event_type === 'funeral' ? '🕯️' : '🎉';
      combinedPills.push(
        `<div class="calendar-pill life-pill" title="${escapeHtml(ev.person_name)}">${icon} ${escapeHtml(ev.person_name)}</div>`
      );
    }
    for (const t of dayTasks) {
      const cls = t.is_completed
        ? 'calendar-pill completed'
        : t.is_priority
        ? 'calendar-pill priority'
        : 'calendar-pill';
      const prefix = t._isDeadlineMarker ? '⏰Hạn: ' : t.task_time ? `${t.task_time} ` : '';
      combinedPills.push(
        `<div class="${cls}" title="${escapeHtml(t.title)}">${escapeHtml(prefix + t.title)}</div>`
      );
    }

    const totalItems = dayTasks.length + dayLifeEvents.length;
    const previewLimit = 5;
    const visiblePills = combinedPills.slice(0, previewLimit).join('');
    const extraCount = combinedPills.length - previewLimit;

    const markers = [
      dayTasks.some((task) => task.is_priority && !task.is_completed) && 'red',
      dayTasks.some((task) => !task.is_priority && !task.is_completed) && 'blue',
      dayLifeEvents.length && 'amber',
      dayTasks.some((task) => task.is_completed) && 'green',
    ].filter(Boolean).map((color) => '<span class="dot dot-' + color + '"></span>').join('');

    cells.push(`
      <button
        type="button"
        class="calendar-cell ${isCurrentMonth ? '' : 'other-month'} ${isToday ? 'is-today' : ''} ${
      isSelected ? 'is-selected' : ''
    }"
        data-date="${dateStr}"
        aria-label="${formatDateVN(dateStr)}, ${totalItems} mục"
        aria-haspopup="dialog"
        ${isToday ? 'aria-current="date"' : ''}
      >
        <div class="cell-header">
          <span class="cell-day-num">${cellDate.getDate()}</span>
          ${totalItems > 0 ? `<span class="cell-count">${totalItems} mục</span>` : ''}
        </div>
        <span class="cell-markers" aria-hidden="true">${markers}</span>
        <div class="cell-items">
          ${visiblePills}
          ${extraCount > 0 ? `<div class="cell-more">+${extraCount} mục khác</div>` : ''}
        </div>
      </button>
    `);
  }

  document.getElementById('calendarGrid').innerHTML = cells.join('');
  renderSelectedDayDetail();
}

function renderSelectedDayDetail() {
  const dateStr = state.selectedDate;
  document.getElementById('selectedDayTitle').textContent = `Ngày ${formatDateVN(dateStr)}`;

  const dayTasks = sortTasksSmart(
    state.allTasks.filter((t) => t.task_date === dateStr || t.deadline_date === dateStr)
  );
  const dayLifeEvents = state.lifeEvents.filter((ev) => lifeEventMatchesDate(ev, dateStr));
  const container = document.getElementById('selectedDayList');

  if (dayTasks.length === 0 && dayLifeEvents.length === 0) {
    container.innerHTML =
      '<div class="empty-state-sm">Không có công việc hoặc sự kiện nào trong ngày này.</div>';
    return;
  }

  const lifeHtml = dayLifeEvents
    .map(
      (ev) => `
      <div class="task-item life-mini-item">
        <div class="task-body">
          <div class="task-top">
            <span class="task-title">${escapeHtml(LIFE_EVENT_LABELS[ev.event_type] || '')}: ${escapeHtml(
        ev.person_name
      )}</span>
          </div>
          ${ev.gift_note ? `<p class="task-desc">🎁 ${escapeHtml(ev.gift_note)}</p>` : ''}
          ${ev.notes ? `<p class="task-desc">${escapeHtml(ev.notes)}</p>` : ''}
        </div>
      </div>
    `
    )
    .join('');

  container.innerHTML = lifeHtml + dayTasks.map((t) => buildTaskCardHtml(t)).join('');
}

// ---------- TAB 5: SUPPLIERS ----------
function renderSuppliers() {
  const container = document.getElementById('suppliersList');
  const q = document.getElementById('supplierSearch').value.trim().toLowerCase();

  const list = state.suppliers.filter((s) => {
    if (!q) return true;
    const hay = `${s.name} ${s.category} ${s.contact_person} ${s.phone} ${s.notes}`.toLowerCase();
    return hay.includes(q);
  });

  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state-sm">Không tìm thấy nhà cung cấp nào.</div>';
    return;
  }

  container.innerHTML = list
    .map(
      (s) => `
      <div class="info-card ${s.is_favorite ? 'is-fav' : ''}">
        <div class="info-card-header">
          <div>
            <h4>${s.is_favorite ? '⭐ ' : ''}${escapeHtml(s.name)}</h4>
            ${s.category ? `<span class="badge badge-blue">${escapeHtml(s.category)}</span>` : ''}
          </div>
          <div class="task-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-sup-edit="${s.id}">Sửa</button>
            <button type="button" class="btn btn-danger-ghost" data-sup-del="${s.id}">Xóa</button>
          </div>
        </div>
        <div class="info-meta">
          ${s.contact_person ? `<div>👤 Liên hệ: <strong>${escapeHtml(s.contact_person)}</strong></div>` : ''}
          ${s.phone ? `<div>📞 SĐT: <a href="tel:${escapeHtml(s.phone)}">${escapeHtml(s.phone)}</a></div>` : ''}
          ${s.email ? `<div>✉️ Email: <a href="mailto:${escapeHtml(s.email)}">${escapeHtml(s.email)}</a></div>` : ''}
          ${s.website ? `<div>🌐 Web: <a href="${escapeHtml(s.website)}" target="_blank" rel="noopener">${escapeHtml(s.website)}</a></div>` : ''}
          ${s.address ? `<div>📍 Đ/c: ${escapeHtml(s.address)}</div>` : ''}
        </div>
        ${s.notes ? `<div class="info-notes">${escapeHtml(s.notes)}</div>` : ''}
      </div>
    `
    )
    .join('');
}

// ---------- TAB 6: BOOKMARKS ----------
function renderBookmarks() {
  const container = document.getElementById('bookmarksList');
  const q = document.getElementById('bookmarkSearch').value.trim().toLowerCase();
  const type = document.getElementById('bookmarkTypeFilter').value;

  const list = state.bookmarks.filter((b) => {
    if (type !== 'all' && b.media_type !== type) return false;
    if (!q) return true;
    const hay = `${b.title} ${b.topic} ${b.url} ${b.notes}`.toLowerCase();
    return hay.includes(q);
  });

  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state-sm">Chưa có liên kết nào phù hợp.</div>';
    return;
  }

  container.innerHTML = list
    .map(
      (b) => `
      <div class="info-card ${b.is_favorite ? 'is-fav' : ''}">
        <div class="info-card-header">
          <div>
            <h4>${b.is_favorite ? '⭐ ' : ''}${escapeHtml(b.title)}</h4>
            <div class="badge-row">
              <span class="badge badge-blue">${escapeHtml(MEDIA_TYPE_LABELS[b.media_type] || b.media_type)}</span>
              ${b.topic ? `<span class="badge">${escapeHtml(b.topic)}</span>` : ''}
            </div>
          </div>
          <div class="task-actions">
            <a class="btn btn-primary btn-sm" href="${escapeHtml(b.url)}" target="_blank" rel="noopener">Mở link ↗</a>
            <button type="button" class="btn btn-outline btn-sm" data-bm-copy="${escapeHtml(b.url)}">Copy</button>
            <button type="button" class="btn btn-ghost btn-sm" data-bm-edit="${b.id}">Sửa</button>
            <button type="button" class="btn btn-danger-ghost" data-bm-del="${b.id}">Xóa</button>
          </div>
        </div>
        <div class="url-preview">${escapeHtml(b.url)}</div>
        ${b.notes ? `<div class="info-notes">${escapeHtml(b.notes)}</div>` : ''}
      </div>
    `
    )
    .join('');
}

// ---------- TAB 7: LIFE EVENTS ----------
function renderLifeEvents() {
  const container = document.getElementById('lifeEventsList');
  const todayStr = toLocalDateStr(new Date());
  const type = document.getElementById('lifeTypeFilter').value;
  const q = document.getElementById('lifeSearch').value.trim().toLowerCase();

  const enriched = state.lifeEvents
    .map((ev) => ({ ev, ...getNextLifeEventInfo(ev, todayStr) }))
    .filter(({ ev }) => {
      if (type !== 'all' && ev.event_type !== type) return false;
      if (!q) return true;
      return `${ev.person_name} ${ev.gift_note} ${ev.notes}`.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      const da = a.daysLeft < 0 ? 99999 : a.daysLeft;
      const db = b.daysLeft < 0 ? 99999 : b.daysLeft;
      return da - db;
    });

  if (enriched.length === 0) {
    container.innerHTML = '<div class="empty-state-sm">Chưa có sự kiện sinh nhật, hiếu hỉ hay ma chay nào.</div>';
    return;
  }

  container.innerHTML = enriched
    .map(({ ev, nextDate, daysLeft }) => {
      let countdownBadge = '';
      if (daysLeft === 0) countdownBadge = '<span class="badge badge-danger-pulse">🔥 HÔM NAY!</span>';
      else if (daysLeft > 0 && daysLeft <= 7) countdownBadge = `<span class="badge badge-red">⏳ Còn ${daysLeft} ngày</span>`;
      else if (daysLeft > 7) countdownBadge = `<span class="badge">Còn ${daysLeft} ngày</span>`;
      else countdownBadge = '<span class="badge">Đã qua</span>';

      return `
        <div class="info-card ${daysLeft >= 0 && daysLeft <= 7 ? 'is-urgent-life' : ''}">
          <div class="info-card-header">
            <div>
              <h4>${escapeHtml(ev.person_name)}</h4>
              <div class="badge-row">
                <span class="badge badge-amber">${escapeHtml(LIFE_EVENT_LABELS[ev.event_type] || ev.event_type)}</span>
                ${countdownBadge}
                <span class="badge">${ev.calendar_type === 'lunar' ? '🌙 Âm lịch' : '☀️ Dương lịch'}</span>
                ${ev.recur_yearly ? '<span class="badge">🔁 Hằng năm</span>' : ''}
              </div>
            </div>
            <div class="task-actions">
              <button type="button" class="btn btn-outline btn-sm" data-life-remind="${ev.id}" data-next-date="${nextDate}">
                + Tạo việc nhắc
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-life-edit="${ev.id}">Sửa</button>
              <button type="button" class="btn btn-danger-ghost" data-life-del="${ev.id}">Xóa</button>
            </div>
          </div>
          <div class="info-meta">
            <div>📅 Ngày gốc: <strong>${formatDateVN(ev.event_date)}</strong> (Kỳ tới: ${formatDateVN(nextDate)})</div>
            ${ev.phone ? `<div>📞 SĐT: <a href="tel:${escapeHtml(ev.phone)}">${escapeHtml(ev.phone)}</a></div>` : ''}
            ${ev.gift_note ? `<div>🎁 Quà / Mừng / Phúng: <strong>${escapeHtml(ev.gift_note)}</strong></div>` : ''}
          </div>
          ${ev.notes ? `<div class="info-notes">${escapeHtml(ev.notes)}</div>` : ''}
        </div>
      `;
    })
    .join('');
}

// ---------- TAB 8: PASSWORD VAULT ----------
function renderVault() {
  const lockScreen = document.getElementById('vaultLockScreen');
  const workspace = document.getElementById('vaultWorkspace');
  const headerActions = document.getElementById('vaultHeaderActions');
  const lockTitle = document.getElementById('vaultLockTitle');
  const lockDesc = document.getElementById('vaultLockDesc');
  const hintGroup = document.getElementById('vaultPinHintGroup');
  const existingHint = document.getElementById('vaultExistingHint');
  const unlockBtn = document.getElementById('vaultUnlockSubmitBtn');

  if (!state.unlockedPin) {
    lockScreen.classList.remove('hidden');
    workspace.classList.add('hidden');
    headerActions.classList.add('hidden');
    document.getElementById('vaultItemsList').replaceChildren();

    if (!state.vaultMeta.has_pin) {
      lockTitle.textContent = 'Thiết lập Mã PIN bảo vệ Kho Mật Khẩu';
      lockDesc.textContent =
        'Lần đầu sử dụng: hãy đặt Mã PIN chính để mã hóa AES-GCM toàn bộ mật khẩu trước khi lưu lên Cloudflare D1.';
      hintGroup.classList.remove('hidden');
      existingHint.classList.add('hidden');
      unlockBtn.textContent = 'Tạo Mã PIN & Mở khóa';
    } else {
      lockTitle.textContent = 'Kho Mật Khẩu Đang Khóa';
      lockDesc.textContent = 'Nhập Mã PIN chính của bạn để giải mã và xem danh sách tài khoản.';
      hintGroup.classList.add('hidden');
      if (state.vaultMeta.pin_hint) {
        existingHint.textContent = `💡 Gợi ý PIN: ${state.vaultMeta.pin_hint}`;
        existingHint.classList.remove('hidden');
      } else {
        existingHint.classList.add('hidden');
      }
      unlockBtn.textContent = 'Mở khóa Kho mật khẩu';
    }
    return;
  }

  lockScreen.classList.add('hidden');
  workspace.classList.remove('hidden');
  headerActions.classList.remove('hidden');
  renderVaultItems();
}

let vaultRenderVersion = 0;

async function renderVaultItems() {
  const version = ++vaultRenderVersion;
  const pin = state.unlockedPin;
  if (!pin) return;
  const container = document.getElementById('vaultItemsList');
  const q = document.getElementById('vaultSearch').value.trim().toLowerCase();

  const filtered = state.vaultItems.filter((item) => {
    if (!q) return true;
    return `${item.app_name} ${item.username} ${item.notes}`.toLowerCase().includes(q);
  });

  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty-state-sm">Chưa có tài khoản nào được lưu.</div>';
    return;
  }

  const cards = await Promise.all(
    filtered.map(async (item) => {
      const isRevealed = state.revealedVaultIds.has(item.id);
      let displayPwd = '••••••••••••';
      if (isRevealed) {
        try {
          displayPwd = await decryptSecret(item.password_enc, pin);
        } catch {
          displayPwd = '[Lỗi giải mã — sai PIN]';
        }
      }

      return `
        <div class="info-card">
          <div class="info-card-header">
            <div>
              <h4>${escapeHtml(item.app_name)}</h4>
              <span class="badge badge-blue">${escapeHtml(VAULT_CATEGORY_LABELS[item.category] || 'Khác')}</span>
            </div>
            <div class="task-actions">
              <button type="button" class="btn btn-ghost btn-sm" data-vault-edit="${item.id}">Sửa</button>
              <button type="button" class="btn btn-danger-ghost" data-vault-del="${item.id}">Xóa</button>
            </div>
          </div>
          <div class="vault-creds">
            <div class="cred-row">
              <span>Tài khoản:</span>
              <code>${escapeHtml(item.username || '(trống)')}</code>
              ${
                item.username
                  ? `<button type="button" class="btn btn-outline btn-xs" data-vault-copy-user="${escapeHtml(item.username)}">Copy</button>`
                  : ''
              }
            </div>
            <div class="cred-row">
              <span>Mật khẩu:</span>
              <code class="pwd-code">${escapeHtml(displayPwd)}</code>
              <button type="button" class="btn btn-outline btn-xs" data-vault-toggle="${item.id}">
                ${isRevealed ? 'Ẩn' : 'Hiện'}
              </button>
              <button type="button" class="btn btn-primary btn-xs" data-vault-copy-pwd="${item.id}">
                Copy MK
              </button>
            </div>
            ${
              item.url
                ? `<div class="cred-row"><span>Link:</span> <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.url)}</a></div>`
                : ''
            }
          </div>
          ${item.notes ? `<div class="info-notes">${escapeHtml(item.notes)}</div>` : ''}
        </div>
      `;
    })
  );

  if (version === vaultRenderVersion && state.unlockedPin === pin) {
    container.innerHTML = cards.join('');
  }
}

// ---------- Browser Notifications Engine ----------
function checkDueNotifications() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const now = new Date();
  const todayStr = toLocalDateStr(now);
  const hhmm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;

  for (const t of state.allTasks) {
    if (t.is_completed) continue;
    if (t.task_date === todayStr && t.task_time && t.task_time === hhmm) {
      const key = `task-${t.id}-${todayStr}-${hhmm}`;
      if (!state.notifiedKeys.has(key)) {
        state.notifiedKeys.add(key);
        new Notification(t.is_priority ? `🔴 ƯU TIÊN: ${t.title}` : `⏰ Nhắc việc: ${t.title}`, {
          body: t.description || `Đến giờ thực hiện (${t.task_time})`,
        });
      }
    }
  }
}

async function enableBrowserNotifications() {
  if (!('Notification' in window)) {
    showToast('Trình duyệt này không hỗ trợ thông báo.', 'error');
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm === 'granted') {
    const { overdue, dueTodayOrTomorrow, upcomingLife } = computeUrgentItems();
    new Notification('✅ Đã bật nhắc nhở thông minh Daily Note', {
      body: `Hiện có ${overdue.length} việc quá hạn, ${dueTodayOrTomorrow.length} việc hôm nay/mai, ${upcomingLife.length} dịp sinh nhật/hiếu hỉ sắp tới.`,
    });
    document.getElementById('enableNotifyBtn').textContent = '🔔 Đang bật nhắc giờ';
    showToast('Đã bật thông báo trình duyệt!', 'success');
  } else {
    showToast('Bạn đã từ chối quyền thông báo.', 'error');
  }
}

// ---------- Navigation & CSV Export ----------
const mobileLayout = window.matchMedia('(max-width: 820px)');

function setMenuOpen(open) {
  const sidebar = document.getElementById('sidebar');
  const trigger = document.getElementById('mobileMenuBtn');
  sidebar.classList.toggle('open', open);
  sidebar.inert = mobileLayout.matches && !open;
  document.getElementById('sidebarOverlay').classList.toggle('open', open);
  document.getElementById('mainContent').inert = open;
  trigger.setAttribute('aria-expanded', String(open));
  trigger.setAttribute('aria-label', open ? 'Đóng menu' : 'Mở menu');
}

function closeMenu() {
  setMenuOpen(false);
  document.getElementById('mobileMenuBtn').focus();
}

function setFormOpen(id, open, moveFocus = true) {
  const form = document.getElementById(id);
  const trigger = document.querySelector('[data-form-toggle="' + id + '"]');
  form.classList.toggle('hidden', !open);
  trigger.setAttribute('aria-expanded', String(open));
  if (!moveFocus) return;
  const target = open ? form.querySelector('input:not([type="hidden"]), textarea') : trigger;
  target.focus();
}

function switchTab(tabName, moveFocus = true) {
  const activePanel = document.getElementById('tab-' + tabName);
  if (!activePanel) return;
  state.activeTab = tabName;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel === activePanel);
  });
  setMenuOpen(false);
  const heading = activePanel.querySelector('h2');
  document.querySelector('.mobile-title').textContent = heading.textContent;
  window.scrollTo(0, 0);
  if (moveFocus) heading.focus({ preventScroll: true });
}

function exportMonthCsv() {
  const month = state.overviewMonth;
  const rows = sortTasksSmart(
    state.allTasks.filter((t) => t.task_date.startsWith(`${month}-`) || (t.deadline_date && t.deadline_date.startsWith(`${month}-`)))
  );
  if (rows.length === 0) {
    showToast('Không có dữ liệu trong tháng để xuất.', 'error');
    return;
  }
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = ['Tiêu đề', 'Loại', 'Ngày làm', 'Deadline', 'Giờ', 'Ưu tiên', 'Trạng thái', 'Ghi chú'];
  const lines = [
    header.map(esc).join(','),
    ...rows.map((t) =>
      [
        t.title,
        CATEGORY_LABELS[t.category] || t.category,
        t.task_date,
        t.deadline_date || '',
        t.task_time || '',
        t.is_priority ? 'Ưu tiên' : 'Bình thường',
        t.is_completed ? 'Đã hoàn thành' : 'Chưa xong',
        t.description || '',
      ]
        .map(esc)
        .join(',')
    ),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `cong-viec-${month}.csv`;
  a.click();
}

async function handleRescheduleOverdue() {
  try {
    const res = await rescheduleOverdueTasks();
    await refreshAll();
    showToast(`Đã dời ${res.updated || 0} công việc quá hạn sang hôm nay!`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ---------- Modals & Actions ----------
function openEditModal(taskId) {
  const task = state.allTasks.find((t) => Number(t.id) === Number(taskId));
  if (!task) return;
  document.getElementById('editTaskId').value = task.id;
  document.getElementById('editTitle').value = task.title;
  document.getElementById('editCategory').value = task.category;
  document.getElementById('editRecurrence').value = task.recurrence || 'none';
  document.getElementById('editDate').value = task.task_date;
  document.getElementById('editDeadline').value = task.deadline_date || '';
  document.getElementById('editTime').value = task.task_time || '';
  document.getElementById('editDescription').value = task.description || '';
  document.getElementById('editPriority').checked = Boolean(task.is_priority);
  document.getElementById('editCompleted').checked = Boolean(task.is_completed);
  document.getElementById('editModal').showModal();
  document.getElementById('editTitle').focus();
}

function closeEditModal() {
  document.getElementById('editModal').close();
}

async function handleTaskAction(e) {
  const target = e.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  const id = Number(target.dataset.id);

  if (action === 'toggle') {
    const isCompleted = target.checked;
    try {
      const res = await updateTask(id, { is_completed: isCompleted });
      await refreshAll();
      if (isCompleted && res.next_task) {
        showToast('Đã chuyển sang Đã hoàn thành & tự tạo kỳ lặp tiếp theo!', 'success');
      } else {
        showToast(
          isCompleted ? 'Đã chuyển sang cột Đã hoàn thành!' : 'Đã chuyển lại cột Cần làm.',
          'success'
        );
      }
    } catch (err) {
      target.checked = !isCompleted;
      showToast(err.message, 'error');
    }
  } else if (action === 'edit') {
    openEditModal(id);
  } else if (action === 'delete') {
    if (!confirm('Bạn có chắc muốn xóa đầu mục này không?')) return;
    try {
      await deleteTask(id);
      await refreshAll();
      showToast('Đã xóa đầu mục.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }
}

// ---------- Bind All Events ----------
function bindEvents() {
  // Sidebar & mobile menu
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-goto-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.gotoTab));
  });
  const sidebar = document.getElementById('sidebar');
  const menuTrigger = document.getElementById('mobileMenuBtn');
  menuTrigger.addEventListener('click', () => {
    if (sidebar.classList.contains('open')) {
      closeMenu();
      return;
    }
    setMenuOpen(true);
    sidebar.querySelector('[aria-current="page"]').focus();
  });
  document.getElementById('sidebarOverlay').addEventListener('click', closeMenu);
  document.getElementById('closeMobileMenuBtn').addEventListener('click', closeMenu);
  mobileLayout.addEventListener('change', () => {
    const focusWasInSidebar = sidebar.contains(document.activeElement);
    const focusWasOnTrigger = document.activeElement === menuTrigger;
    setMenuOpen(false);
    if (mobileLayout.matches && focusWasInSidebar) menuTrigger.focus();
    if (!mobileLayout.matches && focusWasOnTrigger) sidebar.querySelector('[aria-current="page"]').focus();
  });
  setMenuOpen(false);
  document.addEventListener('keydown', (event) => {
    if (!sidebar.classList.contains('open')) return;
    if (event.key === 'Escape') closeMenu();
    if (event.key !== 'Tab') return;
    const buttons = [...sidebar.querySelectorAll('button:not([disabled])')];
    const first = buttons[0];
    const last = buttons.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  document.querySelectorAll('[data-form-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      setFormOpen(button.dataset.formToggle, button.getAttribute('aria-expanded') === 'false');
    });
  });
  document.querySelectorAll('[data-form-close]').forEach((button) => {
    button.addEventListener('click', () => setFormOpen(button.dataset.formClose, false));
  });
  document.querySelector('[data-entry-open]').addEventListener('click', () => {
    switchTab('entry', false);
    setFormOpen('taskEntryForm', true);
  });
  document.querySelectorAll('[data-board-view]').forEach((button) => {
    button.addEventListener('click', () => {
      document.querySelector('.kanban-board').dataset.view = button.dataset.boardView;
      document.querySelectorAll('[data-board-view]').forEach((option) => {
        option.setAttribute('aria-pressed', String(option === button));
      });
    });
  });

  document.getElementById('enableNotifyBtn').addEventListener('click', enableBrowserNotifications);
  document.getElementById('rescheduleOverdueBtn').addEventListener('click', handleRescheduleOverdue);
  document.getElementById('todayRescheduleBtn').addEventListener('click', handleRescheduleOverdue);
  document.getElementById('exportCsvBtn').addEventListener('click', exportMonthCsv);

  // Quick-add 1-line smart input
  const quickInput = document.getElementById('quickAddInput');
  const quickPreview = document.getElementById('quickAddPreview');
  quickInput.addEventListener('input', () => {
    const val = quickInput.value.trim();
    if (!val) {
      quickPreview.innerHTML =
        'Mẹo chống quên: gõ giờ (<code>14:30</code>), ngày (<code>hôm nay</code>, <code>ngày mai</code>, <code>dd/mm</code>), <code>deadline dd/mm</code>, và thêm <code>!</code> hoặc <code>ưu tiên</code> để tô đỏ đậm.';
      return;
    }
    const p = parseSmartQuickAdd(val);
    quickPreview.innerHTML = `Nhận diện: <strong class="${p.is_priority ? 'priority-text' : ''}">${escapeHtml(
      p.title || '(nhập tiêu đề)'
    )}</strong> • Ngày: <strong>${formatDateVN(p.task_date)}</strong>${
      p.deadline_date ? ` • Hạn: <strong>${formatDateVN(p.deadline_date)}</strong>` : ''
    }${p.task_time ? ` • Giờ: <strong>${p.task_time}</strong>` : ''}${
      p.is_priority ? ' • <span class="priority-text">ƯU TIÊN</span>' : ''
    }${p.recurrence !== 'none' ? ` • 🔁 ${RECURRENCE_LABELS[p.recurrence]}` : ''}`;
  });

  document.getElementById('quickAddForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = quickInput.value.trim();
    if (!val) return;
    const parsed = parseSmartQuickAdd(val);
    if (!parsed.title) {
      showToast('Vui lòng nhập nội dung công việc.', 'error');
      return;
    }
    try {
      await createTask(parsed);
      quickInput.value = '';
      quickInput.dispatchEvent(new Event('input'));
      await refreshAll();
      showToast('Đã thêm nhanh vào cột Cần làm!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Deadline quick chips
  document.querySelectorAll('[data-deadline-offset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const offset = Number(btn.dataset.deadlineOffset);
      document.getElementById('entryDeadline').value = addDaysStr(toLocalDateStr(new Date()), offset);
    });
  });
  document.querySelector('[data-deadline-clear]')?.addEventListener('click', () => {
    document.getElementById('entryDeadline').value = '';
  });

  // Full Task Entry Form
  document.getElementById('taskEntryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('entrySubmitBtn');
    btn.disabled = true;
    const payload = {
      title: document.getElementById('entryTitle').value.trim(),
      category: document.getElementById('entryCategory').value,
      task_date: document.getElementById('entryDate').value,
      deadline_date: document.getElementById('entryDeadline').value,
      task_time: document.getElementById('entryTime').value,
      recurrence: document.getElementById('entryRecurrence').value,
      description: document.getElementById('entryDescription').value.trim(),
      is_priority: document.getElementById('entryPriority').checked,
      is_completed: false,
    };
    try {
      await createTask(payload);
      e.target.reset();
      document.getElementById('entryDate').value = payload.task_date;
      state.selectedDate = payload.task_date;
      state.overviewMonth = payload.task_date.slice(0, 7);
      state.calendarMonth = payload.task_date.slice(0, 7);
      setFormOpen('taskEntryForm', false);
      await refreshAll();
      showToast('Đã lưu đầu mục.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  // Kanban filters
  document.getElementById('listSearch').addEventListener('input', renderTrackingKanban);
  ['listDateFilter', 'listCategoryFilter', 'listPriorityOnly'].forEach((id) => {
    document.getElementById(id).addEventListener('change', renderTrackingKanban);
  });
  document.getElementById('clearDateFilterBtn').addEventListener('click', () => {
    document.getElementById('listDateFilter').value = '';
    renderTrackingKanban();
  });

  // Overview & Calendar month controls
  document.getElementById('overviewPrevMonth').addEventListener('click', () => {
    state.overviewMonth = shiftMonth(state.overviewMonth, -1);
    renderMonthlyOverview();
  });
  document.getElementById('overviewNextMonth').addEventListener('click', () => {
    state.overviewMonth = shiftMonth(state.overviewMonth, 1);
    renderMonthlyOverview();
  });
  document.getElementById('overviewMonthPicker').addEventListener('change', (e) => {
    if (e.target.value) {
      state.overviewMonth = e.target.value;
      renderMonthlyOverview();
    }
  });

  document.getElementById('calPrevMonth').addEventListener('click', () => {
    state.calendarMonth = shiftMonth(state.calendarMonth, -1);
    renderCalendar();
  });
  document.getElementById('calNextMonth').addEventListener('click', () => {
    state.calendarMonth = shiftMonth(state.calendarMonth, 1);
    renderCalendar();
  });
  document.getElementById('calMonthPicker').addEventListener('change', (e) => {
    if (e.target.value) {
      state.calendarMonth = e.target.value;
      renderCalendar();
    }
  });
  document.getElementById('calTodayBtn').addEventListener('click', () => {
    const today = new Date();
    state.calendarMonth = toLocalMonthStr(today);
    state.selectedDate = toLocalDateStr(today);
    renderCalendar();
  });

  const calendarDayDialog = document.getElementById('calendarDayDialog');
  const calendarDayDetails = document.getElementById('calendarDayDetails');
  const mobileCalendarDay = document.getElementById('mobileCalendarDay');
  const placeCalendarDayDetails = () => {
    if (mobileLayout.matches) {
      calendarDayDialog.close();
      mobileCalendarDay.append(calendarDayDetails);
    } else {
      calendarDayDialog.append(calendarDayDetails);
    }
  };
  placeCalendarDayDetails();
  mobileLayout.addEventListener('change', placeCalendarDayDetails);
  document.getElementById('closeCalendarDayBtn').addEventListener('click', () => calendarDayDialog.close());
  calendarDayDialog.addEventListener('click', (event) => {
    if (event.target === calendarDayDialog) calendarDayDialog.close();
  });
  calendarDayDialog.addEventListener('close', () => {
    if (state.activeTab === 'calendar') {
      document.querySelector('.calendar-cell.is-selected')?.focus({ preventScroll: true });
    }
  });

  document.getElementById('calendarGrid').addEventListener('click', (e) => {
    const cell = e.target.closest('.calendar-cell');
    if (!cell) return;
    state.selectedDate = cell.dataset.date;
    if (state.selectedDate.slice(0, 7) !== state.calendarMonth) {
      state.calendarMonth = state.selectedDate.slice(0, 7);
    }
    renderCalendar();
    if (mobileLayout.matches) {
      document.getElementById('selectedDayTitle').focus();
      return;
    }
    document.querySelector('.calendar-cell.is-selected')?.focus({ preventScroll: true });
    calendarDayDialog.showModal();
  });

  document.getElementById('addOnSelectedDayBtn').addEventListener('click', () => {
    calendarDayDialog.close();
    document.getElementById('entryDate').value = state.selectedDate;
    switchTab('entry', false);
    setFormOpen('taskEntryForm', true);
  });

  // Delegated task actions
  [
    'mustNotForgetList',
    'pendingTasksColumn',
    'completedTasksColumn',
    'overviewPriorityList',
    'overviewAllList',
    'selectedDayList',
  ].forEach((id) => {
    const el = document.getElementById(id);
    el.addEventListener('click', (e) => {
      if (e.target.matches('input[type="checkbox"][data-action="toggle"]')) return;
      handleTaskAction(e);
    });
    el.addEventListener('change', (e) => {
      if (e.target.matches('input[type="checkbox"][data-action="toggle"]')) {
        handleTaskAction(e);
      }
    });
  });

  // Edit task modal
  document.getElementById('closeEditModalBtn').addEventListener('click', closeEditModal);
  document.getElementById('cancelEditBtn').addEventListener('click', closeEditModal);
  document.getElementById('editModal').addEventListener('click', (event) => {
    if (event.target === event.currentTarget) closeEditModal();
  });
  document.getElementById('editTaskForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = Number(document.getElementById('editTaskId').value);
    const payload = {
      title: document.getElementById('editTitle').value.trim(),
      category: document.getElementById('editCategory').value,
      recurrence: document.getElementById('editRecurrence').value,
      task_date: document.getElementById('editDate').value,
      deadline_date: document.getElementById('editDeadline').value,
      task_time: document.getElementById('editTime').value,
      description: document.getElementById('editDescription').value.trim(),
      is_priority: document.getElementById('editPriority').checked,
      is_completed: document.getElementById('editCompleted').checked,
    };
    try {
      await updateTask(id, payload);
      closeEditModal();
      await refreshAll();
      showToast('Đã cập nhật đầu mục!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // ---------- Suppliers Events ----------
  document.getElementById('supplierSearch').addEventListener('input', renderSuppliers);
  document.getElementById('supplierCancelEditBtn').addEventListener('click', resetSupplierForm);
  document.getElementById('supplierForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('supplierEditId').value;
    const payload = {
      name: document.getElementById('supplierName').value.trim(),
      category: document.getElementById('supplierCategory').value.trim(),
      contact_person: document.getElementById('supplierContact').value.trim(),
      phone: document.getElementById('supplierPhone').value.trim(),
      email: document.getElementById('supplierEmail').value.trim(),
      website: document.getElementById('supplierWebsite').value.trim(),
      address: document.getElementById('supplierAddress').value.trim(),
      notes: document.getElementById('supplierNotes').value.trim(),
      is_favorite: document.getElementById('supplierFav').checked,
    };
    try {
      await saveModuleItem('/api/suppliers', LOCAL_KEYS.suppliers, editId, payload);
      resetSupplierForm();
      await refreshAll();
      showToast('Đã lưu thông tin nhà cung cấp!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('suppliersList').addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-sup-edit]');
    const delBtn = e.target.closest('[data-sup-del]');
    if (editBtn) {
      const s = state.suppliers.find((x) => Number(x.id) === Number(editBtn.dataset.supEdit));
      if (!s) return;
      document.getElementById('supplierEditId').value = s.id;
      document.getElementById('supplierName').value = s.name;
      document.getElementById('supplierCategory').value = s.category;
      document.getElementById('supplierContact').value = s.contact_person;
      document.getElementById('supplierPhone').value = s.phone;
      document.getElementById('supplierEmail').value = s.email;
      document.getElementById('supplierWebsite').value = s.website;
      document.getElementById('supplierAddress').value = s.address;
      document.getElementById('supplierNotes').value = s.notes;
      document.getElementById('supplierFav').checked = s.is_favorite;
      document.getElementById('supplierFormTitle').textContent = 'Chỉnh sửa nhà cung cấp';
      document.getElementById('supplierCancelEditBtn').classList.remove('hidden');
      setFormOpen('supplierForm', true);
    } else if (delBtn) {
      if (!confirm('Xóa nhà cung cấp này?')) return;
      await deleteModuleItem('/api/suppliers', LOCAL_KEYS.suppliers, delBtn.dataset.supDel);
      await refreshAll();
      showToast('Đã xóa nhà cung cấp.', 'success');
    }
  });

  // ---------- Bookmarks Events ----------
  document.getElementById('bookmarkSearch').addEventListener('input', renderBookmarks);
  document.getElementById('bookmarkTypeFilter').addEventListener('change', renderBookmarks);
  document.getElementById('bookmarkCancelEditBtn').addEventListener('click', resetBookmarkForm);
  document.getElementById('bookmarkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('bookmarkEditId').value;
    const payload = {
      title: document.getElementById('bookmarkTitle').value.trim(),
      url: document.getElementById('bookmarkUrl').value.trim(),
      media_type: document.getElementById('bookmarkType').value,
      topic: document.getElementById('bookmarkTopic').value.trim(),
      notes: document.getElementById('bookmarkNotes').value.trim(),
      is_favorite: document.getElementById('bookmarkFav').checked,
    };
    try {
      await saveModuleItem('/api/bookmarks', LOCAL_KEYS.bookmarks, editId, payload);
      resetBookmarkForm();
      await refreshAll();
      showToast('Đã lưu liên kết!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('bookmarksList').addEventListener('click', async (e) => {
    const copyBtn = e.target.closest('[data-bm-copy]');
    const editBtn = e.target.closest('[data-bm-edit]');
    const delBtn = e.target.closest('[data-bm-del]');
    if (copyBtn) {
      await copyToClipboard(copyBtn.dataset.bmCopy, 'Đã copy đường dẫn!');
    } else if (editBtn) {
      const b = state.bookmarks.find((x) => Number(x.id) === Number(editBtn.dataset.bmEdit));
      if (!b) return;
      document.getElementById('bookmarkEditId').value = b.id;
      document.getElementById('bookmarkTitle').value = b.title;
      document.getElementById('bookmarkUrl').value = b.url;
      document.getElementById('bookmarkType').value = b.media_type;
      document.getElementById('bookmarkTopic').value = b.topic;
      document.getElementById('bookmarkNotes').value = b.notes;
      document.getElementById('bookmarkFav').checked = b.is_favorite;
      document.getElementById('bookmarkFormTitle').textContent = 'Chỉnh sửa liên kết';
      document.getElementById('bookmarkCancelEditBtn').classList.remove('hidden');
      setFormOpen('bookmarkForm', true);
    } else if (delBtn) {
      if (!confirm('Xóa liên kết này?')) return;
      await deleteModuleItem('/api/bookmarks', LOCAL_KEYS.bookmarks, delBtn.dataset.bmDel);
      await refreshAll();
      showToast('Đã xóa liên kết.', 'success');
    }
  });

  // ---------- Life Events ----------
  document.getElementById('lifeSearch').addEventListener('input', renderLifeEvents);
  document.getElementById('lifeTypeFilter').addEventListener('change', renderLifeEvents);
  document.getElementById('lifeCancelEditBtn').addEventListener('click', resetLifeForm);
  document.getElementById('lifeEventForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('lifeEventEditId').value;
    const payload = {
      person_name: document.getElementById('lifePersonName').value.trim(),
      event_type: document.getElementById('lifeEventType').value,
      event_date: document.getElementById('lifeEventDate').value,
      calendar_type: document.getElementById('lifeCalendarType').value,
      phone: document.getElementById('lifePhone').value.trim(),
      gift_note: document.getElementById('lifeGiftNote').value.trim(),
      notes: document.getElementById('lifeNotes').value.trim(),
      recur_yearly: document.getElementById('lifeRecurYearly').checked,
    };
    try {
      await saveModuleItem('/api/life-events', LOCAL_KEYS.lifeEvents, editId, payload);
      resetLifeForm();
      await refreshAll();
      showToast('Đã lưu dịp quan trọng!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('lifeEventsList').addEventListener('click', async (e) => {
    const remindBtn = e.target.closest('[data-life-remind]');
    const editBtn = e.target.closest('[data-life-edit]');
    const delBtn = e.target.closest('[data-life-del]');
    if (remindBtn) {
      const ev = state.lifeEvents.find((x) => Number(x.id) === Number(remindBtn.dataset.lifeRemind));
      if (!ev) return;
      const nextDate = remindBtn.dataset.nextDate;
      const todayStr = toLocalDateStr(new Date());
      const remindDate = diffDays(todayStr, nextDate) > 1 ? addDaysStr(nextDate, -1) : nextDate;
      await createTask({
        title: `Chuẩn bị: ${LIFE_EVENT_LABELS[ev.event_type] || ''} ${ev.person_name}`,
        category: 'event',
        task_date: remindDate,
        deadline_date: nextDate,
        task_time: '08:30',
        recurrence: 'none',
        description: [ev.gift_note ? `Quà/Mừng: ${ev.gift_note}` : '', ev.notes].filter(Boolean).join('\n'),
        is_priority: true,
        is_completed: false,
      });
      await refreshAll();
      showToast('Đã tạo việc nhắc Ưu tiên trong Danh sách theo dõi!', 'success');
    } else if (editBtn) {
      const ev = state.lifeEvents.find((x) => Number(x.id) === Number(editBtn.dataset.lifeEdit));
      if (!ev) return;
      document.getElementById('lifeEventEditId').value = ev.id;
      document.getElementById('lifePersonName').value = ev.person_name;
      document.getElementById('lifeEventType').value = ev.event_type;
      document.getElementById('lifeEventDate').value = ev.event_date;
      document.getElementById('lifeCalendarType').value = ev.calendar_type;
      document.getElementById('lifePhone').value = ev.phone;
      document.getElementById('lifeGiftNote').value = ev.gift_note;
      document.getElementById('lifeNotes').value = ev.notes;
      document.getElementById('lifeRecurYearly').checked = ev.recur_yearly;
      document.getElementById('lifeEventFormTitle').textContent = 'Chỉnh sửa dịp quan trọng';
      document.getElementById('lifeCancelEditBtn').classList.remove('hidden');
      setFormOpen('lifeEventForm', true);
    } else if (delBtn) {
      if (!confirm('Xóa sự kiện này?')) return;
      await deleteModuleItem('/api/life-events', LOCAL_KEYS.lifeEvents, delBtn.dataset.lifeDel);
      await refreshAll();
      showToast('Đã xóa sự kiện.', 'success');
    }
  });

  // ---------- Password Vault Events ----------
  document.getElementById('vaultUnlockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = document.getElementById('vaultPinInput').value;
    if (pin.length < 4) {
      showToast('Mã PIN tối thiểu 4 ký tự.', 'error');
      return;
    }
    const pinHash = await sha256Hex(`daily-note-vault:${pin}`);

    if (!state.vaultMeta.has_pin) {
      const hint = document.getElementById('vaultPinHintInput').value.trim();
      if (state.useLocalFallback) {
        state.vaultMeta = { has_pin: true, pin_hash: pinHash, pin_hint: hint };
        saveLS(LOCAL_KEYS.vaultPin, state.vaultMeta);
      } else {
        await apiJson('/api/vault/pin', {
          method: 'POST',
          body: JSON.stringify({ pin_hash: pinHash, pin_hint: hint }),
        });
        state.vaultMeta = { has_pin: true, pin_hash: pinHash, pin_hint: hint };
      }
      state.unlockedPin = pin;
      document.getElementById('vaultPinInput').value = '';
      renderVault();
      showToast('Đã tạo Mã PIN và mở khóa Kho mật khẩu!', 'success');
    } else {
      if (pinHash !== state.vaultMeta.pin_hash) {
        showToast('Sai Mã PIN! Hãy kiểm tra lại gợi ý.', 'error');
        return;
      }
      state.unlockedPin = pin;
      document.getElementById('vaultPinInput').value = '';
      renderVault();
      showToast('Đã mở khóa Kho mật khẩu.', 'success');
    }
  });

  document.getElementById('vaultLockBtn').addEventListener('click', () => {
    state.unlockedPin = null;
    state.revealedVaultIds.clear();
    resetVaultForm();
    renderVault();
    document.getElementById('vaultPinInput').focus();
  });

  document.getElementById('vaultChangePinBtn').addEventListener('click', async () => {
    const newPin = prompt('Nhập Mã PIN mới (tối thiểu 4 ký tự):');
    if (!newPin || newPin.length < 4) {
      if (newPin !== null) showToast('Mã PIN mới quá ngắn.', 'error');
      return;
    }
    const newHint = prompt('Nhập gợi ý cho Mã PIN mới (có thể bỏ trống):', state.vaultMeta.pin_hint || '') ?? '';
    const newPinHash = await sha256Hex(`daily-note-vault:${newPin}`);

    try {
      const reEncrypted = [];
      for (const item of state.vaultItems) {
        const plain = await decryptSecret(item.password_enc, state.unlockedPin);
        const enc = await encryptSecret(plain, newPin);
        reEncrypted.push({ id: item.id, password_enc: enc });
      }

      if (state.useLocalFallback) {
        const map = new Map(reEncrypted.map((r) => [r.id, r.password_enc]));
        const nextItems = state.vaultItems.map((i) => ({ ...i, password_enc: map.get(i.id) || i.password_enc }));
        saveLS(LOCAL_KEYS.vault, nextItems);
        saveLS(LOCAL_KEYS.vaultPin, { has_pin: true, pin_hash: newPinHash, pin_hint: newHint });
      } else {
        await apiJson('/api/vault/rekey', {
          method: 'POST',
          body: JSON.stringify({ new_pin_hash: newPinHash, new_pin_hint: newHint, items: reEncrypted }),
        });
      }
      state.unlockedPin = newPin;
      await refreshAll();
      showToast('Đã đổi Mã PIN và mã hóa lại toàn bộ mật khẩu!', 'success');
    } catch (err) {
      showToast(`Không thể đổi PIN: ${err.message}`, 'error');
    }
  });

  document.getElementById('toggleFormPwdBtn').addEventListener('click', () => {
    const input = document.getElementById('vaultPassword');
    const isPwd = input.type === 'password';
    input.type = isPwd ? 'text' : 'password';
    document.getElementById('toggleFormPwdBtn').textContent = isPwd ? 'Ẩn' : 'Hiện';
  });

  document.getElementById('genStrongPwdBtn').addEventListener('click', () => {
    const input = document.getElementById('vaultPassword');
    input.value = generateStrongPassword();
    input.type = 'text';
    document.getElementById('toggleFormPwdBtn').textContent = 'Ẩn';
    showToast('Đã tạo mật khẩu mạnh ngẫu nhiên!');
  });

  document.getElementById('vaultSearch').addEventListener('input', renderVaultItems);
  document.getElementById('vaultCancelEditBtn').addEventListener('click', resetVaultForm);

  document.getElementById('vaultItemForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.unlockedPin) return;
    const editId = document.getElementById('vaultEditId').value;
    const plainPwd = document.getElementById('vaultPassword').value;
    const passwordEnc = await encryptSecret(plainPwd, state.unlockedPin);

    const payload = {
      app_name: document.getElementById('vaultAppName').value.trim(),
      username: document.getElementById('vaultUsername').value.trim(),
      password_enc: passwordEnc,
      category: document.getElementById('vaultCategory').value,
      url: document.getElementById('vaultUrl').value.trim(),
      notes: document.getElementById('vaultNotes').value.trim(),
    };
    try {
      await saveModuleItem('/api/vault', LOCAL_KEYS.vault, editId, payload);
      resetVaultForm();
      await refreshAll();
      showToast('Đã mã hóa & lưu tài khoản an toàn!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('vaultItemsList').addEventListener('click', async (e) => {
    const copyUser = e.target.closest('[data-vault-copy-user]');
    const copyPwd = e.target.closest('[data-vault-copy-pwd]');
    const toggleBtn = e.target.closest('[data-vault-toggle]');
    const editBtn = e.target.closest('[data-vault-edit]');
    const delBtn = e.target.closest('[data-vault-del]');

    if (copyUser) {
      await copyToClipboard(copyUser.dataset.vaultCopyUser, 'Đã copy tên đăng nhập!');
    } else if (copyPwd) {
      const item = state.vaultItems.find((x) => Number(x.id) === Number(copyPwd.dataset.vaultCopyPwd));
      if (!item) return;
      try {
        const plain = await decryptSecret(item.password_enc, state.unlockedPin);
        await copyToClipboard(plain, 'Đã copy mật khẩu!');
      } catch {
        showToast('Không thể giải mã mật khẩu.', 'error');
      }
    } else if (toggleBtn) {
      const id = Number(toggleBtn.dataset.vaultToggle);
      if (state.revealedVaultIds.has(id)) state.revealedVaultIds.delete(id);
      else state.revealedVaultIds.add(id);
      renderVaultItems();
    } else if (editBtn) {
      const item = state.vaultItems.find((x) => Number(x.id) === Number(editBtn.dataset.vaultEdit));
      if (!item) return;
      let plain = '';
      try {
        plain = await decryptSecret(item.password_enc, state.unlockedPin);
      } catch {
        plain = '';
      }
      document.getElementById('vaultEditId').value = item.id;
      document.getElementById('vaultAppName').value = item.app_name;
      document.getElementById('vaultUsername').value = item.username;
      document.getElementById('vaultPassword').value = plain;
      document.getElementById('vaultCategory').value = item.category;
      document.getElementById('vaultUrl').value = item.url;
      document.getElementById('vaultNotes').value = item.notes;
      document.getElementById('vaultFormTitle').textContent = 'Chỉnh sửa tài khoản';
      document.getElementById('vaultCancelEditBtn').classList.remove('hidden');
      setFormOpen('vaultItemForm', true);
    } else if (delBtn) {
      if (!confirm('Xóa tài khoản này khỏi Kho mật khẩu?')) return;
      await deleteModuleItem('/api/vault', LOCAL_KEYS.vault, delBtn.dataset.vaultDel);
      await refreshAll();
      showToast('Đã xóa tài khoản.', 'success');
    }
  });
}

function resetSupplierForm() {
  document.getElementById('supplierForm').reset();
  document.getElementById('supplierEditId').value = '';
  document.getElementById('supplierFormTitle').textContent = 'Thêm nhà cung cấp mới';
  document.getElementById('supplierCancelEditBtn').classList.add('hidden');
  setFormOpen('supplierForm', false, document.getElementById('supplierForm').contains(document.activeElement));
}

function resetBookmarkForm() {
  document.getElementById('bookmarkForm').reset();
  document.getElementById('bookmarkEditId').value = '';
  document.getElementById('bookmarkFormTitle').textContent = 'Lưu liên kết mới';
  document.getElementById('bookmarkCancelEditBtn').classList.add('hidden');
  setFormOpen('bookmarkForm', false, document.getElementById('bookmarkForm').contains(document.activeElement));
}

function resetLifeForm() {
  document.getElementById('lifeEventForm').reset();
  document.getElementById('lifeEventEditId').value = '';
  document.getElementById('lifeEventDate').value = toLocalDateStr(new Date());
  document.getElementById('lifeRecurYearly').checked = true;
  document.getElementById('lifeEventFormTitle').textContent = 'Thêm dịp quan trọng';
  document.getElementById('lifeCancelEditBtn').classList.add('hidden');
  setFormOpen('lifeEventForm', false, document.getElementById('lifeEventForm').contains(document.activeElement));
}

function resetVaultForm() {
  document.getElementById('vaultItemForm').reset();
  document.getElementById('vaultEditId').value = '';
  document.getElementById('vaultPassword').type = 'password';
  document.getElementById('toggleFormPwdBtn').textContent = 'Hiện';
  document.getElementById('vaultFormTitle').textContent = 'Lưu tài khoản ứng dụng mới';
  document.getElementById('vaultCancelEditBtn').classList.add('hidden');
  setFormOpen('vaultItemForm', false, document.getElementById('vaultItemForm').contains(document.activeElement));
}

// ---------- Init ----------
async function init() {
  const todayStr = toLocalDateStr(new Date());
  document.getElementById('entryDate').value = todayStr;
  document.getElementById('lifeEventDate').value = todayStr;
  document.getElementById('overviewMonthPicker').value = state.overviewMonth;
  document.getElementById('calMonthPicker').value = state.calendarMonth;

  if ('Notification' in window && Notification.permission === 'granted') {
    document.getElementById('enableNotifyBtn').textContent = '🔔 Đang bật nhắc giờ';
  }

  bindEvents();
  await detectBackend();
  await refreshAll();

  // Check every 30s for timed reminders
  setInterval(checkDueNotifications, 30000);
}

init();
