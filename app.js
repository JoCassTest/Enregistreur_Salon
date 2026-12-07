import { db } from './db.js';
import { DEFAULT_CATEGORIES } from './questions.js';
import { TRENDS } from './trends.js';

// ---------- Utilitaires ----------
const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(s).padStart(2, '0');
};
const fmtDate = (ts) => new Date(ts).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const LANGS = { en: 'English', fr: 'Français', auto: 'Auto' };
const WHISPER_LANG = { en: 'english', fr: 'french', auto: 'auto' };
const MODELS = {
  'onnx-community/whisper-base': 'Whisper Base: rapide (~80 Mo)',
  'onnx-community/whisper-small': 'Whisper Small: plus précis, plus lent (~250 Mo)',
};
const LABEL_INTRO = -1, LABEL_FREE = -2;

function toast(msg, ms = 2500) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, ms);
}

// ---------- Réglages ----------
const settings = {
  get() {
    const s = JSON.parse(localStorage.getItem('settings') || '{}');
    return {
      model: s.model || 'onnx-community/whisper-base',
      device: s.device || 'auto',
      defaultLang: s.defaultLang || 'en',
      categories: s.categories || structuredClone(DEFAULT_CATEGORIES),
    };
  },
  set(patch) { localStorage.setItem('settings', JSON.stringify({ ...settings.get(), ...patch })); },
};

// ---------- Réseau ----------
function updateNet() { $('#netstatus').textContent = navigator.onLine ? '● En ligne' : '○ Hors ligne'; }
addEventListener('online', updateNet); addEventListener('offline', updateNet); updateNet();

// ---------- Écran allumé ----------
let wakeLock = null, wantWake = false;
async function keepAwake(on) {
  wantWake = on;
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (_) { /* ignore */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wantWake) keepAwake(true); });

// ---------- Routage ----------
let rec = null; // état de l'enregistrement en cours
addEventListener('hashchange', route);
addEventListener('beforeunload', (e) => { if (rec) { e.preventDefault(); e.returnValue = ''; } });

async function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [view, id] = h.split('/');
  if (rec && view !== 'rec') {
    if (!confirm("Un enregistrement est en cours. L'arrêter et l'enregistrer ?")) { location.hash = '#/rec/' + rec.stand.id; return; }
    await stopRecording();
  }
  window.scrollTo(0, 0);
  if (view === 'new') return viewNew();
  if (view === 'rec') return viewRec(id);
  if (view === 'stand') return viewStand(id);
  if (view === 'settings') return viewSettings();
  if (view === 'trends') return viewTrends();
  return viewHome();
}

// ---------- Accueil ----------
function statusBadge(s) {
  if (s.status === 'recording') return '<span class="badge rec">● En cours</span>';
  if (s.status === 'transcribed') return '<span class="badge ok">✓ Transcrit</span>';
  if (s.status === 'transcribing') return '<span class="badge todo">⏳ Transcription…</span>';
  if (s.audio) return '<span class="badge todo">🎙 À transcrire</span>';
  return '<span class="badge">Sans audio</span>';
}

