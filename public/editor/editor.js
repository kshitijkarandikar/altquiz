/* global Shapes */
// Quiz editor: reads and writes quizzes/<id>.json through the local API.

const main = document.getElementById('main');
const listEl = document.getElementById('quizList');
const toastEl = document.getElementById('toast');

let quizzes = [];
let current = null; // { id, originalId, idTouched, quiz }
let dirty = false;
let jsonMode = false;

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const imgSrc = (p) => (!p ? '' : /^(https?:|data:)/i.test(p) ? p : `/media?path=${encodeURIComponent(p)}`);
const slug = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
const newQuestion = () => ({ question: '', options: ['', '', '', ''], correct: 0, time: 20, image: '' });

function toast(msg, ok) {
  toastEl.textContent = msg;
  toastEl.className = `toast${ok ? ' ok' : ''}`;
  toastEl.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (toastEl.hidden = true), 3500);
}

function setDirty(d) {
  dirty = d;
  const s = document.getElementById('saveState');
  if (s) s.textContent = d ? 'Unsaved changes' : 'Saved';
  if (s) s.classList.toggle('dirty', d);
}

window.addEventListener('beforeunload', (e) => {
  if (dirty) e.preventDefault();
});

async function api(method, url, body, headers) {
  const res = await fetch(url, {
    method,
    headers: body && !(body instanceof Blob) ? { 'Content-Type': 'application/json', ...headers } : headers,
    body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((data.errors || ['Request failed'])[0]), { errors: data.errors || [] });
  return data;
}

// ---------- quiz list ----------

async function loadList() {
  quizzes = await api('GET', '/api/quizzes');
  listEl.innerHTML = quizzes
    .map(
      (q) => `
      <button class="quiz-item${current && current.originalId === q.id ? ' on' : ''}" data-id="${esc(q.id)}">
        <span class="qi-title">${esc(q.title)}</span>
        <span class="qi-meta">${q.errors.length ? '&#9888; has problems' : `${q.count} question${q.count === 1 ? '' : 's'}`}</span>
      </button>`
    )
    .join('') || '<div class="muted">No quizzes yet.</div>';
}

listEl.addEventListener('click', (e) => {
  const b = e.target.closest('.quiz-item');
  if (b) openQuiz(b.dataset.id);
});

document.getElementById('newQuiz').addEventListener('click', () => {
  if (dirty && !confirm('Discard your unsaved changes?')) return;
  current = { id: '', originalId: null, idTouched: false, quiz: { title: '', questions: [newQuestion()] } };
  jsonMode = false;
  renderEditor();
  setDirty(true);
  loadList();
  document.getElementById('title').focus();
});

async function openQuiz(id) {
  if (dirty && !confirm('Discard your unsaved changes?')) return;
  try {
    const quiz = await api('GET', `/api/quizzes/${encodeURIComponent(id)}`);
    quiz.title = quiz.title || '';
    quiz.questions = (Array.isArray(quiz.questions) ? quiz.questions : []).map((q) => ({ ...newQuestion(), ...q }));
    current = { id, originalId: id, idTouched: true, quiz };
    jsonMode = false;
    renderEditor();
    setDirty(false);
    loadList();
  } catch (e) {
    toast(e.message);
  }
}

// ---------- editor ----------

function renderEditor() {
  const q = current.quiz;
  main.innerHTML = `
    <div class="toolbar">
      <label class="file">File <span class="muted">quizzes/</span><input id="fileId" value="${esc(current.id)}" placeholder="my-quiz" spellcheck="false"><span class="muted">.json</span></label>
      <span id="saveState" class="save-state"></span>
      <div class="grow"></div>
      <button class="btn" id="jsonBtn">${jsonMode ? 'Form view' : 'JSON view'}</button>
      ${current.originalId ? '<button class="btn danger" id="deleteBtn">Delete</button>' : ''}
      <button class="btn primary" id="saveBtn">Save <kbd>&#8984;S</kbd></button>
    </div>
    <div id="errors" class="errors" hidden></div>
    ${
      jsonMode
        ? `<textarea id="json" class="json" spellcheck="false">${esc(JSON.stringify(cleanQuiz(q), null, 2))}</textarea>
           <div class="json-help muted">Edit the JSON, then switch back to the form view or save.</div>`
        : `<input id="title" class="title" placeholder="Quiz title" value="${esc(q.title)}">
           <div id="questions"></div>
           <button class="btn wide add" id="addQ">+ Add question</button>`
    }`;
  setDirty(dirty);
  document.getElementById('fileId').addEventListener('input', (e) => {
    current.id = e.target.value.trim();
    current.idTouched = true;
    setDirty(true);
  });
  document.getElementById('saveBtn').addEventListener('click', save);
  document.getElementById('jsonBtn').addEventListener('click', toggleJson);
  const del = document.getElementById('deleteBtn');
  if (del) del.addEventListener('click', removeQuiz);
  if (jsonMode) {
    document.getElementById('json').addEventListener('input', () => setDirty(true));
    return;
  }
  document.getElementById('title').addEventListener('input', (e) => {
    q.title = e.target.value;
    if (!current.idTouched) {
      current.id = slug(q.title);
      document.getElementById('fileId').value = current.id;
    }
    setDirty(true);
  });
  document.getElementById('addQ').addEventListener('click', () => {
    q.questions.push(newQuestion());
    renderQuestions();
    setDirty(true);
    const cards = document.querySelectorAll('.qcard');
    cards[cards.length - 1].scrollIntoView({ behavior: 'smooth', block: 'center' });
    cards[cards.length - 1].querySelector('.qtext').focus();
  });
  renderQuestions();
}

function renderQuestions() {
  const box = document.getElementById('questions');
  const qs = current.quiz.questions;
  box.innerHTML = qs
    .map((q, i) => {
      const n = q.options.length;
      const opts = q.options
        .map(
          (o, j) => `
          <label class="opt-ed" style="--c:${Shapes.COLORS[j]}">
            <input type="radio" name="correct-${i}" data-f="correct" data-o="${j}" ${q.correct === j ? 'checked' : ''} title="Mark as the right answer">
            <span class="shape-box">${Shapes.svg(j)}</span>
            <input class="otext" data-f="option" data-o="${j}" value="${esc(o)}" placeholder="Option ${j + 1}">
            <span class="right-tag">right answer</span>
          </label>`
        )
        .join('');
      return `
        <section class="qcard" data-i="${i}">
          <div class="qhead">
            <span class="qnum">Question ${i + 1}</span>
            <div class="qtools">
              <button class="mini" data-act="up" ${i === 0 ? 'disabled' : ''} title="Move up">&#8593;</button>
              <button class="mini" data-act="down" ${i === qs.length - 1 ? 'disabled' : ''} title="Move down">&#8595;</button>
              <button class="mini" data-act="dup" title="Duplicate">Copy</button>
              <button class="mini danger" data-act="del" ${qs.length === 1 ? 'disabled' : ''} title="Delete">Delete</button>
            </div>
          </div>
          <textarea class="qtext" data-f="question" rows="2" placeholder="Type the question">${esc(q.question)}</textarea>
          <div class="qrow">
            <div class="seg">
              <span>Options</span>
              <button data-act="opts2" class="${n === 2 ? 'on' : ''}">2</button>
              <button data-act="opts4" class="${n === 4 ? 'on' : ''}">4</button>
            </div>
            <label class="time">Time <input type="number" min="5" max="240" step="1" data-f="time" value="${esc(q.time)}"> seconds</label>
            <span class="muted hint">Tick the circle next to the right answer.</span>
          </div>
          <div class="opts-ed n${n}">${opts}</div>
          <div class="img-row">
            <div class="img-preview">${q.image ? `<img src="${esc(imgSrc(q.image))}" alt="" onerror="this.parentNode.classList.add('broken')">` : '<span>No image</span>'}</div>
            <div class="img-fields">
              <input class="img" data-f="image" value="${esc(q.image)}" placeholder="Image (optional): images/photo.jpg, /Users/me/pic.png or https://..." spellcheck="false">
              <div class="img-actions">
                <button class="btn small" data-act="upload">Upload image</button>
                ${q.image ? '<button class="btn small" data-act="noimg">Remove image</button>' : ''}
                <input type="file" accept="image/*" hidden>
              </div>
            </div>
          </div>
        </section>`;
    })
    .join('');
}

main.addEventListener('input', (e) => {
  const f = e.target.dataset.f;
  const card = e.target.closest('.qcard');
  if (!f || !card) return;
  const q = current.quiz.questions[Number(card.dataset.i)];
  if (f === 'question') q.question = e.target.value;
  if (f === 'option') q.options[Number(e.target.dataset.o)] = e.target.value;
  if (f === 'time') q.time = e.target.value === '' ? '' : Number(e.target.value);
  if (f === 'image') q.image = e.target.value.trim();
  setDirty(true);
});

main.addEventListener('change', (e) => {
  const card = e.target.closest('.qcard');
  if (!card) return;
  const i = Number(card.dataset.i);
  const q = current.quiz.questions[i];
  if (e.target.dataset.f === 'correct') {
    q.correct = Number(e.target.dataset.o);
    setDirty(true);
  }
  if (e.target.dataset.f === 'image') renderQuestions();
  if (e.target.type === 'file' && e.target.files[0]) upload(q, e.target.files[0]);
});

main.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  const card = e.target.closest('.qcard');
  if (!b || !card) return;
  const qs = current.quiz.questions;
  const i = Number(card.dataset.i);
  const q = qs[i];
  switch (b.dataset.act) {
    case 'up':
      [qs[i - 1], qs[i]] = [qs[i], qs[i - 1]];
      break;
    case 'down':
      [qs[i + 1], qs[i]] = [qs[i], qs[i + 1]];
      break;
    case 'dup':
      qs.splice(i + 1, 0, JSON.parse(JSON.stringify(q)));
      break;
    case 'del':
      if (!confirm(`Delete question ${i + 1}?`)) return;
      qs.splice(i, 1);
      break;
    case 'opts2':
      q.options = q.options.slice(0, 2);
      if (q.correct > 1) q.correct = 0;
      break;
    case 'opts4':
      while (q.options.length < 4) q.options.push('');
      break;
    case 'upload':
      card.querySelector('input[type=file]').click();
      return;
    case 'noimg':
      q.image = '';
      break;
    default:
      return;
  }
  renderQuestions();
  setDirty(true);
});

