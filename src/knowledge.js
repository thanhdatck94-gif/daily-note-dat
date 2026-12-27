import { createRemoteJWKSet, jwtVerify } from 'jose';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const FILE_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4']);
let signingKeys;
let signingIssuer;

async function isAuthorized(request, env, url) {
  if (env.KNOWLEDGE_LOCAL_DEV === '1' && ['localhost', '127.0.0.1'].includes(url.hostname)) return true;
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  const team = env.KNOWLEDGE_ACCESS_TEAM;
  const audience = env.KNOWLEDGE_ACCESS_AUD;
  if (!token || !audience || !/^[a-z0-9-]+$/.test(team || '')) return false;

  const issuer = 'https://' + team + '.cloudflareaccess.com';
  try {
    if (signingIssuer !== issuer) {
      signingKeys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer));
      signingIssuer = issuer;
    }
    const { payload } = await jwtVerify(token, signingKeys, {
      issuer,
      audience,
      algorithms: ['RS256'],
      requiredClaims: ['exp'],
    });
    return typeof payload.email === 'string' && payload.email.length > 0;
  } catch {
    return false;
  }
}

function fail(message, status = 400) {
  return Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

function reply(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

async function readFile(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_FILE_BYTES || !request.body) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_FILE_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return size ? new Blob(chunks).arrayBuffer() : null;
}

async function handleTopics(request, db, id) {
  if (request.method === 'GET' && !id) {
    const { results } = await db.prepare('SELECT id, name FROM knowledge_topics ORDER BY id').all();
    return reply({ topics: results });
  }
  if ((request.method !== 'POST' || id) && (request.method !== 'PATCH' || !id)) {
    return fail('Phương thức không được hỗ trợ.', 405);
  }
  const name = text((await request.json().catch(() => null))?.name, 80);
  if (!name) return fail('Nhập tên chủ đề.');
  const duplicate = await db.prepare('SELECT id FROM knowledge_topics WHERE name = ? AND id <> ?')
    .bind(name, id || 0).first();
  if (duplicate) return fail('Tên chủ đề đã tồn tại.', 409);
  if (id) {
    const result = await db.prepare('UPDATE knowledge_topics SET name = ? WHERE id = ?').bind(name, id).run();
    return result.meta.changes ? reply({ id, name }) : fail('Chủ đề không tồn tại.', 404);
  }
  const result = await db.prepare('INSERT INTO knowledge_topics (name) VALUES (?)').bind(name).run();
  return reply({ id: result.meta.last_row_id, name }, 201);
}

async function handleNotes(request, env, url, id) {
  const db = env.DB;
  if (request.method === 'GET') {
    if (id) {
      const note = await db.prepare('SELECT * FROM knowledge_notes WHERE id = ?').bind(id).first();
      if (!note) return fail('Ghi chú không tồn tại.', 404);
      const { results } = await db.prepare(
        'SELECT id, name, url, content_type, size FROM knowledge_attachments WHERE note_id = ? ORDER BY id'
      ).bind(id).all();
      return reply({ note, attachments: results, uploadsEnabled: Boolean(env.KNOWLEDGE_FILES) });
    }
    const topic = Number(url.searchParams.get('topic')) || 0;
    const query = text(url.searchParams.get('q'), 200);
    const { results } = await db.prepare(
      'SELECT id, topic_id, title, body, tags, pinned, updated_at FROM knowledge_notes WHERE ? = 0 OR topic_id = ? ORDER BY pinned DESC, updated_at DESC, id DESC'
    ).bind(topic, topic).all();
    const needle = query.toLocaleLowerCase('vi');
    const notes = results.filter((note) => [note.title, note.body, note.tags]
      .some((value) => value.toLocaleLowerCase('vi').includes(needle)))
      .map(({ body, ...note }) => ({ ...note, excerpt: body.slice(0, 150) }));
    return reply({ notes });
  }
  if (request.method === 'DELETE' && id) {
    const attachment = await db.prepare('SELECT id FROM knowledge_attachments WHERE note_id = ? LIMIT 1').bind(id).first();
    if (attachment) return fail('Hãy gỡ tài liệu đính kèm trước khi xóa ghi chú.', 409);
    const result = await db.prepare('DELETE FROM knowledge_notes WHERE id = ?').bind(id).run();
    return result.meta.changes ? reply({ id }) : fail('Ghi chú không tồn tại.', 404);
  }
  if ((request.method !== 'POST' || id) && (request.method !== 'PATCH' || !id)) {
    return fail('Phương thức không được hỗ trợ.', 405);
  }
  const body = await request.json().catch(() => null);
  const title = text(body?.title, 160);
  const topic = Number(body?.topic_id);
  if (!title || !Number.isSafeInteger(topic) || topic < 1) return fail('Nhập tiêu đề và chọn chủ đề.');
  if (!await db.prepare('SELECT id FROM knowledge_topics WHERE id = ?').bind(topic).first()) {
    return fail('Chủ đề không tồn tại.', 404);
  }
  const values = [topic, title, text(body.body, 50000), text(body.tags, 300), Number(body.pinned === true)];
  if (id) {
    const result = await db.prepare(
      "UPDATE knowledge_notes SET topic_id = ?, title = ?, body = ?, tags = ?, pinned = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"
    ).bind(...values, id).run();
    return result.meta.changes ? reply({ id }) : fail('Ghi chú không tồn tại.', 404);
  }
  const result = await db.prepare(
    'INSERT INTO knowledge_notes (topic_id, title, body, tags, pinned) VALUES (?, ?, ?, ?, ?)'
  ).bind(...values).run();
  return reply({ id: result.meta.last_row_id }, 201);
}

async function createAttachment(request, env, url, noteId) {
  if (!await env.DB.prepare('SELECT id FROM knowledge_notes WHERE id = ?').bind(noteId).first()) {
    return fail('Ghi chú không tồn tại.', 404);
  }
  if (request.headers.get('Content-Type') === 'application/json') {
    const body = await request.json().catch(() => null);
    let link;
    try {
      link = new URL(text(body?.url, 2000));
      if (!['https:', 'http:'].includes(link.protocol) || link.username || link.password) throw new Error();
    } catch {
      return fail('Nhập liên kết HTTP hoặc HTTPS hợp lệ.');
    }
    const result = await env.DB.prepare('INSERT INTO knowledge_attachments (note_id, name, url) VALUES (?, ?, ?)')
      .bind(noteId, text(body?.name, 160) || link.hostname, link.href).run();
    return reply({ id: result.meta.last_row_id }, 201);
  }

  if (!env.KNOWLEDGE_FILES) return fail('Kho tệp chưa được cấu hình.', 503);
  const contentType = request.headers.get('Content-Type');
  const name = text(url.searchParams.get('name'), 160).replace(/[\r\n]/g, ' ');
  if (!name || !FILE_TYPES.has(contentType)) return fail('Chọn PDF, ảnh JPG/PNG/WebP/GIF hoặc video MP4.', 415);
  const bytes = await readFile(request);
  if (!bytes) return fail('Tệp phải có nội dung và tối đa 20 MB.', 413);
  const key = crypto.randomUUID();
  await env.KNOWLEDGE_FILES.put(key, bytes);
  try {
    const result = await env.DB.prepare(
      'INSERT INTO knowledge_attachments (note_id, name, object_key, content_type, size) VALUES (?, ?, ?, ?, ?)'
    ).bind(noteId, name, key, contentType, bytes.byteLength).run();
    return reply({ id: result.meta.last_row_id }, 201);
  } catch (error) {
    await env.KNOWLEDGE_FILES.delete(key);
    throw error;
  }
}

async function handleAttachment(request, env, id) {
  const attachment = await env.DB.prepare('SELECT * FROM knowledge_attachments WHERE id = ?').bind(id).first();
  if (!attachment) return fail('Tài liệu không tồn tại.', 404);
  const bucket = env.KNOWLEDGE_FILES;
  if (attachment.object_key && !bucket) return fail('Kho tệp chưa được cấu hình.', 503);
  if (request.method === 'DELETE') {
    if (attachment.object_key) await bucket.delete(attachment.object_key);
    await env.DB.prepare('DELETE FROM knowledge_attachments WHERE id = ?').bind(id).run();
    return reply({ id });
  }
  if (request.method !== 'GET' || !attachment.object_key) return fail('Tệp không tồn tại.', 404);

  const safeFilename = encodeURIComponent(attachment.name).replace(/['()*]/g, (char) => {
    return '%' + char.charCodeAt(0).toString(16).toUpperCase();
  });
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Content-Type': attachment.content_type,
    'Content-Disposition': "inline; filename*=UTF-8''" + safeFilename,
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  });
  const rangeHeader = request.headers.get('Range');
  let options;
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    const size = attachment.size;
    const start = match?.[1] ? Number(match[1]) : Math.max(0, size - Number(match?.[2]));
    const end = match?.[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
    if (!match || start > end || !Number.isSafeInteger(start)) {
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    }
    options = { range: { offset: start, length: end - start + 1 } };
    headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
  }
  const object = await bucket.get(attachment.object_key, options);
  if (!object) return fail('Tệp không tồn tại.', 404);
  headers.set('Content-Length', String(options?.range.length ?? attachment.size));
  return new Response(object.body, { headers, status: options ? 206 : 200 });
}