async function viewHome() {
  const stands = (await db.allStands()).sort((a, b) => b.createdAt - a.createdAt);
  const todo = stands.filter((s) => s.audio && s.status !== 'transcribed').length;
  app.innerHTML = `
    <a class="btn accent block" href="#/new" style="font-size:18px;min-height:56px">＋ Nouveau stand</a>
    <div class="row between" style="margin:16px 0 8px">
      <h1 style="margin:0">Stands (${stands.length})</h1>
      <div class="row"><a class="btn secondary" href="#/trends">📈 Tendances</a><a class="btn secondary" href="#/settings">⚙️</a></div>
    </div>
    ${todo ? `<button id="all" class="block" style="margin-bottom:12px">📝 Transcrire les ${todo} stand(s) en attente</button>` : ''}
    ${stands.length ? stands.map((s) => `
      <a class="card standitem" href="#/stand/${s.id}">
        <div class="row between"><span class="name">${esc(s.name)}</span>${statusBadge(s)}</div>
        <div class="muted small">${esc(s.categoryEmoji || '')} ${esc(s.categoryLabel)} · ${fmtDate(s.createdAt)}${s.duration ? ' · ' + fmt(s.duration) : ''}${s.contact ? ' · ' + esc(s.contact) : ''}${trendEmojis(s)}</div>
      </a>`).join('') : `<div class="card empty muted">Aucun stand pour l'instant.<br>Touchez « Nouveau stand » pour commencer.</div>`}
    ${stands.length ? `
      <h2>Exporter</h2>
      <div class="row">
        <button class="secondary" id="md">📄 Compte rendu (Markdown)</button>
        <button class="secondary" id="csv">📊 Tableau (CSV)</button>
      </div>` : ''}
  `;
  $('#all')?.addEventListener('click', transcribeAll);
  $('#md')?.addEventListener('click', () => exportMarkdown(stands));
  $('#csv')?.addEventListener('click', () => exportCSV(stands));
}

// ---------- Nouveau stand ----------
function viewNew() {
  const st = settings.get();
  let cat = null, lang = st.defaultLang;
  app.innerHTML = `
    <h1>Nouveau stand</h1>
    <div class="stack">
      <div><label for="name">Nom du stand / de l'entreprise *</label><input id="name" type="text" autocomplete="off" placeholder="ex. Acme Robotics"></div>
      <div><label for="contact">Interlocuteur (facultatif)</label><input id="contact" type="text" autocomplete="off" placeholder="Nom, fonction"></div>
      <div><label>Catégorie *</label><div class="cat" id="cat">
        ${Object.entries(st.categories).map(([k, c]) => `<button data-k="${k}">${c.emoji} ${esc(c.label)}</button>`).join('')}
      </div></div>
      <div><label>Langue de la conversation</label><div class="seg" id="lang">
        ${Object.entries(LANGS).map(([k, l]) => `<button data-k="${k}" class="${k === lang ? 'on' : ''}">${l}</button>`).join('')}
      </div></div>
      <div class="consent">🗣️ Demandez l'accord avant d'enregistrer : <b>« Do you mind if I record our conversation? It's just for my notes. »</b></div>
      <button id="go" class="accent block" style="font-size:18px;min-height:56px" disabled>🎙️ Démarrer l'enregistrement</button>
      <button id="nogo" class="secondary block" disabled>Créer sans enregistrer</button>
    </div>`;
  const check = () => { const ok = $('#name').value.trim() && cat; $('#go').disabled = !ok; $('#nogo').disabled = !ok; };
  $('#name').addEventListener('input', check);
  $('#cat').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    cat = b.dataset.k; [...$('#cat').children].forEach((x) => x.classList.toggle('on', x === b)); check();
  });
  $('#lang').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    lang = b.dataset.k; [...$('#lang').children].forEach((x) => x.classList.toggle('on', x === b));
  });
  const create = async (startRec) => {
    const c = st.categories[cat];
    const stand = {
      id: uid(), name: $('#name').value.trim(), contact: $('#contact').value.trim(),
      category: cat, categoryLabel: c.label, categoryEmoji: c.emoji,
      questions: structuredClone(c.questions), lang, notes: '', createdAt: Date.now(),
      status: 'new', markers: [], answers: c.questions.map(() => ''),
    };
    await db.saveStand(stand);
    location.hash = startRec ? '#/rec/' + stand.id : '#/stand/' + stand.id;
  };
  $('#go').addEventListener('click', () => create(true));
  $('#nogo').addEventListener('click', () => create(false));
  $('#name').focus();
}

// ---------- Enregistrement ----------
function pickMime() {
  const c = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return c.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}
const elapsed = () => rec ? rec.acc + (rec.running ? (performance.now() - rec.since) / 1000 : 0) : 0;

async function viewRec(id) {
  const stand = await db.getStand(id);
  if (!stand) { location.hash = '#/'; return; }
  if (rec && rec.stand.id !== id) { location.hash = '#/rec/' + rec.stand.id; return; }

  app.innerHTML = `
    <div class="recbar">
      <div class="row between">
        <div><div style="font-weight:700">${esc(stand.name)}</div><div class="muted small">${esc(stand.categoryEmoji)} ${esc(stand.categoryLabel)} · ${LANGS[stand.lang]}</div></div>
        <div class="row"><span class="dot" id="dot"></span><span class="timer" id="timer">00:00</span></div>
      </div>
      <div class="row" style="margin-top:8px"><span class="small muted">Micro</span><div class="level"><div id="lvl"></div></div></div>
      <div class="row" style="margin-top:10px">
        <button id="pause" class="secondary" style="flex:1">⏸ Pause</button>
        <button id="stop" class="accent" style="flex:1">⏹ Terminer</button>
      </div>
    </div>
    <p class="small muted">Touchez une question <b>au moment où vous la posez</b> : la réponse qui suit lui sera rattachée.</p>
    <div id="qs">
      ${stand.questions.map((q, i) => `
        <button class="q" data-q="${i}">
          <span class="num">Q${i + 1}</span><span class="short">${esc(q.short)}</span>
          <span class="text">${esc(q.text)}</span><span class="when"></span>
        </button>`).join('')}
    </div>
    <div class="row">
      <button id="free" class="secondary" style="flex:1">💬 Hors questions</button>
      <button id="undo" class="secondary" style="flex:1">↶ Annuler dernier repère</button>
    </div>
    <h3>Notes rapides</h3>
    <textarea id="notes" placeholder="Prix entendu, nom du contact, à recontacter…">${esc(stand.notes)}</textarea>
  `;

  const paint = () => {
    const ms = rec ? rec.stand.markers : stand.markers;
    const last = ms.length ? ms[ms.length - 1].q : null;
    document.querySelectorAll('.q').forEach((b) => {
      const q = +b.dataset.q;
      const times = ms.filter((m) => m.q === q).map((m) => fmt(m.t));
      b.classList.toggle('asked', times.length > 0);
      b.classList.toggle('current', last === q);
      b.querySelector('.when').textContent = times.length ? '✓ posée à ' + times.join(', ') : '';
    });
    $('#free').style.outline = last === LABEL_FREE ? '3px solid var(--ok)' : '';
  };

  $('#qs').addEventListener('click', (e) => {
    const b = e.target.closest('.q'); if (!b || !rec) return;
    addMarker(+b.dataset.q); paint();
  });
  $('#free').addEventListener('click', () => { if (rec) { addMarker(LABEL_FREE); paint(); } });
  $('#undo').addEventListener('click', () => { if (rec && rec.stand.markers.length) { rec.stand.markers.pop(); persistRec(); paint(); } });
  $('#notes').addEventListener('input', (e) => { if (rec) { rec.stand.notes = e.target.value; persistRecSoon(); } });
  $('#pause').addEventListener('click', togglePause);
  $('#stop').addEventListener('click', async () => {
    const sid = rec?.stand.id || id;
    await stopRecording();
    location.hash = '#/stand/' + sid;
  });

  if (!rec) {
    if (stand.audio && !confirm('Ce stand a déjà un enregistrement. Le remplacer ?')) { location.hash = '#/stand/' + id; return; }
    try { await startRecording(stand); } catch (err) {
      app.innerHTML = `<div class="card"><h2>Micro indisponible</h2><p>${esc(err.message)}</p>
        <p class="muted small">Autorisez le micro pour ce site dans Chrome (icône 🔒 à gauche de l'adresse → Autorisations).</p>
        <a class="btn block" href="#/stand/${id}">Retour</a></div>`;
      return;
    }
  }
  rec.paint = paint;
  paint();
  tick();
}

function addMarker(q) {
  rec.stand.markers.push({ q, t: Math.round(elapsed() * 10) / 10 });
  if (navigator.vibrate) navigator.vibrate(30);
  persistRec();
}

let persistTimer;
function persistRecSoon() { clearTimeout(persistTimer); persistTimer = setTimeout(persistRec, 800); }
function persistRec() { if (rec) { rec.stand.duration = elapsed(); return db.saveStand(rec.stand); } }

async function startRecording(stand) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Ce navigateur ne permet pas l'enregistrement audio.");
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
  const mimeType = pickMime();
  const mr = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 48000 });
  await db.deleteChunks(stand.id);
  Object.assign(stand, { status: 'recording', markers: [], audio: null, mime: mr.mimeType || mimeType, duration: 0,
    transcript: '', segments: null, answers: stand.questions.map(() => ''), intro: '', other: '' });
  await db.saveStand(stand);

  rec = { stand, stream, mr, seq: 0, acc: 0, since: performance.now(), running: true, chunks: [], pending: [] };
  mr.ondataavailable = (e) => {
    if (e.data && e.data.size) {
      rec.chunks.push(e.data);
      rec.pending.push(db.addChunk(stand.id, rec.seq++, e.data));
    }
  };
  mr.start(2000); // un morceau toutes les 2 s, sauvegardé immédiatement

  // VU-mètre
  try {
    const ac = new AudioContext();
    const src = ac.createMediaStreamSource(stream);
    const an = ac.createAnalyser(); an.fftSize = 512; src.connect(an);
    const buf = new Uint8Array(an.fftSize);
    rec.ac = ac;
    rec.level = () => { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); return m / 128; };
  } catch (_) { rec.level = () => 0; }

  keepAwake(true);
  rec.saveInt = setInterval(persistRec, 5000);
}

function togglePause() {
  if (!rec) return;
  if (rec.running) {
    rec.mr.pause(); rec.acc = elapsed(); rec.running = false;
    $('#pause').textContent = '▶ Reprendre';
  } else {
    rec.mr.resume(); rec.since = performance.now(); rec.running = true;
    $('#pause').textContent = '⏸ Pause';
  }
}

function tick() {
  if (!rec) return;
  const t = $('#timer'); if (t) t.textContent = fmt(elapsed());
  const d = $('#dot'); if (d) d.classList.toggle('live', rec.running);
  const l = $('#lvl'); if (l) l.style.width = Math.min(100, (rec.running ? rec.level() : 0) * 180) + '%';
  requestAnimationFrame(tick);
}

async function stopRecording() {
  if (!rec) return;
  const r = rec;
  const dur = elapsed();
  clearInterval(r.saveInt);
  await new Promise((res) => { r.mr.onstop = res; try { r.mr.stop(); } catch (_) { res(); } });
  r.stream.getTracks().forEach((t) => t.stop());
  try { r.ac?.close(); } catch (_) { /* ignore */ }
  await Promise.allSettled(r.pending);
  rec = null;
  keepAwake(false);
  const s = r.stand;
  s.audio = new Blob(r.chunks, { type: s.mime || 'audio/webm' });
  s.duration = dur;
  s.status = 'recorded';
  await db.saveStand(s);
  await db.deleteChunks(s.id);
  toast('Enregistrement sauvegardé sur le téléphone ✓');
}

// Récupère un enregistrement interrompu (app fermée, plantage…)
async function recoverInterrupted() {
  for (const s of await db.allStands()) {
    if (s.status === 'recording') {
      const chunks = await db.getChunks(s.id);
      if (chunks.length) {
        s.audio = new Blob(chunks.sort((a, b) => a.seq - b.seq).map((c) => c.blob), { type: s.mime || 'audio/webm' });
        s.status = 'recorded';
        await db.saveStand(s); await db.deleteChunks(s.id);
        toast(`Enregistrement de « ${s.name} » récupéré`);
      } else { s.status = 'new'; await db.saveStand(s); }
    } else if (s.status === 'transcribing') {
      s.status = 'recorded'; await db.saveStand(s);
    }
  }
}

// ---------- Fiche stand ----------
async function viewStand(id) {
  const s = await db.getStand(id);
  if (!s) { location.hash = '#/'; return; }
  const audioUrl = s.audio ? URL.createObjectURL(s.audio) : null;
  const markers = [...(s.markers || [])].sort((a, b) => a.t - b.t);
  app.innerHTML = `
    <a href="#/" class="small">← Tous les stands</a>
    <div class="row between" style="margin-top:6px"><h1 style="margin:0">${esc(s.name)}</h1>${statusBadge(s)}</div>
    <div class="muted small">${esc(s.categoryEmoji)} ${esc(s.categoryLabel)} · ${fmtDate(s.createdAt)} · ${LANGS[s.lang]}${s.contact ? ' · ' + esc(s.contact) : ''}</div>

    ${s.audio ? `
      <div class="card" style="margin-top:12px">
        <audio controls src="${audioUrl}" preload="metadata"></audio>
        <div class="small muted" style="margin-top:6px">Durée ${fmt(s.duration)} · ${(s.audio.size / 1e6).toFixed(1)} Mo ·
          ${markers.length ? markers.map((m) => `<a href="#" data-t="${m.t}">${labelOf(s, m.q, true)} ${fmt(m.t)}</a>`).join(' · ') : 'aucun repère de question'}</div>
      </div>
      <div class="card" id="tbox">
        ${s.status === 'transcribed'
          ? `<div class="row between"><span class="small muted">Transcrit le ${fmtDate(s.transcribedAt)} (${esc((s.model || '').split('/').pop())})</span><button class="link" id="tr">Relancer</button></div>`
          : `<button id="tr" class="block">📝 Transcrire maintenant</button>
             <p class="small muted" style="margin:8px 0 0">La transcription se fait sur le téléphone. La 1ʳᵉ fois, le modèle Whisper est téléchargé (≈80 Mo, en Wi-Fi de préférence).</p>`}
        <div id="tprog" hidden style="margin-top:10px"><div class="progress"><div id="tbar"></div></div><div class="small muted" id="ttext" style="margin-top:6px"></div></div>
      </div>` : `
      <div class="card" style="margin-top:12px"><p class="muted">Pas encore d'enregistrement.</p></div>`}

    <h2>Réponses aux 5 questions</h2>
    ${!markers.length && s.status === 'transcribed' ? '<p class="small muted">Aucune question n\'a été marquée pendant l\'enregistrement : tout est dans le transcript complet ci-dessous. Vous pouvez copier les réponses dans les champs.</p>' : ''}
    ${s.questions.map((q, i) => `
      <div class="qa">
        <div><b>Q${i + 1} · ${esc(q.short)}</b></div>
        <div class="qtext">${esc(q.text)}</div>
        <textarea data-a="${i}" placeholder="${s.status === 'transcribed' ? 'Pas de réponse détectée' : 'Rempli automatiquement après transcription (modifiable)'}">${esc(s.answers?.[i] || '')}</textarea>
      </div>`).join('')}

    <h2>Tendances illustrées</h2>
    <div class="chips" id="tchips">
      ${TRENDS.map((t) => `<button class="chip ${(s.trends || []).includes(t.id) ? 'on' : ''}" data-trend="${t.id}">${t.emoji} ${esc(t.title)}</button>`).join('')}
    </div>

    <h2>Notes</h2>
    <textarea id="notes" placeholder="Vos notes">${esc(s.notes)}</textarea>

    ${s.transcript ? `<details class="card" style="margin-top:16px"><summary>Transcript complet</summary><pre class="transcript">${esc(s.transcript)}</pre></details>` : ''}

    <h2>Actions</h2>
    <div class="stack">
      <div class="row">
        <button class="secondary" id="share">📤 Partager la fiche</button>
        ${s.audio ? '<button class="secondary" id="dl">⬇️ Fichier audio</button>' : ''}
      </div>
      <a class="btn secondary block" href="#/rec/${s.id}">🎙️ ${s.audio ? 'Ré-enregistrer (remplace l\'audio)' : 'Enregistrer'}</a>
      <button class="danger block" id="del">🗑 Supprimer ce stand</button>
    </div>
  `;

  const audioEl = $('audio');
  app.querySelectorAll('[data-t]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault(); audioEl.currentTime = +a.dataset.t; audioEl.play();
  }));
  let saveT;
  const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(() => db.saveStand(s), 500); };
  app.querySelectorAll('[data-a]').forEach((t) => t.addEventListener('input', () => { s.answers[+t.dataset.a] = t.value; saveSoon(); }));
  $('#notes').addEventListener('input', (e) => { s.notes = e.target.value; saveSoon(); });
  $('#tchips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    const set = new Set(s.trends || []);
    set.has(b.dataset.trend) ? set.delete(b.dataset.trend) : set.add(b.dataset.trend);
    s.trends = [...set]; b.classList.toggle('on'); db.saveStand(s);
  });
  $('#tr')?.addEventListener('click', async () => {
    if (s.status === 'transcribed' && !confirm('Relancer la transcription ? Les réponses modifiées à la main seront remplacées.')) return;
    $('#tr').disabled = true;
    try { await transcribeStand(s.id, progressUI()); toast('Transcription terminée ✓'); }
    catch (err) { alert(friendlyError(err)); }
    if (location.hash === '#/stand/' + s.id) viewStand(s.id);
  });
  $('#share').addEventListener('click', () => shareText(`${s.name}.md`, standMarkdown(s)));
  $('#dl')?.addEventListener('click', () => download(s.audio, `${safeName(s.name)}.${extOf(s.mime)}`));
  $('#del').addEventListener('click', async () => {
    if (!confirm(`Supprimer « ${s.name} » et son enregistrement ?`)) return;
    await db.deleteStand(s.id); location.hash = '#/';
  });
}

function labelOf(s, q, short) {
  if (q === LABEL_INTRO) return 'Introduction';
  if (q === LABEL_FREE) return 'Hors questions';
  return short ? 'Q' + (q + 1) : `Q${q + 1} · ${s.questions[q].short}`;
}

function progressUI() {
  const box = $('#tprog'); if (box) box.hidden = false;
  return (pct, text) => {
    const b = $('#tbar'), t = $('#ttext');
    if (b) b.style.width = Math.round(pct * 100) + '%';
    if (t) t.textContent = text;
  };
}

// ---------- Transcription (Whisper dans un Worker) ----------
let worker = null, jobHandler = null;
function getWorker() {
  if (!worker) {
    worker = new Worker('worker.js', { type: 'module' });
    worker.onmessage = (e) => jobHandler && jobHandler(e.data);
    worker.onerror = (e) => jobHandler && jobHandler({ type: 'error', message: e.message || 'Erreur du moteur de transcription' });
  }
  return worker;
}

async function decodeTo16k(blob) {
  const buf = await blob.arrayBuffer();
  let audio;
  try {
    const ac = new AudioContext({ sampleRate: 16000 });
    audio = await ac.decodeAudioData(buf.slice(0));
    ac.close();
  } catch (_) {
    const ac = new AudioContext();
    const dec = await ac.decodeAudioData(buf.slice(0));
    ac.close();
    const off = new OfflineAudioContext(1, Math.ceil(dec.duration * 16000), 16000);
    const src = off.createBufferSource(); src.buffer = dec; src.connect(off.destination); src.start();
    audio = await off.startRendering();
  }
  if (audio.numberOfChannels === 1) return audio.getChannelData(0);
  const a = audio.getChannelData(0), b = audio.getChannelData(1), out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = (a[i] + b[i]) / 2;
  return out;
}

function buildSegments(s, totalSec) {
  const ms = [...(s.markers || [])].sort((a, b) => a.t - b.t);
  const bounds = [{ q: LABEL_INTRO, t: 0 }, ...ms];
  return bounds.map((b, i) => ({ q: b.q, start: b.t, end: i + 1 < bounds.length ? bounds[i + 1].t : totalSec }))
    .filter((x) => x.end - x.start > 0.3);
}

function friendlyError(err) {
  const m = String(err?.message || err);
  if (/fetch|network|load/i.test(m)) return 'Impossible de télécharger le modèle Whisper. Vérifiez la connexion (Wi-Fi conseillé) et réessayez.\n\nDétail : ' + m;
  if (/memory|allocation|OOM/i.test(m)) return 'Mémoire insuffisante. Dans Réglages, choisissez « Whisper Base » et le moteur « CPU », puis réessayez.\n\nDétail : ' + m;
  return 'Erreur de transcription : ' + m + '\n\nAstuce : dans Réglages, essayez le moteur « CPU ».';
}

let busy = false;
async function transcribeStand(id, onProgress = () => {}) {
  if (busy) throw new Error('Une transcription est déjà en cours');
  busy = true;
  const st = settings.get();
  const s = await db.getStand(id);
  try {
    s.status = 'transcribing'; await db.saveStand(s);
    keepAwake(true);
    onProgress(0, "Décodage de l'audio…");
    const pcm = await decodeTo16k(s.audio);
    const total = pcm.length / 16000;
    const segs = buildSegments(s, total);
    const payload = segs.map((x) => ({ q: x.q, audio: pcm.slice(Math.floor(x.start * 16000), Math.floor(x.end * 16000)) }));
    const weights = segs.map((x) => x.end - x.start);
    const sumW = weights.reduce((a, b) => a + b, 0) || 1;
    const t0 = performance.now();

    const results = await new Promise((resolve, reject) => {
      let doneW = 0;
      jobHandler = (m) => {
        if (m.type === 'download') onProgress(m.total ? m.loaded / m.total : 0, `Téléchargement du modèle : ${(m.loaded / 1e6).toFixed(0)} / ${(m.total / 1e6).toFixed(0)} Mo`);
        else if (m.type === 'status') onProgress(0, m.text);
        else if (m.type === 'ready') onProgress(0, `Modèle prêt (${m.device === 'webgpu' ? 'GPU' : 'CPU'}). Transcription…`);
        else if (m.type === 'segment-start') {
          const spent = (performance.now() - t0) / 1000;
          onProgress(doneW / sumW, `Transcription : partie ${m.index + 1} / ${m.count}${doneW ? ` · ~${fmt(spent * (sumW - doneW) / doneW)} restantes` : ''}`);
        } else if (m.type === 'segment-done') { doneW += weights[m.index]; onProgress(doneW / sumW, `Partie ${m.index + 1} / ${m.count} terminée`); }
        else if (m.type === 'done') resolve(m.results);
        else if (m.type === 'error') reject(new Error(m.message));
      };
      getWorker().postMessage(
        { type: 'transcribe', id, model: st.model, device: st.device, language: WHISPER_LANG[s.lang], segments: payload },
        payload.map((p) => p.audio.buffer),
      );
    });

    const answers = s.questions.map(() => []);
    const intro = [], other = [];
    const lines = [];
    segs.forEach((x, i) => {
      const txt = results[i] || '';
      lines.push(`[${fmt(x.start)}] ${labelOf(s, x.q)}\n${txt || '(rien de détecté)'}`);
      if (!txt) return;
      if (x.q >= 0) answers[x.q].push(txt);
      else if (x.q === LABEL_INTRO) intro.push(txt);
      else other.push(txt);
    });
    Object.assign(s, {
      answers: answers.map((a) => a.join('\n\n')), intro: intro.join('\n\n'), other: other.join('\n\n'),
      transcript: lines.join('\n\n'), status: 'transcribed', transcribedAt: Date.now(), model: st.model,
    });
    await db.saveStand(s);
    onProgress(1, 'Terminé');
  } catch (err) {
    s.status = 'recorded'; await db.saveStand(s);
    throw err;
  } finally {
    busy = false; jobHandler = null; keepAwake(false);
  }
}

async function transcribeAll() {
  const list = (await db.allStands()).filter((s) => s.audio && s.status !== 'transcribed').sort((a, b) => a.createdAt - b.createdAt);
  app.innerHTML = `<h1>Transcription de ${list.length} stand(s)</h1>
    <p class="small muted">Gardez l'app ouverte et l'écran allumé (il reste allumé automatiquement). Branchez le téléphone si possible.</p>
    <div id="items">${list.map((s) => `<div class="card" id="it-${s.id}"><b>${esc(s.name)}</b><div class="progress" style="margin-top:8px"><div></div></div><div class="small muted">En attente</div></div>`).join('')}</div>
    <a class="btn secondary block" href="#/">Retour</a>`;
  for (const s of list) {
    const el = $('#it-' + s.id); if (!el) break;
    const bar = el.querySelector('.progress > div'), txt = el.querySelector('.small');
    try {
      await transcribeStand(s.id, (p, t) => { bar.style.width = Math.round(p * 100) + '%'; txt.textContent = t; });
      txt.textContent = '✓ Terminé';
    } catch (err) { txt.textContent = '✗ ' + friendlyError(err); }
  }
  toast('Transcriptions terminées');
}

// ---------- Export ----------
const safeName = (n) => n.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'stand';
const extOf = (mime = '') => mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';

function standMarkdown(s) {
  let md = `## ${s.name}\n\n`;
  md += `- **Catégorie :** ${s.categoryLabel}\n- **Date :** ${fmtDate(s.createdAt)}\n`;
  if (s.contact) md += `- **Interlocuteur :** ${s.contact}\n`;
  if (s.duration) md += `- **Durée :** ${fmt(s.duration)}\n`;
  md += '\n';
  s.questions.forEach((q, i) => {
    md += `### Q${i + 1}. ${q.short}\n*${q.text}*\n\n${(s.answers?.[i] || '_(pas de réponse)_').trim()}\n\n`;
  });
  if (s.trends?.length) md += `**Tendances illustrées :** ${trendTitles(s).join(' · ')}\n\n`;
  if (s.notes) md += `### Notes\n${s.notes}\n\n`;
  if (s.transcript) md += `<details><summary>Transcript complet</summary>\n\n${s.transcript}\n\n</details>\n\n`;
  return md;
}

function exportMarkdown(stands) {
  const sorted = [...stands].sort((a, b) => a.createdAt - b.createdAt);
  const md = `# Compte rendu du salon\n\n_${sorted.length} stands · export du ${fmtDate(Date.now())}_\n\n` + trendsMarkdown(sorted) + '\n---\n\n# Fiches stands\n\n' + sorted.map(standMarkdown).join('\n---\n\n');
  shareText('compte-rendu-salon.md', md);
}

function exportCSV(stands) {
  const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const rows = [['Stand', 'Catégorie', 'Interlocuteur', 'Date', 'Durée', ...[1, 2, 3, 4, 5].flatMap((n) => [`Q${n}`, `Réponse ${n}`]), 'Tendances', 'Notes']];
  for (const s of [...stands].sort((a, b) => a.createdAt - b.createdAt)) {
    rows.push([s.name, s.categoryLabel, s.contact, fmtDate(s.createdAt), fmt(s.duration),
      ...s.questions.flatMap((x, i) => [x.short, s.answers?.[i] || '']), trendTitles(s).join(', '), s.notes]);
  }
  const csv = '﻿' + rows.map((r) => r.map(q).join(';')).join('\r\n');
  download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'salon-stands.csv');
}