async function upload(q, file) {
  try {
    const res = await api('POST', '/api/images', file, { 'X-Filename': file.name });
    q.image = res.path;
    renderQuestions();
    setDirty(true);
    toast(`Image saved as quizzes/${res.path}`, true);
  } catch (e) {
    toast(e.message);
  }
}

// Turns the form model into the JSON file format.
function cleanQuiz(q) {
  return {
    title: q.title,
    questions: q.questions.map((x) => {
      const out = { question: x.question, options: x.options, correct: x.correct, time: x.time };
      if (x.image) out.image = x.image;
      return out;
    }),
  };
}

// Reads the JSON textarea back into the model. Returns false if it does not parse.
function readJson() {
  try {
    const parsed = JSON.parse(document.getElementById('json').value);
    current.quiz = {
      title: String(parsed.title ?? ''),
      questions: (Array.isArray(parsed.questions) ? parsed.questions : []).map((x) => ({ ...newQuestion(), ...x })),
    };
    return true;
  } catch (e) {
    showErrors([`The JSON does not parse: ${e.message}`]);
    return false;
  }
}

function toggleJson() {
  if (jsonMode && !readJson()) return;
  jsonMode = !jsonMode;
  renderEditor();
}

function showErrors(errors) {
  const box = document.getElementById('errors');
  if (!errors.length) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.innerHTML = `<b>Fix these before saving:</b><ul>${errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
}

async function save() {
  if (jsonMode && !readJson()) return;
  const id = current.id;
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(id)) {
    showErrors(['File name: use lowercase a to z, 0 to 9 and -, for example "friday-quiz".']);
    return;
  }
  if (id !== current.originalId && quizzes.some((q) => q.id === id) && !confirm(`quizzes/${id}.json already exists. Replace it?`)) return;
  try {
    await api('PUT', `/api/quizzes/${id}`, cleanQuiz(current.quiz));
    if (current.originalId && current.originalId !== id) {
      await api('DELETE', `/api/quizzes/${current.originalId}`).catch(() => {});
    }
    current.originalId = id;
    showErrors([]);
    setDirty(false);
    if (!document.getElementById('deleteBtn')) renderEditor();
    toast(`Saved quizzes/${id}.json`, true);
    loadList();
  } catch (e) {
    showErrors(e.errors && e.errors.length ? e.errors : [e.message]);
  }
}

async function removeQuiz() {
  if (!confirm(`Delete quizzes/${current.originalId}.json? This cannot be undone.`)) return;
  try {
    await api('DELETE', `/api/quizzes/${current.originalId}`);
    current = null;
    setDirty(false);
    main.innerHTML = '<div class="empty">Quiz deleted.</div>';
    loadList();
  } catch (e) {
    toast(e.message);
  }
}

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (current) save();
  }
});

loadList().catch(() => toast('Could not load the quiz list. Is the server running?'));