export async function handleKnowledge(request, env, url) {
  if (!await isAuthorized(request, env, url)) return fail('Hãy mở ứng dụng qua đường dẫn đã bật Cloudflare Access.', 403);
  const origin = request.headers.get('Origin');
  if (request.method !== 'GET' && origin && origin !== url.origin) return fail('Yêu cầu không hợp lệ.', 403);
  if (!env.DB) return fail('Kho kiến thức chưa được cấu hình.', 503);

  try {
    const path = url.pathname.slice('/api/knowledge/'.length);
    const topics = /^topics(?:\/(\d+))?$/.exec(path);
    if (topics) return await handleTopics(request, env.DB, Number(topics[1]));
    const notes = /^notes(?:\/(\d+))?$/.exec(path);
    if (notes) return await handleNotes(request, env, url, Number(notes[1]));
    const attachments = /^notes\/(\d+)\/attachments$/.exec(path);
    if (attachments && request.method === 'POST') return await createAttachment(request, env, url, Number(attachments[1]));
    const file = /^attachments\/(\d+)$/.exec(path);
    if (file) return await handleAttachment(request, env, Number(file[1]));
    return fail('Không tìm thấy đường dẫn.', 404);
  } catch (error) {
    console.error('Knowledge request failed', error.message);
    return fail('Kho kiến thức chưa thể xử lý yêu cầu. Kiểm tra cấu hình và migration D1.', 500);
  }
}
