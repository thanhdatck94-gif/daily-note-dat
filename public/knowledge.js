const field = (id) => document.getElementById('knowledge' + id);
let topics = [];
let currentNote;
let listRequest = 0;
let detailRequest = 0;

async function api(path, options) {
  const response = await fetch('/api/knowledge/' + path, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'Không thể kết nối với Kho kiến thức.');
  return data;
}

function json(method, payload) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
}

function status(message, element = field('Status')) {
  element.textContent = message;
  element.hidden = !message;
}

function element(tag, content, className = '') {
  const node = document.createElement(tag);
  if (content) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function updateTopicSelections() {
  const filter = field('TopicFilter');
  const previous = filter.value || '0';
  filter.replaceChildren(new Option('Tất cả chủ đề', '0'), ...topics.map((topic) => new Option(topic.name, topic.id)));
  filter.value = filter.querySelector('option[value="' + previous + '"]') ? previous : '0';
  field('RenameTopic').disabled = filter.value === '0';
  field('Topic').replaceChildren(...topics.map((topic) => new Option(topic.name, topic.id)));
}

async function loadList() {
  const version = ++listRequest;
  const params = new URLSearchParams({ topic: field('TopicFilter').value, q: field('Search').value.trim() });
  try {
    const { notes } = await api('notes?' + params);
    if (version !== listRequest) return;
    status('');
    const rows = notes.map((note) => {
      const button = element('button', '', 'knowledge-note-row');
      button.type = 'button';
      button.dataset.noteId = note.id;
      const topic = topics.find((item) => item.id === note.topic_id);
      const meta = [note.pinned ? 'Đã ghim' : '', topic?.name, note.tags].filter(Boolean).join(' / ');
      button.append(element('strong', note.title), element('span', meta, 'knowledge-meta'));
      if (note.excerpt) button.append(element('span', note.excerpt, 'knowledge-excerpt'));
      return button;
    });
    field('NoteList').replaceChildren(...(rows.length ? rows : [element('p', 'Không tìm thấy ghi chú.', 'empty-state-sm')]));
  } catch (error) {
    if (version === listRequest) status(error.message);
  }
}

export async function openKnowledge() {
  if (currentNote) return;
  try {
    ({ topics } = await api('topics'));
    updateTopicSelections();
    await loadList();
  } catch (error) {
    status(error.message);
  }
}

function renderBody(body) {
  const fragment = document.createDocumentFragment();
  const fence = String.fromCharCode(96).repeat(3);
  let code = null;
  let list = null;
  const appendCode = () => {
    const block = element('div', '', 'knowledge-code');
    const copy = element('button', 'Sao chép', 'btn btn-ghost btn-sm');
    copy.type = 'button';
    const content = code.join('\n');
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(content);
        copy.textContent = 'Đã sao chép';
      } catch {
        status('Không thể sao chép. Bạn có thể chọn đoạn lệnh và sao chép thủ công.');
      }
    });
    const pre = element('pre');
    pre.append(element('code', content));
    block.append(copy, pre);
    fragment.append(block);
    code = null;
  };

  for (const line of body.split(/\r?\n/)) {
    if (line.trimStart().startsWith(fence)) {
      if (code) appendCode();
      else code = [];
      list = null;
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    const item = /^-\s+(.+)$/.exec(line);
    if (item) {
      if (!list) {
        list = element('ul');
        fragment.append(list);
      }
      list.append(element('li', item[1]));
      continue;
    }
    list = null;
    const heading = /^#{1,3}\s+(.+)$/.exec(line);
    if (heading) fragment.append(element('h4', heading[1]));
    else if (line.trim()) fragment.append(element('p', line));
  }
  if (code) appendCode();
  field('NoteBody').replaceChildren(fragment);
}

function renderAttachments(attachments, uploadsEnabled) {
  const rows = attachments.map((attachment) => {
    const row = element('div', '', 'knowledge-attachment');
    const url = '/api/knowledge/attachments/' + attachment.id;
    const link = element('a', attachment.name);
    link.href = attachment.url || url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const remove = element('button', 'Gỡ', 'btn btn-ghost btn-sm');
    remove.type = 'button';
    remove.dataset.attachmentId = attachment.id;
    remove.setAttribute('aria-label', 'Gỡ ' + attachment.name);
    const heading = element('div', '', 'knowledge-note-actions');
    heading.append(link, remove);
    row.append(heading);
    if (!attachment.url && attachment.content_type?.startsWith('image/')) {
      const image = element('img');
      image.src = url;
      image.alt = attachment.name;
      image.loading = 'lazy';
      row.append(image);
    } else if (!attachment.url && attachment.content_type === 'video/mp4') {
      const video = element('video');
      video.src = url;
      video.controls = true;
      video.preload = 'none';
      row.append(video);
    } else if (!attachment.url) {
      const download = element('a', 'Tải xuống', 'link-btn');
      download.href = url;
      download.download = attachment.name;
      row.append(download);
    }
    return row;
  });
  field('Attachments').replaceChildren(...(rows.length ? rows : [element('p', 'Chưa có tài liệu đính kèm.')]));
  field('FileForm').hidden = !uploadsEnabled;
  field('FileStatus').hidden = uploadsEnabled;
}

async function showNote(id, focus = true) {
  const version = ++detailRequest;
  const data = await api('notes/' + id);
  if (version !== detailRequest) return;
  currentNote = data.note;
  const topic = topics.find((item) => item.id === currentNote.topic_id);
  field('NoteTitle').textContent = currentNote.title;
  field('NoteMeta').textContent = [topic?.name, currentNote.tags].filter(Boolean).join(' / ');
  renderBody(currentNote.body);
  renderAttachments(data.attachments, data.uploadsEnabled);
  field('Library').hidden = true;
  field('Note').hidden = false;
  field('NewNote').hidden = true;
  if (focus) field('NoteTitle').focus();
}

