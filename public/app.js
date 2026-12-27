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

const LIFE_EVENT_LABELS = {
  birthday: '🎂 Sinh nhật',
  wedding: '💐 Hiếu hỉ / Cưới',
  funeral: '🕯️ Ma chay / Giỗ',
  anniversary: '🎉 Kỷ niệm',
};

const LOCAL_KEYS = {
  tasks: 'dn_tasks_v2',
  lifeEvents: 'dn_life_events_v2',
};

const state = {
  activeTab: 'entry',
  useLocalFallback: false,
  allTasks: [],
  lifeEvents: [],
  notifiedKeys: new Set(),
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
    state.lifeEvents = loadLS(LOCAL_KEYS.lifeEvents);
    return;
  }

  const [tasks, events] = await Promise.all([
    apiJson('/api/tasks', { cache: 'no-store' }),
    apiJson('/api/life-events', { cache: 'no-store' }).catch(() => null),
  ]);
  state.allTasks = sortTasksSmart(tasks.tasks || []);
  if (events) state.lifeEvents = events.life_events || [];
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
  renderTrackingKanban();
  renderCalendar();
  if (document.getElementById('monthOverviewDialog').open) renderMonthlyOverview();
}

// ---------- Smart Anti-Forgetfulness System ----------
function computeUrgentItems() {
  const todayStr = toLocalDateStr(new Date());
  const pending = state.allTasks.filter((t) => !t.is_completed);

  const overdue = pending.filter((t) => {
    const eff = t.deadline_date || t.task_date;
    return Boolean(eff) && eff < todayStr;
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
  document.getElementById('rescheduleOverdueBtn').classList.toggle('hidden', overdue.length === 0);
}

function renderSidebarStats() {
  document.getElementById('todayDate').textContent = new Intl.DateTimeFormat('vi-VN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  const totalPending = state.allTasks.filter((t) => !t.is_completed).length;
  const badge = document.getElementById('navPendingCount');
  badge.textContent = String(totalPending);
  badge.hidden = totalPending === 0;
}

// ---------- Task Card Renderer ----------
function buildTaskCardHtml(task) {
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
          task.description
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

// ---------- TAB 2: KANBAN TRACKING BOARD ----------
function renderTrackingKanban() {
  const pendingCol = document.getElementById('pendingTasksColumn');
  const completedCol = document.getElementById('completedTasksColumn');

  const search = document.getElementById('listSearch').value.trim().toLowerCase();
  const dateFilter = document.getElementById('listDateFilter').value;
  const categoryFilter = document.getElementById('listCategoryFilter').value;
  const priorityOnly = document.getElementById('listPriorityOnly').checked;
  const { overdue, dueTodayOrTomorrow, priorityPending } = computeUrgentItems();
  const urgentIds = document.getElementById('listUrgentOnly').checked
    ? new Set([...overdue, ...dueTodayOrTomorrow, ...priorityPending].map((task) => task.id))
    : null;

  const filtered = state.allTasks.filter((t) => {
    if (dateFilter && t.task_date !== dateFilter && t.deadline_date !== dateFilter) return false;
    if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
    if (priorityOnly && !t.is_priority) return false;
    if (urgentIds && !urgentIds.has(t.id)) return false;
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
  const month = state.calendarMonth;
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

  document.getElementById('monthCategoryBars').innerHTML = Object.entries(CATEGORY_LABELS)
    .map(([type, label]) => {
      const count = monthTasks.filter((task) => task.category === type).length;
      const share = total ? (count / total) * 100 : 0;
      return `
        <div class="category-bar">
          <div><span>${label}</span><strong>${count}</strong></div>
          <div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width: ${share}%"></div></div>
        </div>`;
    })
    .join('');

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
  const month = state.calendarMonth;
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
  ['listDateFilter', 'listCategoryFilter', 'listPriorityOnly', 'listUrgentOnly'].forEach((id) => {
    document.getElementById(id).addEventListener('change', renderTrackingKanban);
  });
  document.getElementById('clearDateFilterBtn').addEventListener('click', () => {
    document.getElementById('listDateFilter').value = '';
    renderTrackingKanban();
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

  const monthOverviewDialog = document.getElementById('monthOverviewDialog');
  document.getElementById('openMonthOverviewBtn').addEventListener('click', () => {
    renderMonthlyOverview();
    monthOverviewDialog.showModal();
  });
  document.getElementById('closeMonthOverviewBtn').addEventListener('click', () => monthOverviewDialog.close());
  monthOverviewDialog.addEventListener('click', (event) => {
    if (event.target === monthOverviewDialog) monthOverviewDialog.close();
  });

  const calendarDayDialog = document.getElementById('calendarDayDialog');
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

}

// ---------- Init ----------
async function init() {
  const todayStr = toLocalDateStr(new Date());
  document.getElementById('entryDate').value = todayStr;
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