async function shareText(filename, text) {
  const file = new File([text], filename, { type: 'text/markdown' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  download(file, filename);
}

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// ---------- Tendances ----------
const trendNotes = {
  get: () => JSON.parse(localStorage.getItem('trendNotes') || '{}'),
  set: (id, text) => { const n = trendNotes.get(); n[id] = text; localStorage.setItem('trendNotes', JSON.stringify(n)); },
};
const trendTitles = (s) => TRENDS.filter((t) => (s.trends || []).includes(t.id)).map((t) => t.title);
const trendEmojis = (s) => {
  const e = TRENDS.filter((t) => (s.trends || []).includes(t.id)).map((t) => t.emoji).join('');
  return e ? ' · ' + e : '';
};

async function viewTrends() {
  const stands = (await db.allStands()).sort((a, b) => a.createdAt - b.createdAt);
  const notes = trendNotes.get();
  const covered = TRENDS.filter((t) => (notes[t.id] || '').trim() || stands.some((s) => (s.trends || []).includes(t.id))).length;
  app.innerHTML = `
    <a href="#/" class="small">← Tous les stands</a>
    <h1 style="margin-top:6px">Les 7 tendances du salon</h1>
    <div class="row between small muted" style="margin-bottom:6px"><span>${covered} / 7 tendances illustrées</span><button class="link" id="exp">📄 Exporter</button></div>
    <div class="progress" style="margin-bottom:16px"><div style="width:${(covered / 7) * 100}%"></div></div>
    ${TRENDS.map((t, i) => {
      const linked = stands.filter((s) => (s.trends || []).includes(t.id));
      const others = stands.filter((s) => !(s.trends || []).includes(t.id));
      return `
      <div class="card trend" data-id="${t.id}">
        <div class="trendhead"><span class="tnum">${i + 1}</span><div><div class="ttitle">${t.emoji} ${esc(t.title)}</div>
          <div class="small muted">À repérer : ${esc(t.hint)}</div></div></div>
        <div class="chips" style="margin:10px 0">
          ${linked.map((s) => `<span class="chip on"><a href="#/stand/${s.id}">${esc(s.name)}</a><button class="x" data-unlink="${s.id}" aria-label="Retirer">×</button></span>`).join('')}
          ${others.length ? `<select class="link-stand"><option value="">＋ Relier un stand…</option>${others.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>` : ''}
        </div>
        <textarea data-notes="${t.id}" placeholder="Exemples vus, chiffres, citations, signaux faibles…">${esc(notes[t.id] || '')}</textarea>
      </div>`;
    }).join('')}
  `;
  const byId = Object.fromEntries(stands.map((s) => [s.id, s]));
  const toggle = async (sid, tid, on) => {
    const s = byId[sid]; const set = new Set(s.trends || []);
    on ? set.add(tid) : set.delete(tid); s.trends = [...set];
    await db.saveStand(s); const y = scrollY; await viewTrends(); scrollTo(0, y);
  };
  app.querySelectorAll('.link-stand').forEach((sel) => sel.addEventListener('change', () => {
    if (sel.value) toggle(sel.value, sel.closest('.trend').dataset.id, true);
  }));
  app.querySelectorAll('[data-unlink]').forEach((b) => b.addEventListener('click', () => toggle(b.dataset.unlink, b.closest('.trend').dataset.id, false)));
  const timers = {};
  app.querySelectorAll('[data-notes]').forEach((ta) => ta.addEventListener('input', () => {
    clearTimeout(timers[ta.dataset.notes]);
    timers[ta.dataset.notes] = setTimeout(() => trendNotes.set(ta.dataset.notes, ta.value), 300);
  }));
  $('#exp').addEventListener('click', () => shareText('tendances-salon.md', `# Les 7 tendances du salon\n\n${trendsMarkdown(stands)}`));
}

function trendsMarkdown(stands) {
  const notes = trendNotes.get();
  return '## Les 7 tendances\n\n' + TRENDS.map((t, i) => {
    const linked = stands.filter((s) => (s.trends || []).includes(t.id)).map((s) => s.name);
    let md = `### ${i + 1}. ${t.title}\n`;
    md += `**Stands qui l'illustrent :** ${linked.length ? linked.join(', ') : '_aucun_'}\n\n`;
    md += `${(notes[t.id] || '').trim() || '_(pas de notes)_'}\n\n`;
    return md;
  }).join('');
}

// ---------- Réglages ----------
async function viewSettings() {
  const st = settings.get();
  let est = '';
  try {
    const e = await navigator.storage.estimate();
    est = `${(e.usage / 1e6).toFixed(0)} Mo utilisés sur ${(e.quota / 1e9).toFixed(1)} Go disponibles`;
  } catch (_) { /* ignore */ }
  const persisted = await navigator.storage?.persisted?.();
  app.innerHTML = `
    <a href="#/" class="small">← Retour</a>
    <h1>Réglages</h1>

    <div class="card stack">
      <h3 style="margin:0">Transcription (Whisper sur le téléphone)</h3>
      <div><label for="model">Modèle</label><select id="model">
        ${Object.entries(MODELS).map(([k, l]) => `<option value="${k}" ${k === st.model ? 'selected' : ''}>${l}</option>`).join('')}
      </select></div>
      <div><label for="device">Moteur de calcul</label><select id="device">
        <option value="auto" ${st.device === 'auto' ? 'selected' : ''}>Automatique (GPU si possible, sinon CPU)</option>
        <option value="webgpu" ${st.device === 'webgpu' ? 'selected' : ''}>GPU (WebGPU)</option>
        <option value="wasm" ${st.device === 'wasm' ? 'selected' : ''}>CPU (le plus compatible)</option>
      </select></div>
      <div><label>Langue par défaut des nouveaux stands</label><div class="seg" id="dlang">
        ${Object.entries(LANGS).map(([k, l]) => `<button data-k="${k}" class="${k === st.defaultLang ? 'on' : ''}">${l}</button>`).join('')}
      </div></div>
      <button id="preload" class="block">⬇️ Télécharger le modèle maintenant</button>
      <p class="small muted" style="margin:0">À faire en Wi-Fi avant le salon : la transcription marchera ensuite même hors connexion.</p>
      <div id="pp" hidden><div class="progress"><div id="pbar"></div></div><div class="small muted" id="ptext"></div></div>
    </div>

    <div class="card stack">
      <h3 style="margin:0">Stockage</h3>
      <div class="small muted">${est}</div>
      <div class="small">${persisted ? '✓ Stockage protégé : Chrome ne supprimera pas vos enregistrements.' : 'Stockage non protégé.'}</div>
      ${persisted ? '' : '<button id="persist" class="secondary">🔒 Protéger le stockage</button>'}
    </div>

    <h2>Questions par catégorie</h2>
    <p class="small muted">Les modifications s'appliquent aux nouveaux stands.</p>
    ${Object.entries(st.categories).map(([k, c]) => `
      <details class="card" data-cat="${k}">
        <summary>${c.emoji} ${esc(c.label)}</summary>
        ${c.questions.map((q, i) => `
          <div class="qedit">
            <label>Q${i + 1}</label>
            <input type="text" data-i="${i}" data-f="short" value="${esc(q.short)}">
            <textarea data-i="${i}" data-f="text">${esc(q.text)}</textarea>
          </div>`).join('')}
      </details>`).join('')}
    <div class="row">
      <button id="saveq" class="ok">💾 Enregistrer les questions</button>
      <button id="resetq" class="secondary">Rétablir les questions d'origine</button>
    </div>
  `;
  $('#model').addEventListener('change', (e) => settings.set({ model: e.target.value }));
  $('#device').addEventListener('change', (e) => settings.set({ device: e.target.value }));
  $('#dlang').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    settings.set({ defaultLang: b.dataset.k });
    [...$('#dlang').children].forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#persist')?.addEventListener('click', async () => {
    const ok = await navigator.storage.persist(); toast(ok ? 'Stockage protégé ✓' : 'Chrome a refusé, installez l\'app sur l\'écran d\'accueil puis réessayez'); viewSettings();
  });
  $('#preload').addEventListener('click', () => {
    const s = settings.get();
    $('#pp').hidden = false; $('#preload').disabled = true;
    jobHandler = (m) => {
      if (m.type === 'download') { $('#pbar').style.width = (m.total ? (m.loaded / m.total) * 100 : 0) + '%'; $('#ptext').textContent = `${(m.loaded / 1e6).toFixed(0)} / ${(m.total / 1e6).toFixed(0)} Mo`; }
      else if (m.type === 'status') $('#ptext').textContent = m.text;
      else if (m.type === 'ready') { $('#pbar').style.width = '100%'; $('#ptext').textContent = `✓ Modèle prêt (moteur ${m.device === 'webgpu' ? 'GPU' : 'CPU'})`; }
      else if (m.type === 'loaded') { $('#preload').disabled = false; jobHandler = null; }
      else if (m.type === 'error') { $('#ptext').textContent = '✗ ' + friendlyError(m.message); $('#preload').disabled = false; jobHandler = null; }
    };
    getWorker().postMessage({ type: 'load', model: s.model, device: s.device });
  });
  $('#saveq').addEventListener('click', () => {
    const cats = settings.get().categories;
    app.querySelectorAll('details[data-cat]').forEach((d) => {
      d.querySelectorAll('[data-i]').forEach((el) => { cats[d.dataset.cat].questions[+el.dataset.i][el.dataset.f] = el.value.trim(); });
    });
    settings.set({ categories: cats }); toast('Questions enregistrées ✓');
  });
  $('#resetq').addEventListener('click', () => {
    if (!confirm("Rétablir les questions d'origine ?")) return;
    settings.set({ categories: structuredClone(DEFAULT_CATEGORIES) }); viewSettings();
  });
}

// ---------- Démarrage ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(async () => {
    await navigator.serviceWorker.ready;
    // 1ʳᵉ visite : recharger une fois pour activer le mode multi-cœurs (cross-origin isolation)
    if (!window.crossOriginIsolated && !sessionStorage.getItem('coi-reload') && !rec) {
      sessionStorage.setItem('coi-reload', '1');
      location.reload();
    }
  }).catch(() => {});
}
navigator.storage?.persist?.().catch(() => {});
recoverInterrupted().finally(route);