function backToList() {
  ++detailRequest;
  currentNote = null;
  field('Library').hidden = false;
  field('Note').hidden = true;
  field('NewNote').hidden = false;
  field('LinkForm').reset();
  field('FileForm').reset();
  field('Search').focus();
  loadList();
}

function openEditor(note) {
  const form = field('EditorForm');
  form.reset();
  form.dataset.id = note?.id || '';
  field('EditorHeading').textContent = note ? 'Sửa ghi chú' : 'Tạo ghi chú';
  field('DeleteNote').hidden = !note;
  field('Topic').value = String(note?.topic_id || Number(field('TopicFilter').value) || topics[0].id);
  field('Title').value = note?.title || '';
  field('Tags').value = note?.tags || '';
  field('Body').value = note?.body || '';
  field('Pinned').checked = Boolean(note?.pinned);
  status('', form.querySelector('[role=status]'));
  field('Editor').showModal();
}

async function runAction(button, action, feedback = field('Status')) {
  button.disabled = true;
  status('', feedback);
  try {
    await action();
  } catch (error) {
    status(error.message, feedback);
  } finally {
    button.disabled = false;
  }
}

let searchTimer;
field('Search').addEventListener('input', () => {
  ++listRequest;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadList, 180);
});
field('TopicFilter').addEventListener('change', () => {
  field('RenameTopic').disabled = field('TopicFilter').value === '0';
  loadList();
});
field('NoteList').addEventListener('click', (event) => {
  const button = event.target.closest('[data-note-id]');
  if (button) runAction(button, () => showNote(button.dataset.noteId));
});
field('Back').addEventListener('click', backToList);
field('NewNote').addEventListener('click', () => {
  if (!topics.length) {
    status('Chưa tải được danh sách chủ đề. Mở lại mục Kiến thức để thử lại.');
    return;
  }
  openEditor();
});
field('Edit').addEventListener('click', () => openEditor(currentNote));

function openTopicEditor(topic) {
  field('TopicForm').dataset.id = topic?.id || '';
  field('TopicHeading').textContent = topic ? 'Đổi tên chủ đề' : 'Thêm chủ đề';
  field('TopicName').value = topic?.name || '';
  status('', field('TopicForm').querySelector('[role=status]'));
  field('TopicDialog').showModal();
}

field('NewTopic').addEventListener('click', () => openTopicEditor());
field('RenameTopic').addEventListener('click', () => {
  openTopicEditor(topics.find((topic) => topic.id === Number(field('TopicFilter').value)));
});
field('TopicForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const id = form.dataset.id;
  runAction(event.submitter, async () => {
    const saved = await api(id ? 'topics/' + id : 'topics', json(id ? 'PATCH' : 'POST', { name: field('TopicName').value }));
    if (id) topics = topics.map((topic) => topic.id === saved.id ? saved : topic);
    else topics.push(saved);
    updateTopicSelections();
    field('TopicFilter').value = saved.id;
    field('RenameTopic').disabled = false;
    field('TopicDialog').close();
    await loadList();
  }, form.querySelector('[role=status]'));
});
field('EditorForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const id = form.dataset.id;
  runAction(event.submitter, async () => {
    const saved = await api(id ? 'notes/' + id : 'notes', json(id ? 'PATCH' : 'POST', {
      title: field('Title').value,
      topic_id: Number(field('Topic').value),
      tags: field('Tags').value,
      body: field('Body').value,
      pinned: field('Pinned').checked,
    }));
    form.dataset.id = saved.id;
    field('DeleteNote').hidden = false;
    await showNote(saved.id, false);
    field('Editor').close();
    field('NoteTitle').focus();
  }, form.querySelector('[role=status]'));
});
field('DeleteNote').addEventListener('click', (event) => {
  if (!confirm('Xóa ghi chú này?')) return;
  runAction(event.currentTarget, async () => {
    await api('notes/' + field('EditorForm').dataset.id, { method: 'DELETE' });
    field('Editor').close();
    backToList();
  }, field('EditorForm').querySelector('[role=status]'));
});
document.querySelectorAll('[data-close-knowledge]').forEach((button) => {
  button.addEventListener('click', () => document.getElementById(button.dataset.closeKnowledge).close());
});

field('LinkForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const id = currentNote.id;
  runAction(event.submitter, async () => {
    await api('notes/' + id + '/attachments', json('POST', { name: field('LinkName').value, url: field('LinkUrl').value }));
    if (currentNote?.id !== id) return;
    form.reset();
    await showNote(id, false);
  });
});
field('FileForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const file = field('File').files[0];
  const id = currentNote.id;
  if (!file) return;
  runAction(event.submitter, async () => {
    if (file.size > 20 * 1024 * 1024) throw new Error('Tệp vượt quá giới hạn 20 MB.');
    await api('notes/' + id + '/attachments?name=' + encodeURIComponent(file.name), {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
    if (currentNote?.id !== id) return;
    form.reset();
    await showNote(id, false);
  });
});
field('Attachments').addEventListener('click', (event) => {
  const button = event.target.closest('[data-attachment-id]');
  if (!button || !confirm('Gỡ tài liệu này khỏi ghi chú?')) return;
  const id = currentNote.id;
  runAction(button, async () => {
    await api('attachments/' + button.dataset.attachmentId, { method: 'DELETE' });
    if (currentNote?.id === id) await showNote(id, false);
  });
});
