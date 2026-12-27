import { handleKnowledge } from './knowledge.js';

const ALLOWED_CATEGORIES = new Set(['task', 'event', 'note']);
const ALLOWED_RECURRENCES = new Set(['none', 'daily', 'weekly', 'monthly']);
const ALLOWED_MEDIA_TYPES = new Set(['video', 'web', 'tool', 'doc']);
const ALLOWED_LIFE_EVENT_TYPES = new Set(['birthday', 'wedding', 'funeral', 'anniversary']);
const ALLOWED_CALENDAR_TYPES = new Set(['solar', 'lunar']);
const ALLOWED_MAINT_TYPES = new Set(['incident', 'pm', 'inspection', 'handover', 'spare_part']);
const ALLOWED_MAINT_SEVERITIES = new Set(['critical', 'high', 'normal']);
const ALLOWED_MAINT_STATUSES = new Set(['open', 'in_progress', 'waiting_parts', 'resolved']);
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_REGEX = /^\d{4}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

let schemaInitialized = false;

async function ensureSchema(db) {
  if (schemaInitialized) return;

  await db.batch([
    db.prepare(`
      CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        category TEXT NOT NULL DEFAULT 'task' CHECK (category IN ('task', 'event', 'note')),
        task_date TEXT NOT NULL,
        task_time TEXT DEFAULT '',
        deadline_date TEXT DEFAULT '',
        is_priority INTEGER NOT NULL DEFAULT 0 CHECK (is_priority IN (0, 1)),
        is_completed INTEGER NOT NULL DEFAULT 0 CHECK (is_completed IN (0, 1)),
        completed_at TEXT DEFAULT '',
        recurrence TEXT NOT NULL DEFAULT 'none',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS suppliers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        category TEXT DEFAULT '',
        contact_person TEXT DEFAULT '',
        phone TEXT DEFAULT '',
        email TEXT DEFAULT '',
        website TEXT DEFAULT '',
        address TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS bookmarks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        media_type TEXT NOT NULL DEFAULT 'web' CHECK (media_type IN ('video', 'web', 'tool', 'doc')),
        topic TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS life_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        person_name TEXT NOT NULL,
        event_type TEXT NOT NULL DEFAULT 'birthday' CHECK (event_type IN ('birthday', 'wedding', 'funeral', 'anniversary')),
        event_date TEXT NOT NULL,
        calendar_type TEXT NOT NULL DEFAULT 'solar' CHECK (calendar_type IN ('solar', 'lunar')),
        recur_yearly INTEGER NOT NULL DEFAULT 1 CHECK (recur_yearly IN (0, 1)),
        phone TEXT DEFAULT '',
        gift_note TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS vault_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        app_name TEXT NOT NULL,
        username TEXT NOT NULL DEFAULT '',
        password_enc TEXT NOT NULL,
        url TEXT DEFAULT '',
        category TEXT NOT NULL DEFAULT 'other',
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS maintenance_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        equipment_name TEXT NOT NULL,
        area TEXT DEFAULT '',
        log_type TEXT NOT NULL DEFAULT 'incident' CHECK (log_type IN ('incident', 'pm', 'inspection', 'handover', 'spare_part')),
        severity TEXT NOT NULL DEFAULT 'normal' CHECK (severity IN ('critical', 'high', 'normal')),
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_parts', 'resolved')),
        assignee TEXT DEFAULT '',
        log_date TEXT NOT NULL,
        notes TEXT DEFAULT '',
        resolution TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS media_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        tag TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        image_data TEXT NOT NULL,
        original_size INTEGER NOT NULL DEFAULT 0,
        compressed_size INTEGER NOT NULL DEFAULT 0,
        width INTEGER NOT NULL DEFAULT 0,
        height INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
      )
    `),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_tasks_date ON tasks(task_date)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_tasks_priority ON tasks(is_priority, task_date)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_tasks_completed ON tasks(is_completed, task_date)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_maint_status ON maintenance_logs(status, severity, log_date)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_media_created ON media_notes(created_at)'),
  ]);

  // Safely migrate existing tasks table from v1 if columns are missing
  const { results: cols } = await db.prepare('PRAGMA table_info(tasks)').all();
  const colNames = new Set((cols || []).map((c) => c.name));
  const alterStmts = [];
  if (!colNames.has('deadline_date')) {
    alterStmts.push(db.prepare("ALTER TABLE tasks ADD COLUMN deadline_date TEXT DEFAULT ''"));
  }
  if (!colNames.has('completed_at')) {
    alterStmts.push(db.prepare("ALTER TABLE tasks ADD COLUMN completed_at TEXT DEFAULT ''"));
  }
  if (!colNames.has('recurrence')) {
    alterStmts.push(db.prepare("ALTER TABLE tasks ADD COLUMN recurrence TEXT NOT NULL DEFAULT 'none'"));
  }
  if (alterStmts.length > 0) {
    await db.batch(alterStmts);
  }

  schemaInitialized = true;
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function errorResponse(message, status = 400) {
  return jsonResponse({ error: message }, status);
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function advanceDateStr(dateStr, recurrence) {
  if (!DATE_REGEX.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (recurrence === 'daily') dt.setUTCDate(dt.getUTCDate() + 1);
  else if (recurrence === 'weekly') dt.setUTCDate(dt.getUTCDate() + 7);
  else if (recurrence === 'monthly') dt.setUTCMonth(dt.getUTCMonth() + 1);
  return dt.toISOString().slice(0, 10);
}

// ---------- TASKS ----------
function normalizeTaskRow(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description || '',
    category: row.category,
    task_date: row.task_date,
    task_time: row.task_time || '',
    deadline_date: row.deadline_date || '',
    is_priority: Boolean(row.is_priority),
    is_completed: Boolean(row.is_completed),
    completed_at: row.completed_at || '',
    recurrence: row.recurrence || 'none',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function validateTaskPayload(body, isPartial = false) {
  if (!body || typeof body !== 'object') {
    return { error: 'Dữ liệu gửi lên không hợp lệ.' };
  }

  const result = {};

  if (!isPartial || body.title !== undefined) {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) return { error: 'Vui lòng nhập tiêu đề công việc hoặc sự kiện.' };
    if (title.length > 200) return { error: 'Tiêu đề không được vượt quá 200 ký tự.' };
    result.title = title;
  }

  if (!isPartial || body.description !== undefined) {
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (description.length > 2000) return { error: 'Ghi chú chi tiết không được vượt quá 2000 ký tự.' };
    result.description = description;
  }

  if (!isPartial || body.category !== undefined) {
    const category = body.category ?? 'task';
    if (!ALLOWED_CATEGORIES.has(category)) return { error: 'Loại đầu mục không hợp lệ.' };
    result.category = category;
  }

  if (!isPartial || body.task_date !== undefined) {
    const taskDate = typeof body.task_date === 'string' ? body.task_date.trim() : '';
    if (taskDate !== '' && !DATE_REGEX.test(taskDate)) {
      return { error: 'Ngày thực hiện phải đúng định dạng YYYY-MM-DD.' };
    }
    result.task_date = taskDate;
  }

  if (!isPartial || body.task_time !== undefined) {
    const taskTime = typeof body.task_time === 'string' ? body.task_time.trim() : '';
    if (taskTime !== '' && !TIME_REGEX.test(taskTime)) {
      return { error: 'Giờ thực hiện phải đúng định dạng HH:mm.' };
    }
    result.task_time = taskTime;
  }

  if (!isPartial || body.deadline_date !== undefined) {
    const deadlineDate = typeof body.deadline_date === 'string' ? body.deadline_date.trim() : '';
    if (deadlineDate !== '' && !DATE_REGEX.test(deadlineDate)) {
      return { error: 'Ngày deadline phải đúng định dạng YYYY-MM-DD.' };
    }
    result.deadline_date = deadlineDate;
  }

  if (!isPartial || body.recurrence !== undefined) {
    const recurrence = body.recurrence ?? 'none';
    if (!ALLOWED_RECURRENCES.has(recurrence)) return { error: 'Chế độ lặp lại không hợp lệ.' };
    result.recurrence = recurrence;
  }

  if (!isPartial || body.is_priority !== undefined) {
    result.is_priority = body.is_priority ? 1 : 0;
  }

  if (!isPartial || body.is_completed !== undefined) {
    result.is_completed = body.is_completed ? 1 : 0;
  }

  return { data: result };
}

const TASK_SELECT = `
  SELECT id, title, description, category, task_date, task_time, deadline_date,
         is_priority, is_completed, completed_at, recurrence, created_at, updated_at
  FROM tasks
`;

const TASK_ORDER = `
  ORDER BY
    is_completed ASC,
    is_priority DESC,
    CASE
      WHEN deadline_date != '' AND (task_date = '' OR deadline_date < task_date) THEN deadline_date
      WHEN task_date != '' THEN task_date
      ELSE '9999-12-31'
    END ASC,
    CASE WHEN deadline_date != '' THEN deadline_date ELSE '9999-12-31' END ASC,
    task_time ASC,
    id DESC
`;

async function handleGetTasks(request, env) {
  const url = new URL(request.url);
  const month = url.searchParams.get('month');
  const date = url.searchParams.get('date');
  const status = url.searchParams.get('status');
  const category = url.searchParams.get('category');
  const priority = url.searchParams.get('priority');
  const q = url.searchParams.get('q')?.trim();

  const conditions = [];
  const params = [];

  if (date) {
    if (!DATE_REGEX.test(date)) return errorResponse('Tham số date không hợp lệ.');
    conditions.push('(task_date = ? OR deadline_date = ?)');
    params.push(date, date);
  } else if (month) {
    if (!MONTH_REGEX.test(month)) return errorResponse('Tham số month phải có định dạng YYYY-MM.');
    conditions.push('(task_date LIKE ? OR deadline_date LIKE ?)');
    params.push(`${month}-%`, `${month}-%`);
  }

  if (status === 'pending') conditions.push('is_completed = 0');
  else if (status === 'completed') conditions.push('is_completed = 1');

  if (category && ALLOWED_CATEGORIES.has(category)) {
    conditions.push('category = ?');
    params.push(category);
  }

  if (priority === '1' || priority === 'true') conditions.push('is_priority = 1');

  if (q) {
    conditions.push('(title LIKE ? OR description LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const { results } = await env.DB.prepare(`${TASK_SELECT} ${whereClause} ${TASK_ORDER}`)
    .bind(...params)
    .all();

  return jsonResponse({ tasks: (results || []).map(normalizeTaskRow) });
}

async function handleGetSummary(request, env) {
  const url = new URL(request.url);
  const month = url.searchParams.get('month');
  if (!month || !MONTH_REGEX.test(month)) {
    return errorResponse('Tham số month (YYYY-MM) là bắt buộc.');
  }

  const { results } = await env.DB.prepare(`
    ${TASK_SELECT}
    WHERE task_date LIKE ? OR deadline_date LIKE ?
    ${TASK_ORDER}
  `)
    .bind(`${month}-%`, `${month}-%`)
    .all();

  const tasks = (results || []).map(normalizeTaskRow);
  const total = tasks.length;
  const completed = tasks.filter((t) => t.is_completed).length;

  return jsonResponse({
    month,
    stats: {
      total,
      completed,
      pending: total - completed,
      priority_total: tasks.filter((t) => t.is_priority).length,
      priority_pending: tasks.filter((t) => t.is_priority && !t.is_completed).length,
    },
    tasks,
  });
}

async function handleCreateTask(request, env) {
  const body = await readJsonBody(request);
  const { data, error } = validateTaskPayload(body, false);
  if (error) return errorResponse(error);

  const completedAt = data.is_completed ? new Date().toISOString() : '';

  const insertResult = await env.DB.prepare(`
    INSERT INTO tasks (title, description, category, task_date, task_time, deadline_date, is_priority, is_completed, completed_at, recurrence)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
    .bind(
      data.title,
      data.description,
      data.category,
      data.task_date,
      data.task_time,
      data.deadline_date,
      data.is_priority,
      data.is_completed,
      completedAt,
      data.recurrence
    )
    .run();

  const created = await env.DB.prepare(`${TASK_SELECT} WHERE id = ?`)
    .bind(insertResult.meta?.last_row_id)
    .first();

  return jsonResponse({ task: normalizeTaskRow(created) }, 201);
}

async function handleUpdateTask(id, request, env) {
  const body = await readJsonBody(request);
  const { data, error } = validateTaskPayload(body, true);
  if (error) return errorResponse(error);

  const fields = Object.keys(data);
  if (fields.length === 0) return errorResponse('Không có trường nào cần cập nhật.');

  const existing = await env.DB.prepare(`${TASK_SELECT} WHERE id = ?`).bind(id).first();
  if (!existing) return errorResponse('Không tìm thấy công việc.', 404);

  if (data.is_completed !== undefined) {
    data.completed_at = data.is_completed ? new Date().toISOString() : '';
  }

  const updateFields = Object.keys(data);
  const assignments = updateFields.map((field) => `${field} = ?`);
  assignments.push("updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')");
  const values = updateFields.map((field) => data[field]);
  values.push(id);

  await env.DB.prepare(`UPDATE tasks SET ${assignments.join(', ')} WHERE id = ?`)
    .bind(...values)
    .run();

  // If task has recurrence and just transitioned from pending -> completed, auto-spawn next occurrence
  let nextTask = null;
  if (
    data.is_completed === 1 &&
    existing.is_completed === 0 &&
    existing.recurrence &&
    existing.recurrence !== 'none'
  ) {
    const nextTaskDate = advanceDateStr(existing.task_date, existing.recurrence);
    const nextDeadline = existing.deadline_date
      ? advanceDateStr(existing.deadline_date, existing.recurrence)
      : '';
    const ins = await env.DB.prepare(`
      INSERT INTO tasks (title, description, category, task_date, task_time, deadline_date, is_priority, is_completed, completed_at, recurrence)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, '', ?)
    `)
      .bind(
        existing.title,
        existing.description || '',
        existing.category,
        nextTaskDate,
        existing.task_time || '',
        nextDeadline,
        existing.is_priority,
        existing.recurrence
      )
      .run();

    const nextRow = await env.DB.prepare(`${TASK_SELECT} WHERE id = ?`)
      .bind(ins.meta?.last_row_id)
      .first();
    if (nextRow) nextTask = normalizeTaskRow(nextRow);
  }

  const updated = await env.DB.prepare(`${TASK_SELECT} WHERE id = ?`).bind(id).first();
  return jsonResponse({ task: normalizeTaskRow(updated), next_task: nextTask });
}

async function handleRescheduleOverdue(request, env) {
  const body = await readJsonBody(request);
  const today = typeof body?.today === 'string' && DATE_REGEX.test(body.today)
    ? body.today
    : new Date().toISOString().slice(0, 10);

  const res = await env.DB.prepare(`
    UPDATE tasks
    SET task_date = ?,
        deadline_date = CASE WHEN deadline_date != '' AND deadline_date < ? THEN ? ELSE deadline_date END,
        updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
    WHERE is_completed = 0
      AND (task_date < ? OR (deadline_date != '' AND deadline_date < ?))
  `)
    .bind(today, today, today, today, today)
    .run();

  return jsonResponse({ updated: res.meta?.changes || 0, today });
}

async function handleDeleteTask(id, env) {
  const result = await env.DB.prepare('DELETE FROM tasks WHERE id = ?').bind(id).run();
  if (!result.meta?.changes) return errorResponse('Không tìm thấy công việc để xóa.', 404);
  return jsonResponse({ deleted: true, id });
}

// ---------- SUPPLIERS ----------
function normalizeSupplier(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category || '',
    contact_person: row.contact_person || '',
    phone: row.phone || '',
    email: row.email || '',
    website: row.website || '',
    address: row.address || '',
    notes: row.notes || '',
    is_favorite: Boolean(row.is_favorite),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function handleSuppliers(request, env, id = null) {
  if (request.method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT * FROM suppliers ORDER BY is_favorite DESC, name ASC, id DESC'
    ).all();
    return jsonResponse({ suppliers: (results || []).map(normalizeSupplier) });
  }

  if (request.method === 'DELETE' && id) {
    const res = await env.DB.prepare('DELETE FROM suppliers WHERE id = ?').bind(id).run();
    if (!res.meta?.changes) return errorResponse('Không tìm thấy nhà cung cấp.', 404);
    return jsonResponse({ deleted: true, id });
  }

  const body = await readJsonBody(request);
  if (!body || typeof body !== 'object') return errorResponse('Dữ liệu không hợp lệ.');

  if (request.method === 'POST') {
    const name = String(body.name || '').trim();
    if (!name) return errorResponse('Vui lòng nhập tên nhà cung cấp.');
    const res = await env.DB.prepare(`
      INSERT INTO suppliers (name, category, contact_person, phone, email, website, address, notes, is_favorite)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
      .bind(
        name,
        String(body.category || '').trim(),
        String(body.contact_person || '').trim(),
        String(body.phone || '').trim(),
        String(body.email || '').trim(),
        String(body.website || '').trim(),
        String(body.address || '').trim(),
        String(body.notes || '').trim(),
        body.is_favorite ? 1 : 0
      )
      .run();
    const row = await env.DB.prepare('SELECT * FROM suppliers WHERE id = ?')
      .bind(res.meta?.last_row_id)
      .first();
    return jsonResponse({ supplier: normalizeSupplier(row) }, 201);
  }

  if ((request.method === 'PATCH' || request.method === 'PUT') && id) {
    const existing = await env.DB.prepare('SELECT * FROM suppliers WHERE id = ?').bind(id).first();
    if (!existing) return errorResponse('Không tìm thấy nhà cung cấp.', 404);

    const name = body.name !== undefined ? String(body.name).trim() : existing.name;
    if (!name) return errorResponse('Tên nhà cung cấp không được để trống.');

    await env.DB.prepare(`
      UPDATE suppliers
      SET name = ?, category = ?, contact_person = ?, phone = ?, email = ?, website = ?, address = ?, notes = ?, is_favorite = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
      WHERE id = ?
    `)
      .bind(
        name,
        body.category !== undefined ? String(body.category).trim() : existing.category,
        body.contact_person !== undefined ? String(body.contact_person).trim() : existing.contact_person,
        body.phone !== undefined ? String(body.phone).trim() : existing.phone,
        body.email !== undefined ? String(body.email).trim() : existing.email,
        body.website !== undefined ? String(body.website).trim() : existing.website,
        body.address !== undefined ? String(body.address).trim() : existing.address,
        body.notes !== undefined ? String(body.notes).trim() : existing.notes,
        body.is_favorite !== undefined ? (body.is_favorite ? 1 : 0) : existing.is_favorite,
        id
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM suppliers WHERE id = ?').bind(id).first();
    return jsonResponse({ supplier: normalizeSupplier(row) });
  }

  return errorResponse('Phương thức không được hỗ trợ.', 405);
}

// ---------- BOOKMARKS (VIDEO & WEB) ----------
function normalizeBookmark(row) {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    media_type: row.media_type,
    topic: row.topic || '',
    notes: row.notes || '',
    is_favorite: Boolean(row.is_favorite),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function handleBookmarks(request, env, id = null) {
  if (request.method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT * FROM bookmarks ORDER BY is_favorite DESC, id DESC'
    ).all();
    return jsonResponse({ bookmarks: (results || []).map(normalizeBookmark) });
  }

  if (request.method === 'DELETE' && id) {
    const res = await env.DB.prepare('DELETE FROM bookmarks WHERE id = ?').bind(id).run();
    if (!res.meta?.changes) return errorResponse('Không tìm thấy liên kết.', 404);
    return jsonResponse({ deleted: true, id });
  }

  const body = await readJsonBody(request);
  if (!body || typeof body !== 'object') return errorResponse('Dữ liệu không hợp lệ.');

  if (request.method === 'POST') {
    const title = String(body.title || '').trim();
    const url = String(body.url || '').trim();
    const mediaType = ALLOWED_MEDIA_TYPES.has(body.media_type) ? body.media_type : 'web';
    if (!title || !url) return errorResponse('Vui lòng nhập tiêu đề và đường dẫn URL.');

    const res = await env.DB.prepare(`
      INSERT INTO bookmarks (title, url, media_type, topic, notes, is_favorite)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
      .bind(
        title,
        url,
        mediaType,
        String(body.topic || '').trim(),
        String(body.notes || '').trim(),
        body.is_favorite ? 1 : 0
      )
      .run();
    const row = await env.DB.prepare('SELECT * FROM bookmarks WHERE id = ?')
      .bind(res.meta?.last_row_id)
      .first();
    return jsonResponse({ bookmark: normalizeBookmark(row) }, 201);
  }

  if ((request.method === 'PATCH' || request.method === 'PUT') && id) {
    const existing = await env.DB.prepare('SELECT * FROM bookmarks WHERE id = ?').bind(id).first();
    if (!existing) return errorResponse('Không tìm thấy liên kết.', 404);

    const title = body.title !== undefined ? String(body.title).trim() : existing.title;
    const url = body.url !== undefined ? String(body.url).trim() : existing.url;
    if (!title || !url) return errorResponse('Tiêu đề và URL không được để trống.');

    const mediaType =
      body.media_type !== undefined && ALLOWED_MEDIA_TYPES.has(body.media_type)
        ? body.media_type
        : existing.media_type;

    await env.DB.prepare(`
      UPDATE bookmarks
      SET title = ?, url = ?, media_type = ?, topic = ?, notes = ?, is_favorite = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
      WHERE id = ?
    `)
      .bind(
        title,
        url,
        mediaType,
        body.topic !== undefined ? String(body.topic).trim() : existing.topic,
        body.notes !== undefined ? String(body.notes).trim() : existing.notes,
        body.is_favorite !== undefined ? (body.is_favorite ? 1 : 0) : existing.is_favorite,
        id
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM bookmarks WHERE id = ?').bind(id).first();
    return jsonResponse({ bookmark: normalizeBookmark(row) });
  }

  return errorResponse('Phương thức không được hỗ trợ.', 405);
}

// ---------- LIFE EVENTS (BIRTHDAYS, WEDDINGS, FUNERALS) ----------
function normalizeLifeEvent(row) {
  return {
    id: row.id,
    person_name: row.person_name,
    event_type: row.event_type,
    event_date: row.event_date,
    calendar_type: row.calendar_type || 'solar',
    recur_yearly: Boolean(row.recur_yearly),
    phone: row.phone || '',
    gift_note: row.gift_note || '',
    notes: row.notes || '',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function handleLifeEvents(request, env, id = null) {
  if (request.method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT * FROM life_events ORDER BY event_date ASC, id DESC'
    ).all();
    return jsonResponse({ life_events: (results || []).map(normalizeLifeEvent) });
  }

  if (request.method === 'DELETE' && id) {
    const res = await env.DB.prepare('DELETE FROM life_events WHERE id = ?').bind(id).run();
    if (!res.meta?.changes) return errorResponse('Không tìm thấy sự kiện.', 404);
    return jsonResponse({ deleted: true, id });
  }

  const body = await readJsonBody(request);
  if (!body || typeof body !== 'object') return errorResponse('Dữ liệu không hợp lệ.');

  if (request.method === 'POST') {
    const personName = String(body.person_name || '').trim();
    const eventDate = String(body.event_date || '').trim();
    const eventType = ALLOWED_LIFE_EVENT_TYPES.has(body.event_type) ? body.event_type : 'birthday';
    const calendarType = ALLOWED_CALENDAR_TYPES.has(body.calendar_type) ? body.calendar_type : 'solar';
    if (!personName || !DATE_REGEX.test(eventDate)) {
      return errorResponse('Vui lòng nhập tên và ngày sự kiện hợp lệ (YYYY-MM-DD).');
    }

    const res = await env.DB.prepare(`
      INSERT INTO life_events (person_name, event_type, event_date, calendar_type, recur_yearly, phone, gift_note, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
      .bind(
        personName,
        eventType,
        eventDate,
        calendarType,
        body.recur_yearly === false ? 0 : 1,
        String(body.phone || '').trim(),
        String(body.gift_note || '').trim(),
        String(body.notes || '').trim()
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM life_events WHERE id = ?')
      .bind(res.meta?.last_row_id)
      .first();
    return jsonResponse({ life_event: normalizeLifeEvent(row) }, 201);
  }

  if ((request.method === 'PATCH' || request.method === 'PUT') && id) {
    const existing = await env.DB.prepare('SELECT * FROM life_events WHERE id = ?').bind(id).first();
    if (!existing) return errorResponse('Không tìm thấy sự kiện.', 404);

    const personName = body.person_name !== undefined ? String(body.person_name).trim() : existing.person_name;
    const eventDate = body.event_date !== undefined ? String(body.event_date).trim() : existing.event_date;
    if (!personName || !DATE_REGEX.test(eventDate)) {
      return errorResponse('Tên hoặc ngày sự kiện không hợp lệ.');
    }

    const eventType =
      body.event_type !== undefined && ALLOWED_LIFE_EVENT_TYPES.has(body.event_type)
        ? body.event_type
        : existing.event_type;
    const calendarType =
      body.calendar_type !== undefined && ALLOWED_CALENDAR_TYPES.has(body.calendar_type)
        ? body.calendar_type
        : existing.calendar_type;

    await env.DB.prepare(`
      UPDATE life_events
      SET person_name = ?, event_type = ?, event_date = ?, calendar_type = ?, recur_yearly = ?,
          phone = ?, gift_note = ?, notes = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
      WHERE id = ?
    `)
      .bind(
        personName,
        eventType,
        eventDate,
        calendarType,
        body.recur_yearly !== undefined ? (body.recur_yearly ? 1 : 0) : existing.recur_yearly,
        body.phone !== undefined ? String(body.phone).trim() : existing.phone,
        body.gift_note !== undefined ? String(body.gift_note).trim() : existing.gift_note,
        body.notes !== undefined ? String(body.notes).trim() : existing.notes,
        id
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM life_events WHERE id = ?').bind(id).first();
    return jsonResponse({ life_event: normalizeLifeEvent(row) });
  }

  return errorResponse('Phương thức không được hỗ trợ.', 405);
}

// ---------- PASSWORD VAULT ----------
function normalizeVaultItem(row) {
  return {
    id: row.id,
    app_name: row.app_name,
    username: row.username || '',
    password_enc: row.password_enc,
    url: row.url || '',
    category: row.category || 'other',
    notes: row.notes || '',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function handleVaultPin(request, env) {
  if (request.method === 'GET') {
    const hashRow = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'vault_pin_hash'").first();
    const hintRow = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'vault_pin_hint'").first();
    return jsonResponse({
      has_pin: Boolean(hashRow?.value),
      pin_hash: hashRow?.value || '',
      pin_hint: hintRow?.value || '',
    });
  }

  if (request.method === 'POST') {
    const body = await readJsonBody(request);
    const pinHash = String(body?.pin_hash || '').trim();
    const pinHint = String(body?.pin_hint || '').trim();
    if (!pinHash) return errorResponse('Thiếu mã băm PIN.');

    await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO app_settings (key, value) VALUES ('vault_pin_hash', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
      `).bind(pinHash),
      env.DB.prepare(`
        INSERT INTO app_settings (key, value) VALUES ('vault_pin_hint', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
      `).bind(pinHint),
    ]);

    return jsonResponse({ ok: true, has_pin: true, pin_hint: pinHint });
  }

  return errorResponse('Phương thức không được hỗ trợ.', 405);
}

async function handleVaultRekey(request, env) {
  const body = await readJsonBody(request);
  const newPinHash = String(body?.new_pin_hash || '').trim();
  const newPinHint = String(body?.new_pin_hint || '').trim();
  const items = Array.isArray(body?.items) ? body.items : [];
  if (!newPinHash) return errorResponse('Thiếu mã PIN mới.');

  const stmts = [
    env.DB.prepare(`
      INSERT INTO app_settings (key, value) VALUES ('vault_pin_hash', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
    `).bind(newPinHash),
    env.DB.prepare(`
      INSERT INTO app_settings (key, value) VALUES ('vault_pin_hint', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
    `).bind(newPinHint),
  ];

  for (const item of items) {
    if (item?.id && item?.password_enc) {
      stmts.push(
        env.DB.prepare(
          "UPDATE vault_items SET password_enc = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?"
        ).bind(String(item.password_enc), Number(item.id))
      );
    }
  }

  await env.DB.batch(stmts);
  return jsonResponse({ ok: true });
}

async function handleVault(request, env, id = null) {
  if (request.method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT * FROM vault_items ORDER BY app_name ASC, id DESC'
    ).all();
    return jsonResponse({ items: (results || []).map(normalizeVaultItem) });
  }

  if (request.method === 'DELETE' && id) {
    const res = await env.DB.prepare('DELETE FROM vault_items WHERE id = ?').bind(id).run();
    if (!res.meta?.changes) return errorResponse('Không tìm thấy tài khoản.', 404);
    return jsonResponse({ deleted: true, id });
  }

  const body = await readJsonBody(request);
  if (!body || typeof body !== 'object') return errorResponse('Dữ liệu không hợp lệ.');

  if (request.method === 'POST') {
    const appName = String(body.app_name || '').trim();
    const passwordEnc = String(body.password_enc || '').trim();
    if (!appName || !passwordEnc) return errorResponse('Vui lòng nhập tên ứng dụng và mật khẩu.');

    const res = await env.DB.prepare(`
      INSERT INTO vault_items (app_name, username, password_enc, url, category, notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
      .bind(
        appName,
        String(body.username || '').trim(),
        passwordEnc,
        String(body.url || '').trim(),
        String(body.category || 'other').trim(),
        String(body.notes || '').trim()
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM vault_items WHERE id = ?')
      .bind(res.meta?.last_row_id)
      .first();
    return jsonResponse({ item: normalizeVaultItem(row) }, 201);
  }

  if ((request.method === 'PATCH' || request.method === 'PUT') && id) {
    const existing = await env.DB.prepare('SELECT * FROM vault_items WHERE id = ?').bind(id).first();
    if (!existing) return errorResponse('Không tìm thấy tài khoản.', 404);

    const appName = body.app_name !== undefined ? String(body.app_name).trim() : existing.app_name;
    if (!appName) return errorResponse('Tên ứng dụng không được để trống.');

    await env.DB.prepare(`
      UPDATE vault_items
      SET app_name = ?, username = ?, password_enc = ?, url = ?, category = ?, notes = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
      WHERE id = ?
    `)
      .bind(
        appName,
        body.username !== undefined ? String(body.username).trim() : existing.username,
        body.password_enc !== undefined ? String(body.password_enc).trim() : existing.password_enc,
        body.url !== undefined ? String(body.url).trim() : existing.url,
        body.category !== undefined ? String(body.category).trim() : existing.category,
        body.notes !== undefined ? String(body.notes).trim() : existing.notes,
        id
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM vault_items WHERE id = ?').bind(id).first();
    return jsonResponse({ item: normalizeVaultItem(row) });
  }

  return errorResponse('Phương thức không được hỗ trợ.', 405);
}

// ---------- ROUTER ----------
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname.startsWith('/api/knowledge/')) {
      return handleKnowledge(request, env, url);
    }

    if (pathname.startsWith('/api/')) {
      if (pathname === '/api/health' && request.method === 'GET') {
        return jsonResponse({
          ok: true,
          database_bound: Boolean(env.DB),
          timestamp: new Date().toISOString(),
        });
      }

      if (!env.DB) {
        return errorResponse(
          'Chưa cấu hình binding D1 database ("DB") trong Cloudflare Worker.',
          500
        );
      }

      try {
        await ensureSchema(env.DB);

        if (pathname === '/api/tasks' && request.method === 'GET') {
          return await handleGetTasks(request, env);
        }
        if (pathname === '/api/tasks' && request.method === 'POST') {
          return await handleCreateTask(request, env);
        }
        if (pathname === '/api/tasks/summary' && request.method === 'GET') {
          return await handleGetSummary(request, env);
        }
        if (pathname === '/api/tasks/reschedule-overdue' && request.method === 'POST') {
          return await handleRescheduleOverdue(request, env);
        }
        const taskMatch = pathname.match(/^\/api\/tasks\/(\d+)$/);
        if (taskMatch) {
          const id = Number(taskMatch[1]);
          if (request.method === 'PATCH' || request.method === 'PUT') {
            return await handleUpdateTask(id, request, env);
          }
          if (request.method === 'DELETE') {
            return await handleDeleteTask(id, env);
          }
        }

        // Suppliers
        if (pathname === '/api/suppliers') return await handleSuppliers(request, env);
        const supplierMatch = pathname.match(/^\/api\/suppliers\/(\d+)$/);
        if (supplierMatch) return await handleSuppliers(request, env, Number(supplierMatch[1]));

        // Bookmarks
        if (pathname === '/api/bookmarks') return await handleBookmarks(request, env);
        const bookmarkMatch = pathname.match(/^\/api\/bookmarks\/(\d+)$/);
        if (bookmarkMatch) return await handleBookmarks(request, env, Number(bookmarkMatch[1]));

        // Life Events
        if (pathname === '/api/life-events') return await handleLifeEvents(request, env);
        const lifeMatch = pathname.match(/^\/api\/life-events\/(\d+)$/);
        if (lifeMatch) return await handleLifeEvents(request, env, Number(lifeMatch[1]));

        // Vault
        if (pathname === '/api/vault/pin') return await handleVaultPin(request, env);
        if (pathname === '/api/vault/rekey' && request.method === 'POST') {
          return await handleVaultRekey(request, env);
        }
        if (pathname === '/api/vault') return await handleVault(request, env);
        const vaultMatch = pathname.match(/^\/api\/vault\/(\d+)$/);
        if (vaultMatch) return await handleVault(request, env, Number(vaultMatch[1]));

        return errorResponse('API endpoint không tồn tại.', 404);
      } catch (err) {
        console.error('Worker API error:', err);
        return errorResponse(
          `Lỗi máy chủ khi truy vấn dữ liệu D1: ${err?.message || 'Không xác định'}`,
          500
        );
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
