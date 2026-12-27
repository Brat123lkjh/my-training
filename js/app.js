import {
  APP_VERSION, SUGAR_TEXT, EXERCISES, WORKOUTS, WARMUP, REST_SECONDS, REST_ADD_SECONDS, STOP_HINT,
  TRAINING_DAYS, WEEKLY_GOAL, BODY_PROMPT_DAY, BACKUP_REMIND_DAYS, WRESTLING, WRESTLING_ROUNDS, LIGHT_NOTE,
  PLANK, MAP, WRESTLING_LIGHT_TEXT,
} from './config.js';
import {
  parseDecimal, formatDecimal, evaluateSugar, isSecondLow, updateGate, gateCanContinue,
  nextWorkoutType, setsPerExercise, trainedRecently, isCompleted, weeklyCount, nightCheckDue,
  weightList, platesText, setWeight, targetFor, suggestionFor, isRecord, upperFor, setValue,
  wrestlingAt, trainingBlock, levelCfg, levelText, roundInfo, wrestlingLevelState, mapState, mapFieldFor,
  stageOfField, goalsBeaten, lastResultText, formHistory, mapStart, lastLowWaitUntil, parseVideo, embedUrl, watchUrl, buildBackup, parseBackup, sugarCsv, localDateKey,
} from './logic.js';
import { db, newId, replacePhotos } from './db.js';
import {
  createVault, unlockVault, changePassword, checkNewPassword, encryptBytes, decryptBytes,
  processImage, buildPhotoBackup, parsePhotoBackup,
} from './vault.js';

const DAY = 86400000;
const $ = (sel) => document.querySelector(sel);
const main = () => $('#main');

const S = {
  sessions: [],
  measurements: [],
  body: [],
  progress: {},
  settings: {},
  route: 'today',
  routeArg: null,
  inWorkout: false,
  ui: {},
  updateReg: null,
  vaultRec: null,   // zaključan ključ (šifrovan)
  pkey: null,       // otključan ključ slika, samo u memoriji dok je odjeljak otvoren
  photos: [],
  photoUrls: [],
  picking: false,
  processing: false,
};

// ---------- Pomoćne ----------
function h(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function mmss(ms) {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}
const DAYS = ['nedjelja', 'ponedjeljak', 'utorak', 'srijeda', 'četvrtak', 'petak', 'subota'];
function fmtDate(ts) {
  const d = new Date(ts);
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}.`;
}
function fmtTime(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function activeSession() {
  return S.sessions.find((s) => !s.closed) || null;
}
function prog(key) {
  const ex = EXERCISES[key];
  const p = S.progress[key] || {};
  return {
    key,
    weight: p.weight ?? ex.start ?? 0,
    variant: p.variant ?? 0,
    plankUpper: p.plankUpper ?? ex.reps[1],
    lastForm: p.lastForm ?? null,
  };
}
async function saveProgress(p) {
  S.progress[p.key] = p;
  await db.put('progress', p);
}
async function saveSession(s) {
  const i = S.sessions.findIndex((x) => x.id === s.id);
  if (i === -1) S.sessions.push(s); else S.sessions[i] = s;
  await db.put('sessions', s);
}
async function setSetting(key, value) {
  S.settings[key] = value;
  await db.setSetting(key, value);
}
function videoFor(key, def) {
  const o = (S.settings.videos || {})[key];
  if (o) return o;
  return def;
}
function prevEntry(key, excludeSessionId) {
  const list = S.sessions
    .filter((s) => s.id !== excludeSessionId)
    .sort((a, b) => b.startedAt - a.startedAt);
  for (const s of list) {
    const e = (s.entries || []).find((x) => x.key === key && x.sets && x.sets.length);
    if (e) return e;
  }
  return null;
}
function allPrevEntries(key, excludeSessionId) {
  const out = [];
  for (const s of S.sessions) {
    if (s.id === excludeSessionId) continue;
    for (const e of s.entries || []) if (e.key === key && e.sets && e.sets.length) out.push(e);
  }
  return out;
}

// ---------- Zvuk, ekran ----------
let audioCtx = null;
function initAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}
function beep(freq = 880, dur = 0.25, times = 1) {
  if (!audioCtx) return;
  for (let i = 0; i < times; i++) {
    const t0 = audioCtx.currentTime + i * (dur + 0.12);
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = freq;
    o.type = 'square';
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }
}
document.addEventListener('pointerdown', initAudio, { capture: true });

function vibrate(pattern) {
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch { /* nije podržano */ }
}

// Kraj čekanja od 15 min: zvuk i vibracija (jednom po tajmeru)
const firedWaits = new Set();
function waitTimers() {
  const out = [];
  const s = activeSession();
  if (s) {
    for (const g of Object.values(s.gates || {})) if (g && g.waitUntil) out.push(g.waitUntil);
    if (s.unwell && s.unwell.gate && s.unwell.gate.waitUntil) out.push(s.unwell.gate.waitUntil);
  }
  if (S.ui.anytime && S.ui.anytime.gate && S.ui.anytime.gate.waitUntil) out.push(S.ui.anytime.gate.waitUntil);
  const u = lastLowWaitUntil(S.measurements);
  if (u) out.push(u);
  return out;
}
function checkWaitAlarms(now) {
  for (const until of waitTimers()) {
    if (firedWaits.has(until)) continue;
    if (now >= until) {
      firedWaits.add(until);
      if (now - until < 60000) {
        beep(880, 0.5, 4);
        vibrate([600, 200, 600, 200, 600]);
      }
      // Osvježi ekran i kad se vratiš kasnije (npr. poslije ugašenog ekrana).
      if (S.route === 'today' && !document.querySelector('input:focus')) render();
    }
  }
}

let wakeLock = null;
async function updateWakeLock() {
  const want = !!activeSession() && S.inWorkout && document.visibilityState === 'visible';
  try {
    if (want && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', updateWakeLock);

// ---------- Modal ----------
function modal({ title, text, buttons }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      ${title ? `<h2>${h(title)}</h2>` : ''}
      ${text ? `<p>${h(text)}</p>` : ''}
      <div class="modal-btns">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${h(b.label)}</button>`).join('')}</div>
    </div>`;
    // Dugme "Nazad" zatvara prozor kao zadnje dugme (Odustani / Ne).
    wrap.cancel = () => { wrap.remove(); resolve(buttons[buttons.length - 1].value); };
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      wrap.remove();
      resolve(buttons[+b.dataset.i].value);
    });
    document.body.appendChild(wrap);
    ensureBackGuard();
  });
}
function confirmBox(text, yes = 'Da', no = 'Ne') {
  return modal({ text, buttons: [{ label: yes, value: true, cls: 'primary' }, { label: no, value: false, cls: 'secondary' }] });
}
function pickModal(title, options) {
  return modal({ title, buttons: [...options.map((o) => ({ label: o.label, value: o.value, cls: 'secondary' })), { label: 'Odustani', value: null, cls: 'ghost' }] });
}

// ---------- Učitavanje ----------
async function load() {
  S.sessions = await db.all('sessions');
  S.measurements = await db.all('measurements');
  S.body = await db.all('body');
  S.progress = {};
  for (const p of await db.all('progress')) S.progress[p.key] = p;
  S.settings = {};
  for (const r of await db.all('settings')) S.settings[r.key] = r.value;
  if (S.settings.light === undefined) await setSetting('light', true);
  if (!S.settings.firstOpenAt) await setSetting('firstOpenAt', Date.now());
  if (!S.settings.videos) S.settings.videos = {};
  S.vaultRec = (await db.get('vault', 'main')) || null;
}

// ---------- Navigacija ----------
// ---------- Android dugme "Nazad" ----------
// Pamtimo prethodne ekrane. Nazad: zatvori prozor, vrati prethodni ekran,
// ili iz treninga na Danas (trening ostaje sačuvan i teče dalje).
const navStack = [];
let backReady = false;
function handleBack() {
  const wraps = document.querySelectorAll('.modal-wrap');
  if (wraps.length) {
    const w = wraps[wraps.length - 1];
    if (w.cancel) w.cancel(); else w.remove();
    return true;
  }
  // Usred treninga: na Danas s "Nastavi trening". Ništa se ne briše, tajmeri teku.
  if (S.route === 'today' && S.inWorkout) {
    S.inWorkout = false;
    render();
    window.scrollTo(0, 0);
    return true;
  }
  if (navStack.length) {
    const p = navStack.pop();
    S.inWorkout = p.inWorkout && !!activeSession();
    go(p.route, p.arg, { fromBack: true });
    return true;
  }
  return false;
}
// Zaštita u istoriji preglednika postoji kad god ima kamo nazad unutar aplikacije.
function ensureBackGuard() {
  const need = navStack.length > 0 || S.inWorkout || document.querySelector('.modal-wrap');
  if (need && !(history.state && history.state.guard)) history.pushState({ guard: true }, '');
}
function setupBack() {
  history.replaceState({ base: true }, '');
  history.pushState({ guard: true }, '');
  backReady = true;
  window.addEventListener('popstate', () => {
    // Zaštita se vraća samo ako još ima kamo nazad. Inače sljedeće "Nazad" zatvara aplikaciju.
    handleBack();
    ensureBackGuard();
  });
}

function go(route, arg = null, { fromBack = false } = {}) {
  if (!fromBack && (route !== S.route || arg !== S.routeArg)) {
    navStack.push({ route: S.route, arg: S.routeArg, inWorkout: S.inWorkout });
    if (navStack.length > 30) navStack.shift();
  }
  if (S.route === 'photos' && route !== 'photos') lockPhotos();
  S.route = route;
  S.routeArg = arg;
  render();
  window.scrollTo(0, 0);
}

function render() {
  const nav = $('#nav');
  const tab = S.route.split(':')[0];
  nav.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.go === tabOf(tab)));
  let html = '';
  switch (S.route) {
    case 'today': html = renderToday(); break;
    case 'anytime': html = renderAnytime(); break;
    case 'bodyForm': html = renderBodyForm(); break;
    case 'exercises': html = renderLibrary(); break;
    case 'exercise': html = renderLibraryDetail(S.routeArg); break;
    case 'progress': html = renderProgress(); break;
    case 'editSession': html = renderEditSession(S.routeArg); break;
    case 'settings': html = renderSettings(); break;
    case 'photos': html = renderPhotos(); break;
    case 'map': html = renderMap(); break;
    default: html = renderToday();
  }
  main().innerHTML = html;
  renderUpdateBanner();
  updateWakeLock();
  tick();
  if (S.route === 'photos') { bindPhotoInputs(); hydratePhotos(); }
  if (backReady) ensureBackGuard();
}
function tabOf(route) {
  if (['today', 'anytime', 'bodyForm', 'map'].includes(route)) return 'today';
  if (['exercises', 'exercise'].includes(route)) return 'exercises';
  if (['progress', 'editSession'].includes(route)) return 'progress';
  return route;
}

function renderUpdateBanner() {
  const el = $('#update');
  const show = S.updateReg && !activeSession();
  el.hidden = !show;
}

// ---------- Video ----------
function videoIframe(v) {
  return `<iframe src="${h(embedUrl(v))}" title="Video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
}
function videoBox(slot, def) {
  const v = videoFor(slot, def);
  const vkey = `${v.id}:${v.start || 0}:${v.short ? 1 : 0}`;
  const loaded = S.ui.videoLoaded === `${slot}:${vkey}`;
  let inner;
  if (!navigator.onLine) {
    inner = '<div class="video-off">Video traži internet</div>';
  } else if (loaded) {
    inner = videoIframe(v);
  } else {
    inner = `<button class="video-load" data-a="video-load" data-slot="${h(slot)}" data-v="${h(vkey)}"><span class="play" aria-hidden="true">▶</span>Pusti video</button>`;
  }
  return `<div class="video-wrap"><div class="video ${v.short ? 'short' : ''}">${inner}</div></div>
    <a class="btn ghost small yt" href="${h(watchUrl(v))}" target="_blank" rel="noopener">Otvori na YouTube</a>`;
}
function exVideo(key) {
  const ex = EXERCISES[key];
  return videoBox(key, { id: ex.video, start: 0, short: true });
}
function wrVideo(i) {
  const idx = Math.min(i, WRESTLING_ROUNDS.length - 1);
  return videoBox(`W${idx + 1}`, { id: WRESTLING_ROUNDS[idx].video, start: 0, short: true });
}

// ---------- Šećer: zajednički dio ----------
function sugarResult(res) {
  if (!res) return '';
  if (!res.valid) return `<div class="alert warn" role="alert"><b>Provjeri unos.</b> ${h(res.lines[0])}</div>`;
  const head = {
    low: 'NIZAK ŠEĆER', caution: 'ŠEĆER ISPOD 5', ok: '', high: 'VISOK ŠEĆER',
  }[res.level];
  const cls = { low: 'danger', caution: 'warn', ok: 'info', high: 'warn' }[res.level];
  const val = `<div class="sugar-val">${h(formatDecimal(res.value))} mmol/L</div>`;
  if (!res.lines.length) return `<div class="alert ok">${val}Sačuvano.</div>`;
  return `<div class="alert ${cls}" role="alert">${val}${head ? `<b>${head}</b>` : ''}
    ${res.lines.map((l) => `<p>${h(l)}</p>`).join('')}</div>`;
}
function sugarInput(ctx, label = 'Šećer (mmol/L)') {
  return `<label class="lbl" for="sugar-${ctx}">${h(label)}</label>
    <div class="row">
      <input id="sugar-${ctx}" class="num" type="text" inputmode="decimal" autocomplete="off" placeholder="npr. 6,5">
      <button class="btn primary" data-a="sugar-save" data-ctx="${ctx}">Sačuvaj</button>
    </div><div id="sugar-err-${ctx}"></div>`;
}
function waitLine(gate) {
  if (!gate || !gate.waitUntil || Date.now() >= gate.waitUntil) return gate && gate.waitUntil ? '<p class="muted">15 min je prošlo. Izmjeri ponovo.</p>' : '';
  return `<p class="timer-line">Novo mjerenje za <b data-until="${gate.waitUntil}">${mmss(gate.waitUntil - Date.now())}</b></p>
    <p class="muted">Možeš upisati i ranije. Sačuvaće se, ali nastavak otključava samo mjerenje poslije isteka.</p>
    <p class="alarm-note">${h(SUGAR_TEXT.alarm)}</p>`;
}

async function saveMeasurement(value, ctx, sessionId) {
  const now = Date.now();
  const prev = [...S.measurements].sort((a, b) => b.ts - a.ts)[0];
  const res = evaluateSugar(value, ctx, { secondLow: isSecondLow(prev, now) });
  if (!res.valid) return { res, m: null };
  const m = { id: newId(), ts: now, value: res.value, context: ctx, sessionId: sessionId || null };
  S.measurements.push(m);
  await db.put('measurements', m);
  return { res, m };
}

// ---------- DANAS ----------
function nextTrainingDayText(now) {
  const d = new Date(now);
  if (TRAINING_DAYS.includes(d.getDay())) return 'Danas je dan treninga.';
  for (let i = 1; i <= 7; i++) {
    const x = new Date(now + i * DAY);
    if (TRAINING_DAYS.includes(x.getDay())) return `Danas je dan odmora. Sljedeći trening: ${DAYS[x.getDay()]}.`;
  }
  return '';
}

// Dugme za početak ili zabrana zbog šećera
function startArea(type, now) {
  const block = trainingBlock(S.measurements, now);
  if (!block) return `<button class="btn primary big" data-a="start">Počni trening ${type}</button>`;
  if (block.type === 'lowToday') {
    return `<div class="alert danger" id="block-low" role="status"><b>NIZAK ŠEĆER</b><p>${h(SUGAR_TEXT.lowTodayBlock)}</p></div>`;
  }
  const r = S.ui.recheck;
  const waiting = now < block.until;
  return `<div class="alert warn" id="block-wait" role="status"><b>ČEKANJE</b><p>${h(block.previousDay ? SUGAR_TEXT.waitBlockPrevDay : SUGAR_TEXT.waitBlock)}</p>
    ${waiting ? `<p class="timer-line">Još <span class="t-strong" data-until="${block.until}">${mmss(block.until - now)}</span></p>
      <p class="alarm-note">${h(SUGAR_TEXT.alarm)}</p>` : ''}
    ${block.needMeasure && waiting ? '<p>Mjerenje upisano prije isteka se čuva, ali ne otključava trening.</p>' : ''}</div>
    ${block.needMeasure ? `${sugarInput('recheck', 'Novo mjerenje (mmol/L)')}${r ? sugarResult(r) : ''}` : ''}`;
}

function renderToday() {
  const s = activeSession();
  if (s && S.inWorkout) return renderWorkout(s);
  const now = Date.now();
  const parts = [];
  const nowD = new Date(now);
  parts.push(`<header class="today-top"><div class="today-icon" aria-hidden="true">${ICON_DUMBBELL}</div>
    <div><h1>Danas</h1><span class="today-date">${DAYS[nowD.getDay()]}, ${fmtDate(now)}</span></div></header>`);

  if (s) {
    parts.push(`<section class="card hero">
      <h2>Trening ${s.type} je u toku</h2>
      <p class="muted">Počeo u ${fmtTime(s.startedAt)}.</p>
      <button class="btn primary big" data-a="resume">Nastavi trening</button>
    </section>`);
  } else {
    const type = nextWorkoutType(S.sessions);
    const light = !!S.settings.light;
    const sets = setsPerExercise(S.sessions, light, now);
    const warn = trainedRecently(S.sessions, now);
    parts.push(`<section class="card hero">
      <p class="muted">${h(nextTrainingDayText(now))}</p>
      <h2>Trening ${type}</h2>
      <p>${WORKOUTS[type].map((k) => h(EXERCISES[k].name)).join(' · ')}</p>
      <p class="muted">${sets} ${sets === 1 ? 'serija' : 'serije'} po vježbi${light ? ' · Lagani trening: bez hrvanja' : ' · Hrvanje na kraju'}</p>
      ${warn ? '<div class="alert warn"><b>Pažnja:</b> Trenirao si juče ili danas. Nisi imao dan odmora.</div>' : ''}
      ${startArea(type, now)}
    </section>`);
  }
  parts.push(mapCard());
  if (!s) parts.push(pastMeCard(nextWorkoutType(S.sessions)));
  parts.push(wrestlingCard());

  const wc = weeklyCount(S.sessions, now);
  parts.push(`<section class="card"><h3>Ova sedmica</h3>
    <div class="circles" aria-label="${Math.min(wc, WEEKLY_GOAL)} od ${WEEKLY_GOAL} treninga">
      ${Array.from({ length: WEEKLY_GOAL }, (_, i) => `<span class="circle ${i < wc ? 'on' : ''} ${i === wc - 1 && S.ui.justClosed ? 'pop' : ''}">${i < wc ? '✓' : ''}</span>`).join('')}
    </div><p class="muted">${Math.min(wc, WEEKLY_GOAL)} od ${WEEKLY_GOAL} treninga${S.settings.pause ? ' · Pauza' : ''}</p></section>`);
  S.ui.justClosed = false;

  const todayKey = localDateKey(now);
  if (nowD.getDay() === BODY_PROMPT_DAY && !S.body.some((b) => b.date === todayKey)) {
    parts.push(`<section class="card"><h3>Nedjelja: mjere</h3><p>Upiši težinu i obim struka (u visini pupka).</p>
      <button class="btn secondary" data-a="go" data-r="bodyForm">Upiši mjere</button></section>`);
  }

  const lastBackup = S.settings.lastBackupAt || S.settings.firstOpenAt;
  const snooze = S.settings.backupSnoozeUntil || 0;
  if (now - lastBackup >= BACKUP_REMIND_DAYS * DAY && now >= snooze) {
    parts.push(`<section class="card"><h3>Backup</h3><p>Prošlo je ${BACKUP_REMIND_DAYS} ili više dana od zadnjeg backupa.</p>
      <div class="row"><button class="btn secondary" data-a="export-json">Napravi backup</button>
      <button class="btn ghost" data-a="backup-snooze">Kasnije</button></div></section>`);
  }

  // Podsjetnik i za nove slike (poseban šifrovan backup)
  const pAdded = S.settings.photosAddedAt || 0;
  const pBackup = S.settings.photoBackupAt || 0;
  const pSince = Math.max(S.settings.photosPendingSince || pAdded, pBackup);
  if (S.vaultRec && pAdded > pBackup && now - pSince >= BACKUP_REMIND_DAYS * DAY && now >= snooze) {
    parts.push(`<section class="card" id="photo-backup-card"><h3>Backup slika</h3><p>Imaš slike koje nisu u backupu slika.</p>
      <div class="row"><button class="btn secondary" data-a="photo-backup">Napravi backup slika</button>
      <button class="btn ghost" data-a="backup-snooze">Kasnije</button></div></section>`);
  }

  parts.push('<div class="unwell-row"><button class="btn unwell" data-a="anytime">Loše mi je</button></div>');
  return parts.join('');
}

// ---------- Kartice na ekranu Danas ----------
const ICON_DUMBBELL = '<svg viewBox="0 0 48 48" width="44" height="44"><rect x="4" y="17" width="6" height="14" rx="2" fill="currentColor"/><rect x="10" y="13" width="6" height="22" rx="2" fill="currentColor"/><rect x="16" y="22" width="16" height="4" rx="2" fill="currentColor"/><rect x="32" y="13" width="6" height="22" rx="2" fill="currentColor"/><rect x="38" y="17" width="6" height="14" rx="2" fill="currentColor"/></svg>';

function mapDates() {
  const [ey, em, ed] = MAP.end;
  return `${fmtDate(mapStart())} – ${fmtDate(new Date(ey, em - 1, ed).getTime())}`;
}

function mapCard() {
  const m = mapState(S.sessions);
  const center = m.next || m.fields;
  let from = Math.max(1, center - 3);
  const to = Math.min(m.fields, from + 6);
  from = Math.max(1, to - 6);
  const dots = [];
  for (let f = from; f <= to; f++) {
    const cls = f <= m.filled ? 'on' : f === m.next ? 'cur' : '';
    const stage = (f - 1) % MAP.stageEvery === 0;
    dots.push(`<span class="mdot ${cls} ${stage ? 'stage' : ''}" title="Polje ${f}">${f <= m.filled ? '✓' : f}</span>`);
  }
  return `<section class="card map-card" id="map-card">
    <div class="card-head"><h3>Put do maja</h3>${S.settings.pause ? '<span class="pill pause">Pauza</span>' : ''}</div>
    <div class="mini-path" aria-hidden="true">${dots.join('<span class="mline"></span>')}</div>
    <p class="map-count"><b>Polje ${m.filled} od ${m.fields}</b> · Etapa: ${h(m.stage)}</p>
    <p class="muted small-t">${mapDates()}</p>
    <button class="btn secondary" data-a="go" data-r="map">Otvori mapu</button>
  </section>`;
}

function goalText(ex, p, target) {
  if (ex.kind === 'plank') return `${target} s`;
  const w = (ex.kind === 'single' || ex.kind === 'double') && p.weight > 0 ? `${p.weight} kg × ` : '';
  if (ex.perSide) return `${w}${target} po ${ex.sideWord}`;
  if (ex.kind === 'body') return `${target} · ${ex.variants[p.variant || 0]}`;
  return `${w}${target}`;
}

function pastMeCard(type) {
  const anyDone = S.sessions.some((x) => x.status === 'completed');
  if (!anyDone) {
    return `<section class="card past-card"><h3>Prošli ja</h3><p class="big-line">Danas pobijedi sebe</p>
      <p>Prvi trening postavlja tvoj rezultat.</p></section>`;
  }
  const light = !!S.settings.light;
  const rows = WORKOUTS[type].map((k) => {
    const ex = EXERCISES[k];
    const p = prog(k);
    const prev = prevEntry(k);
    const target = targetFor({ ex, setIndex: 0, prevEntry: prev, weight: p.weight, variant: p.variant, plankUpper: p.plankUpper, light });
    const last = lastResultText(ex, prev);
    return `<tr><th scope="row">${h(ex.name)}</th><td>${last ? h(last) : '<span class="muted">prvi put</span>'}</td><td class="goal">${h(goalText(ex, p, target))}</td></tr>`;
  }).join('');
  return `<section class="card past-card"><h3>Prošli ja</h3><p class="big-line">Danas pobijedi sebe</p>
    <table class="goals"><thead><tr><th>Trening ${type}</th><th>Zadnje</th><th>Cilj</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="muted small-t">Cilj za prvu seriju.${light ? ' Lagani trening: cilj isti kao prošli put.' : ''}</p></section>`;
}

function levelDots(st) {
  return `<span class="ldots" aria-hidden="true">${Array.from({ length: st.need }, (_, i) => `<span class="ldot ${i < st.done ? 'on' : ''}"></span>`).join('')}</span>`;
}

function wrestlingCard() {
  const st = wrestlingLevelState(S.sessions, S.settings);
  const parts = [`<section class="card wr-card"><div class="card-head"><h3>Hrvački nivo</h3><span class="lvl-badge">N${st.level}</span></div>
    <p>${h(levelText(st.level))}</p>`];
  if (S.settings.light) {
    parts.push(`<p class="lock-line">${h(WRESTLING_LIGHT_TEXT)}</p>`);
  } else if (st.max) {
    parts.push(`<p>${levelDots(st)} Najviši nivo.</p>`);
  } else {
    parts.push(`<p>${levelDots(st)} <b>${st.done} od ${st.need}</b> do sljedećeg</p>`);
    if (st.canUp) parts.push(`<button class="btn wr" data-a="level-up">Pređi na N${st.level + 1}</button>`);
  }
  if (st.canDown) parts.push(`<button class="btn ghost small" data-a="level-down">Vrati na N${st.level - 1}</button>`);
  parts.push('</section>');
  return parts.join('');
}

// Cijela mapa: vijugava staza od 66 polja
function mapSvg(m) {
  const cols = 6;
  const W = 340;
  const padX = 34;
  const rowH = 74;
  const top = 40;
  const step = (W - 2 * padX) / (cols - 1);
  const pts = [];
  for (let i = 0; i < m.fields; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = padX + (r % 2 ? cols - 1 - c : c) * step;
    pts.push([x, top + r * rowH]);
  }
  const rows = Math.ceil(m.fields / cols);
  const H = top + (rows - 1) * rowH + 50;
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if (y0 === y1) d += ` L${x1},${y1}`;
    else {
      const bulge = x0 > W / 2 ? 30 : -30;
      d += ` C${x0 + bulge},${y0} ${x1 + bulge},${y1} ${x1},${y1}`;
    }
  }
  const parts = [`<svg class="map-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Mapa: polje ${m.filled} od ${m.fields}">`,
    `<path d="${d}" class="map-road"/>`];
  pts.forEach(([x, y], i) => {
    const f = i + 1;
    const cls = f <= m.filled ? 'on' : f === m.next ? 'cur' : '';
    if ((f - 1) % MAP.stageEvery === 0) {
      const name = stageOfField(f);
      const lx = Math.min(Math.max(x, 50), W - 50);
      parts.push(`<g class="map-stage"><rect x="${lx - 46}" y="${y - 40}" width="92" height="20" rx="10"/><text x="${lx}" y="${y - 26}" text-anchor="middle">${h(name)}</text></g>`);
    }
    parts.push(`<g class="map-f ${cls}"><circle cx="${x}" cy="${y}" r="${f === m.fields ? 18 : 15}"/><text x="${x}" y="${y + 5}" text-anchor="middle">${f <= m.filled ? '✓' : f === m.fields ? '🏁' : f}</text></g>`);
  });
  parts.push('</svg>');
  return parts.join('');
}

function renderMap() {
  const m = mapState(S.sessions);
  const pause = !!S.settings.pause;
  return `<header class="top"><h1>Put do maja</h1><span class="muted">${mapDates()}</span></header>
    <section class="card"><p class="map-count"><b>Polje ${m.filled} od ${m.fields}</b> · Etapa: ${h(m.stage)}</p>
    <p class="muted small-t">Svaki završen trening popuni jedno polje. Etapa na svakih ${MAP.stageEvery} polja: ${MAP.stages.map(h).join(', ')}.</p></section>
    <section class="card map-full">${mapSvg(m)}</section>
    <section class="card">
      <button class="toggle ${pause ? 'on' : ''}" data-a="toggle-pause" role="switch" aria-checked="${pause}">
        <span>Pauza ili lakši period</span><span class="tg">${pause ? 'UKLJUČENO' : 'ISKLJUČENO'}</span></button>
      <p class="muted">Ništa se ne briše i ne očekuje se trening. Isključi kad nastavljaš.</p>
    </section>
    <button class="btn secondary big" data-a="go" data-r="today">Nazad na Danas</button>`;
}

// Loše mi je van treninga
function renderAnytime() {
  const a = S.ui.anytime || {};
  return `<header class="top"><h1>Loše mi je</h1></header>
    <section class="card">
      ${sugarInput('anytime')}
      ${sugarResult(a.result)}
      ${waitLine(a.gate)}
    </section>
    <button class="btn secondary big" data-a="anytime-close">Zatvori</button>`;
}

// ---------- TRENING ----------
function workoutHeader(s, label, { unwell = true, extra = '' } = {}) {
  return `<div class="wk-sticky"><div class="wk-head">
    <span>Trening ${s.type}${s.light ? ' · lagani' : ''}${label ? ` · ${h(label)}` : ''}</span>
    ${unwell ? '<button class="btn unwell small" data-a="unwell-open">Loše mi je</button>' : ''}
  </div>${extra}</div>`;
}
function endRow() {
  return '<div class="end-row"><button class="btn ghost small" data-a="end-workout">Završi trening</button></div>';
}

function renderWorkout(s) {
  if (s.unwell && s.unwell.open) return renderUnwell(s);
  switch (s.phase) {
    case 'preSugar': return renderPreSugar(s);
    case 'warmup': return renderWarmup(s);
    case 'exercise': return renderExercise(s);
    case 'preWrestling': return renderPreWrestling(s);
    case 'wrestling': return renderWrestling(s);
    case 'postSugar': return renderPostSugar(s);
    case 'aborted': return renderAborted(s);
    case 'summary': return renderSummary(s);
    default: return renderPreSugar(s);
  }
}

function gateButtons(s, ctx, continueLabel) {
  const g = (s.gates || {})[ctx];
  const res = g && g.result;
  if (!res || !res.valid) return '';
  if (res.outcome === 'high') {
    return `<div class="stack">
      <button class="btn primary big" data-a="remeasure" data-ctx="${ctx}">Izmjeri ponovo</button>
      <button class="btn secondary" data-a="sugar-end-today" data-ctx="${ctx}">Završi za danas</button></div>`;
  }
  const can = gateCanContinue(g, Date.now());
  return `<button class="btn primary big" data-a="gate-continue" data-ctx="${ctx}" data-gate="${ctx}" ${can ? '' : 'disabled'}>${h(continueLabel)}</button>
    ${can ? '' : '<p class="muted center">Nastavak tek kad prođe 15 min i mjerenje upisano poslije toga bude od 5 do 13,9.</p>'}`;
}

function renderPreSugar(s) {
  const g = (s.gates || {}).pre;
  return `${workoutHeader(s, 'početak', { unwell: false })}
    <h1>Šećer prije treninga</h1>
    <p class="muted">Obavezno.</p>
    <section class="card">
      ${sugarInput('pre')}
      ${g ? sugarResult(g.result) : ''}
      ${waitLine(g)}
    </section>
    ${gateButtons(s, 'pre', 'Dalje')}
    <div class="end-row"><button class="btn ghost small" data-a="cancel-start">Odustani</button></div>`;
}

function renderWarmup(s) {
  const checks = s.warmup || [];
  return `${workoutHeader(s, 'zagrijavanje')}
    <h1>Zagrijavanje</h1><p class="muted">Oko 5 minuta.</p>
    <ul class="checklist">
      ${WARMUP.map((t, i) => `<li><button class="check ${checks[i] ? 'on' : ''}" data-a="warm-check" data-i="${i}" aria-pressed="${!!checks[i]}">
        <span class="box">${checks[i] ? '✓' : ''}</span><span>${h(t)}</span></button></li>`).join('')}
    </ul>
    <button class="btn primary big" data-a="warm-done">Dalje na vježbe</button>
    ${endRow()}`;
}

function currentEntry(s) {
  return s.entries[s.exIndex];
}

function weightLine(ex, entry) {
  if (ex.kind === 'single' || ex.kind === 'double') {
    const lbl = ex.kind === 'double' ? 'po bučici (dvije bučice)' : '(jedna bučica)';
    return `<div class="weight"><div><b class="big-num">${entry.weight} kg</b> <span class="muted">${lbl}</span>
      <div>${h(platesText(entry.weight))}</div></div>
      <button class="btn ghost small" data-a="change-weight">Promijeni težinu</button></div>`;
  }
  if (ex.kind === 'body') return `<div class="weight"><div><b>Varijanta:</b> ${h(ex.variants[entry.variant || 0])}</div></div>`;
  return '';
}

function lastTimeLine(ex, entry, s, target) {
  const prev = prevEntry(entry.key, s.id);
  const i = entry.sets.length;
  const unit = ex.kind === 'plank' ? ' s' : '';
  if (!prev || !prev.sets[i]) {
    return `<p class="lasttime">Raspon: ${ex.reps[0]}-${upperFor(ex, entry.plankUpper)}${unit}. Danas ${target}${unit}?</p>`;
  }
  const ps = prev.sets[i];
  const val = ex.kind === 'plank' ? `${ps.seconds} s` : ex.perSide ? `L ${ps.left} / D ${ps.right}` : `${ps.reps}`;
  const w = (ex.kind === 'single' || ex.kind === 'double') ? `${setWeight(prev, ps)} kg × ` : '';
  return `<p class="lasttime">Prošli put ${w}${val}. Danas ${target}${unit}?</p>`;
}

function stepper(name, value, label) {
  return `<div class="stepper">
    ${label ? `<div class="step-lbl">${h(label)}</div>` : ''}
    <button class="btn step" data-a="step" data-f="${name}" data-d="-1" aria-label="Manje">−</button>
    <output class="step-val" id="val-${name}">${value}</output>
    <button class="btn step" data-a="step" data-f="${name}" data-d="1" aria-label="Više">+</button>
  </div>`;
}

function ensureInput(s, ex, entry, target) {
  const key = `${s.id}:${s.exIndex}:${entry.key}:${entry.sets.length}`;
  if (!S.ui.input || S.ui.input.key !== key) {
    S.ui.input = { key, target, reps: target, left: target, right: target, seconds: target };
  }
  return S.ui.input;
}

function restBanner(s) {
  if (!s.rest) return '';
  if (s.rest.pausedRemaining != null) return '';
  if (Date.now() >= s.rest.endsAt) return '';
  return `<div class="rest" id="rest-banner">
    <div><div class="muted">Odmor</div><div class="rest-time" data-until="${s.rest.endsAt}">${mmss(s.rest.endsAt - Date.now())}</div></div>
    <div class="row"><button class="btn secondary" data-a="rest-add">+30 s</button>
    <button class="btn secondary" data-a="rest-skip">Preskoči</button></div>
  </div>`;
}

function renderExercise(s) {
  const entry = currentEntry(s);
  const ex = EXERCISES[entry.key];
  const total = s.entries.length;
  const setNo = Math.min(entry.sets.length + 1, s.setsPlanned);
  const prevE = prevEntry(entry.key, s.id);
  const target = targetFor({
    ex, setIndex: entry.sets.length, prevEntry: prevE, weight: entry.weight, variant: entry.variant,
    plankUpper: entry.plankUpper, light: s.light,
  });
  const badBefore = entry.badFormBefore;
  const parts = [];
  parts.push(workoutHeader(s, `vježba ${s.exIndex + 1}/${total}`, { extra: restBanner(s) }));
  if (badBefore) {
    parts.push(`<div class="alert warn"><b>Prošli put forma je bila loša.</b> Pogledaj video i greške prije prve serije.
      ${entry.badHint ? `<p>${h(entry.badHint)}</p>` : ''}</div>`);
  }
  parts.push(`<h1>${h(ex.name)}${entry.swappedFrom ? ' <span class="muted small-t">(zamjena)</span>' : ''}</h1>`);
  parts.push(exVideo(entry.key));
  parts.push(`<section class="card"><h3>Ključne tačke</h3><p>${h(ex.points)}</p>
    ${ex.warning ? `<div class="alert warn"><b>Upozorenje:</b> ${h(ex.warning)}</div>` : ''}</section>`);
  parts.push(`<section class="card ${badBefore ? 'hl' : ''}"><h3>Greške</h3><p>${h(ex.errors)}</p>
    <h3>Gdje treba da osjetiš</h3><p>${h(ex.feel)}</p></section>`);

  // Unos serije
  const inp = [];
  inp.push(`<section class="card set-card">`);
  if (entry.awaitingForm) {
    inp.push(`<h2>Kakva je bila forma?</h2>
      <div class="stack">
        <button class="btn primary big" data-a="form" data-v="clean">Čista</button>
        <button class="btn secondary big" data-a="form" data-v="ok">Može bolje</button>
        <button class="btn secondary big" data-a="form" data-v="bad">Loša</button>
      </div>`);
  } else {
    const input = ensureInput(s, ex, entry, target);
    inp.push(`<div class="set-head">Serija ${setNo} od ${s.setsPlanned}</div>`);
    inp.push(weightLine(ex, entry));
    inp.push(lastTimeLine(ex, entry, s, target));
    inp.push(`<p class="hint">${h(STOP_HINT)}</p>`);
    if (ex.kind === 'plank') {
      const run = s.plank && s.plank.startedAt;
      if (run) {
        inp.push(`<div class="plank-run"><div class="rest-time" data-since="${s.plank.startedAt}" data-target="${target}">0 s</div>
          <p class="muted">Cilj ${target} s</p>
          <button class="btn primary big" data-a="plank-stop">Stop</button></div>`);
      } else {
        inp.push(`<button class="btn secondary big" data-a="plank-start">Pokreni tajmer</button>`);
        inp.push(stepper('seconds', input.seconds, 'Sekunde'));
      }
    } else if (ex.perSide) {
      inp.push(stepper('left', input.left, 'Lijeva'));
      inp.push(stepper('right', input.right, 'Desna'));
    } else {
      inp.push(stepper('reps', input.reps, 'Ponavljanja'));
    }
    if (!(ex.kind === 'plank' && s.plank && s.plank.startedAt)) {
      inp.push('<button class="btn primary big" data-a="set-done">Serija gotova</button>');
    }
  }
  if (entry.sets.length) {
    const just = S.ui.justSet;
    S.ui.justSet = false;
    inp.push(`<ol class="done-sets">${entry.sets.map((st, i) => `<li class="${just && i === entry.sets.length - 1 ? 'pop' : ''}">${h(setText(ex, entry, st))}${typeof st.target === 'number' && setValue(ex, st) >= st.target ? ' <span class="beat" title="Cilj pobijeđen">✓ cilj</span>' : ''}</li>`).join('')}</ol>`);
  }
  inp.push('<div class="row wrap">');
  if (entry.sets.length) inp.push('<button class="btn ghost small" data-a="fix-last">Ispravi zadnju seriju</button>');
  inp.push('<button class="btn ghost small" data-a="skip-ex">Preskoči vježbu</button>');
  if (EXERCISES[entry.slot]?.swap && !entry.swappedFrom && !entry.sets.length) {
    inp.push(`<button class="btn ghost small" data-a="swap-ex">Zamijeni: ${h(EXERCISES[EXERCISES[entry.slot].swap].name)}</button>`);
  }
  inp.push('</div></section>');
  parts.push(inp.join(''));
  parts.push(endRow());
  return parts.join('');
}

function setText(ex, entry, st) {
  const w = (ex.kind === 'single' || ex.kind === 'double') ? `${setWeight(entry, st)} kg × ` : '';
  if (ex.kind === 'plank') return `${st.seconds} s`;
  if (ex.perSide) return `${w}L ${st.left} / D ${st.right}`;
  return `${w}${st.reps}`;
}

function renderPreWrestling(s) {
  const g = (s.gates || {}).preWrestling;
  return `${workoutHeader(s, 'prije hrvanja')}
    <h1>Hrvanje</h1>
    <section class="card"><h3>Šećer prije hrvanja</h3><p class="muted">Možeš preskočiti.</p>
      ${sugarInput('preWrestling')}
      ${g ? sugarResult(g.result) : ''}
      ${waitLine(g)}
    </section>
    ${g ? gateButtons(s, 'preWrestling', 'Na hrvanje') : '<button class="btn primary big" data-a="skip-pw">Preskoči mjerenje, na hrvanje</button>'}
    <div class="end-row"><button class="btn ghost small" data-a="end-no-wrestling">Završi bez hrvanja</button></div>`;
}

// Nivo hrvanja ovog treninga (stari zapisi: N1)
function wcfg(s) {
  if (s && s.wrestling && s.wrestling.startedAt) return levelCfg(s.wrestling.level || 1);
  return levelCfg(S.settings.wrestlingLevel || 1);
}
function wrestlingElapsed(w, now) {
  const end = w.pausedAt || now;
  return Math.max(0, (end - w.startedAt - (w.pausedTotal || 0)) / 1000);
}

function renderWrestling(s) {
  const w = s.wrestling;
  const cfg = wcfg(s);
  if (!w || !w.startedAt) {
    const r = roundInfo(0);
    return `${workoutHeader(s, 'hrvanje')}
      <h1>Hrvanje <span class="lvl-badge">N${cfg.level}</span></h1>
      <p>${h(levelText(cfg.level))}</p>
      <section class="card"><h3>Runda 1: ${h(r.name)}</h3><p>${h(r.text)}</p></section>
      ${wrVideo(0)}
      <button class="btn primary big" data-a="wr-start">Počni hrvanje</button>
      ${endRow()}`;
  }
  const st = wrestlingAt(wrestlingElapsed(w, Date.now()), cfg);
  const showIdx = st.phase === 'rest' ? st.round + 1 : st.round;
  const r = roundInfo(showIdx);
  S.ui.wrKey = `${st.round}-${st.phase}`;
  const label = st.phase === 'work' ? `RUNDA ${st.round + 1}/${cfg.rounds} · RAD` : `PAUZA · sljedeća runda ${st.round + 2}`;
  return `${workoutHeader(s, 'hrvanje')}
    <div class="wr-box ${st.phase}"><div class="wr-lvl">Nivo N${cfg.level}</div>
      <div class="wr-label" id="wr-label">${label}</div>
      <div class="rest-time" id="wr-time">${mmss(st.remaining * 1000)}</div>
      ${w.pausedAt ? '<div class="wr-paused">PAUZIRANO</div>' : ''}
    </div>
    <section class="card"><h3>${st.phase === 'rest' ? 'Sljedeća runda: ' : ''}${h(r.name)}</h3><p>${h(r.text)}</p></section>
    ${wrVideo(showIdx)}
    <div class="row">
      <button class="btn secondary big" data-a="wr-pause">${w.pausedAt ? 'Nastavi' : 'Pauza'}</button>
      <button class="btn secondary big" data-a="wr-end">Završi hrvanje</button>
    </div>`;
}

function renderPostSugar(s) {
  const g = (s.gates || {}).post;
  return `${workoutHeader(s, 'kraj', { unwell: false })}
    <h1>Šećer poslije treninga</h1>
    <section class="card"><p class="muted">Možeš preskočiti.</p>
      ${sugarInput('post')}
      ${g ? sugarResult(g.result) : ''}
      ${waitLine(g)}
    </section>
    <button class="btn primary big" data-a="to-summary">${g ? 'Dalje na sažetak' : 'Preskoči, na sažetak'}</button>`;
}

function renderAborted(s) {
  const g = (s.gates || {}).followup;
  const title = s.weightsAbortedBySugar ? 'Trening prekinut' : 'Hrvanje prekinuto';
  return `${workoutHeader(s, '', { unwell: false })}
    <h1>${title}</h1>
    <section class="card">
      ${g ? sugarResult(g.result) : ''}
      ${waitLine(g)}
      ${sugarInput('followup', 'Novo mjerenje (mmol/L)')}
    </section>
    <button class="btn secondary big" data-a="to-summary">Završi</button>`;
}

function renderUnwell(s) {
  const g = s.unwell.gate;
  const res = g && g.result;
  let btns = '';
  if (!res || !res.valid) {
    btns = '<button class="btn ghost" data-a="unwell-back">Nazad na trening bez mjerenja</button>';
  } else if (res.outcome === 'high') {
    btns = `<div class="stack"><button class="btn primary big" data-a="remeasure" data-ctx="unwell">Izmjeri ponovo</button>
      <button class="btn secondary" data-a="sugar-end-today" data-ctx="unwell">Završi za danas</button></div>`;
  } else {
    const can = gateCanContinue(g, Date.now());
    btns = `<div class="stack">
      <button class="btn primary big" data-a="unwell-continue" data-gate="unwell" ${can ? '' : 'disabled'}>Nastavi trening</button>
      ${can ? '' : '<p class="muted center">Nastavak tek kad prođe 15 min i mjerenje upisano poslije toga bude od 5 do 13,9.</p>'}
      <button class="btn secondary" data-a="unwell-stop">Prekini trening</button></div>`;
  }
  return `<div class="wk-head"><span>Trening ${s.type} · PAUZIRAN</span></div>
    <h1>Loše mi je</h1>
    <section class="card">
      ${sugarInput('unwell')}
      ${sugarResult(res)}
      ${waitLine(g)}
    </section>
    ${btns}`;
}

function renderSummary(s) {
  const done = s.status === 'completed';
  const next = nextWorkoutType(S.sessions);
  const parts = [];
  parts.push(`<header class="top"><h1>${done ? `Trening ${s.type} završen` : 'Trening prekinut'}</h1></header>`);
  if (!done) parts.push(`<p>Ovaj trening se ne računa. Sljedeći put opet Trening ${next}.</p>`);
  const items = s.entries.map((e, i) => {
    const ex = EXERCISES[e.key];
    if (e.skipped && !e.sets.length) return `<li><b>${h(ex.name)}</b>: preskočeno</li>`;
    if (!e.sets.length) return `<li><b>${h(ex.name)}</b>: nije rađeno</li>`;
    const sug = e.suggestion;
    let sugHtml = '';
    if (sug) {
      if (sug.type === 'info') sugHtml = `<div class="sug">${h(sug.text)}</div>`;
      else if (sug.status === 'accepted') sugHtml = `<div class="sug">Prihvaćeno: ${h(sug.text)}</div>`;
      else if (sug.status === 'declined') sugHtml = '<div class="sug muted">Prijedlog odbijen.</div>';
      else {
        sugHtml = `<div class="sug">${h(sug.text)}
        <div class="row"><button class="btn primary" data-a="sug-yes" data-i="${i}">Prihvati</button>
        <button class="btn ghost" data-a="sug-no" data-i="${i}">Ne sada</button></div></div>`;
      }
    }
    const form = { clean: 'Čista', ok: 'Može bolje', bad: 'Loša' }[e.form] || '';
    return `<li><b>${h(ex.name)}</b>${e.record ? ' <span class="rec">REKORD</span>' : ''}
      <div>${e.sets.map((st) => h(setText(ex, e, st))).join(' · ')}</div>
      ${form ? `<div class="muted">Forma: ${form}</div>` : ''}${sugHtml}</li>`;
  });
  parts.push(`<section class="card"><h3>Šta si uradio</h3><ul class="sum-list">${items.join('')}</ul>
    ${s.wrestling && s.wrestling.roundsDone != null ? `<p><b>Hrvanje N${wcfg(s).level}:</b> ${s.wrestling.roundsDone} od ${wcfg(s).rounds} rundi</p>` : ''}
    </section>`);
  if (done) {
    const g = goalsBeaten(s);
    const recs = s.entries.filter((e) => e.record).map((e) => EXERCISES[e.key].name);
    const mf = mapFieldFor(S.sessions, s);
    const sum = [];
    if (mf) {
      sum.push(`<div class="field-won" role="status"><span class="fw-dot">${mf.field}</span><div><b>Polje ${mf.field} od ${MAP.fields} popunjeno</b>
        <div class="muted small-t">Put do maja</div></div></div>`);
      if (mf.stageDone) sum.push(`<div class="stage-won"><b>Etapa ${h(mf.stageDone)} završena</b></div>`);
    }
    sum.push(`<p class="beat-line">Pobijeđeni ciljevi: <b>${g.beaten} od ${g.total}</b></p>`);
    sum.push(recs.length ? `<p class="rec-line"><span class="rec">REKORD</span> Novi rekordi: <b>${recs.length}</b> · ${recs.map(h).join(', ')}</p>` : '<p class="muted">Novih rekorda danas nema.</p>');
    if (s.wrestling && s.wrestling.startedAt && !s.light) {
      const st = wrestlingLevelState(S.sessions, S.settings);
      sum.push(`<p>Hrvački nivo N${st.level}: ${st.max ? 'najviši nivo' : `${st.done} od ${st.need} do sljedećeg`}</p>`);
      if (st.canUp) sum.push(`<button class="btn wr" data-a="level-up">Pređi na N${st.level + 1}</button>`);
    }
    parts.push(`<section class="card win-card"><h3>Prošli ja</h3>${sum.join('')}</section>`);
  }
  parts.push(`<section class="card"><h3>Sljedeći put</h3><p>Trening ${next}</p></section>`);
  parts.push(`<section class="card hl"><h3>Podsjetnik</h3><p>${h(SUGAR_TEXT.bedtime)}</p>
    ${nightCheckDue(S.sessions, s) ? `<p><b>${h(SUGAR_TEXT.night)}</b></p>` : ''}</section>`);
  parts.push(`<section class="card"><h3>Slika napretka</h3><p class="muted">Možeš preskočiti.</p>
    <button class="btn secondary" data-a="close-session" data-photo="1">Dodaj sliku</button></section>`);
  parts.push('<button class="btn primary big" data-a="close-session">Gotovo</button>');
  return parts.join('');
}

// ---------- Akcije treninga ----------
async function startWorkout() {
  const now = Date.now();
  if (trainingBlock(S.measurements, now) || activeSession()) { render(); return; }
  S.ui.recheck = null;
  const type = nextWorkoutType(S.sessions);
  const light = !!S.settings.light;
  const s = {
    id: newId(),
    type,
    light,
    setsPlanned: setsPerExercise(S.sessions, light, now),
    startedAt: now,
    status: 'active',
    phase: 'preSugar',
    exIndex: 0,
    entries: WORKOUTS[type].map((k) => makeEntry(k, k)),
    gates: {},
    warmup: [],
  };
  await saveSession(s);
  S.inWorkout = true;
  S.ui = {};
  render();
}

function makeEntry(key, slot) {
  const p = prog(key);
  const entry = {
    key, slot, weight: p.weight, variant: p.variant, plankUpper: p.plankUpper, sets: [], skipped: false, form: null,
  };
  if (p.lastForm === 'bad') {
    entry.badFormBefore = true;
    const ex = EXERCISES[key];
    const weighted = ex.kind === 'single' || ex.kind === 'double';
    if (!weighted || p.weight === 0) entry.badHint = ex.kind === 'plank' ? 'Sljedeći put: kraće drži, tijelo u ravnoj liniji.' : 'Manje ponavljanja i sporije spuštanje.';
  }
  return entry;
}

function pauseTimers(s) {
  const now = Date.now();
  if (s.rest && s.rest.pausedRemaining == null) s.rest.pausedRemaining = Math.max(0, s.rest.endsAt - now);
  if (s.wrestling && s.wrestling.startedAt && !s.wrestling.pausedAt) {
    s.wrestling.pausedAt = now;
    s.wrestling.autoPaused = true;
  }
  if (s.plank) s.plank = null;
}
function resumeTimers(s) {
  const now = Date.now();
  if (s.rest && s.rest.pausedRemaining != null) {
    s.rest.endsAt = now + s.rest.pausedRemaining;
    s.rest.pausedRemaining = null;
  }
  if (s.wrestling && s.wrestling.autoPaused && s.wrestling.pausedAt) {
    s.wrestling.pausedTotal = (s.wrestling.pausedTotal || 0) + (now - s.wrestling.pausedAt);
    s.wrestling.pausedAt = null;
    s.wrestling.autoPaused = false;
  }
}

function weightsPhase(s) {
  return ['preSugar', 'warmup', 'exercise'].includes(s.phase);
}

async function handleSugarSave(ctx) {
  const input = document.getElementById(`sugar-${ctx}`);
  const raw = input ? input.value : '';
  const check = evaluateSugar(raw, ctx);
  if (!check.valid) {
    S.ui.sugarErr = ctx;
    const box = document.getElementById(`sugar-err-${ctx}`);
    if (box) box.innerHTML = `<div class="alert warn" role="alert"><b>Provjeri unos.</b> ${h(SUGAR_TEXT.invalid)}</div>`;
    return;
  }
  S.ui.sugarErr = null;
  if (ctx === 'recheck') {
    const { res } = await saveMeasurement(raw, 'recheck', null);
    S.ui.recheck = res;
    render();
    return;
  }
  if (ctx === 'anytime') {
    const { res, m } = await saveMeasurement(raw, 'anytime', null);
    S.ui.anytime = S.ui.anytime || {};
    S.ui.anytime.result = res;
    if (m) {
      S.ui.anytime.gate = updateGate(S.ui.anytime.gate, m);
    }
    render();
    return;
  }
  const s = activeSession();
  if (!s) return;
  const { res, m } = await saveMeasurement(raw, ctx, s.id);
  if (ctx === 'unwell') {
    s.unwell.gate = m ? updateGate(s.unwell.gate, m) : (s.unwell.gate || {});
    s.unwell.gate.result = res;
  } else {
    s.gates = s.gates || {};
    const g = m ? updateGate(s.gates[ctx], m) : (s.gates[ctx] || {});
    g.result = res;
    s.gates[ctx] = g;
  }
  if (res.valid) {
    if (res.outcome === 'abort') {
      const inWeights = ctx === 'pre' || (ctx === 'unwell' && s.unwell.wasWeights);
      if (inWeights) s.weightsAbortedBySugar = true; else s.wrestlingAborted = true;
      if (s.wrestling && s.wrestling.startedAt) finishWrestlingRounds(s);
      s.gates.followup = { ...(ctx === 'unwell' ? s.unwell.gate : s.gates[ctx]) };
      if (s.unwell) s.unwell.open = false;
      s.rest = null;
      s.phase = 'aborted';
    } else if (res.outcome === 'go' && !res.lines.length && gateCanContinue(s.gates[ctx], Date.now())) {
      await saveSession(s);
      await gateContinue(ctx);
      return;
    }
  }
  await saveSession(s);
  render();
}

async function gateContinue(ctx) {
  const s = activeSession();
  if (!s) return;
  if (ctx === 'pre') s.phase = 'warmup';
  else if (ctx === 'preWrestling') {
    s.phase = 'wrestling';
    s.wrestling = {};
  }
  await saveSession(s);
  render();
}

async function endToday(ctx) {
  const s = activeSession();
  if (!s) return;
  const inWeights = ctx === 'pre' || (ctx === 'unwell' && s.unwell && s.unwell.wasWeights);
  if (inWeights) s.weightsAbortedBySugar = true; else s.wrestlingAborted = true;
  if (s.wrestling && s.wrestling.startedAt) finishWrestlingRounds(s);
  if (s.unwell) s.unwell.open = false;
  s.rest = null;
  await finalize(s);
}

function finishWrestlingRounds(s) {
  const w = s.wrestling;
  if (!w || !w.startedAt) return;
  const el = wrestlingElapsed(w, Date.now());
  const cfg = wcfg(s);
  const st = wrestlingAt(el, cfg);
  // runda se računa ako je rad te runde završen
  let done;
  if (st.phase === 'done') done = cfg.rounds;
  else if (st.phase === 'rest') done = st.round + 1;
  else done = st.round;
  w.roundsDone = done;
  w.endedAt = Date.now();
}

async function finalize(s) {
  s.status = isCompleted(s) ? 'completed' : 'aborted';
  s.endedAt = Date.now();
  s.phase = 'summary';
  s.plank = null;
  s.rest = null;
  for (const e of s.entries) {
    const ex = EXERCISES[e.key];
    e.record = s.status === 'completed' && e.sets.length ? isRecord(ex, e, allPrevEntries(e.key, s.id)) : false;
  }
  await saveSession(s);
  render();
}

async function advanceExercise(s) {
  s.exIndex += 1;
  S.ui.input = null;
  if (s.exIndex >= s.entries.length) {
    s.exIndex = s.entries.length - 1;
    s.rest = null;
    s.phase = s.light ? 'postSugar' : 'preWrestling';
  }
  await saveSession(s);
  render();
}

function isLastExercise(s) {
  return s.exIndex === s.entries.length - 1;
}

async function setDone() {
  const s = activeSession();
  const entry = currentEntry(s);
  const ex = EXERCISES[entry.key];
  const inp = S.ui.input;
  if (!inp) return;
  let set;
  if (ex.kind === 'plank') set = { seconds: inp.seconds };
  else if (ex.perSide) set = { left: inp.left, right: inp.right };
  else set = { reps: inp.reps };
  set.ts = Date.now();
  if (typeof inp.target === 'number') set.target = inp.target;
  if (ex.kind === 'single' || ex.kind === 'double') set.weight = entry.weight;
  S.ui.justSet = true;
  entry.sets.push(set);
  const lastSetOfEx = entry.sets.length >= s.setsPlanned;
  if (lastSetOfEx) entry.awaitingForm = true;
  if (!(lastSetOfEx && isLastExercise(s))) {
    s.rest = { endsAt: Date.now() + REST_SECONDS * 1000 };
    S.ui.restBeeped = false;
  }
  S.ui.input = null;
  await saveSession(s);
  render();
}

async function answerForm(v) {
  const s = activeSession();
  const entry = currentEntry(s);
  const ex = EXERCISES[entry.key];
  entry.form = v;
  entry.awaitingForm = false;
  entry.suggestion = suggestionFor({ ex, entry, setsPlanned: s.setsPlanned, light: s.light, plankUpper: entry.plankUpper });
  const p = prog(entry.key);
  p.weight = entry.weight;
  p.variant = entry.variant;
  p.lastForm = v;
  await saveProgress(p);
  await advanceExercise(s);
}

async function acceptSuggestion(i, yes) {
  const s = activeSession() || S.sessions.find((x) => x.id === S.routeArg);
  if (!s) return;
  const e = s.entries[i];
  const sug = e.suggestion;
  if (!sug) return;
  sug.status = yes ? 'accepted' : 'declined';
  if (yes) {
    const p = prog(e.key);
    if (sug.type === 'weightUp' || sug.type === 'weightDown') p.weight = sug.to;
    if (sug.type === 'variant') p.variant = sug.to;
    if (sug.type === 'plank') p.plankUpper = sug.to;
    await saveProgress(p);
  }
  await saveSession(s);
  render();
}

// ---------- Hrvanje ----------
async function wrestlingDone(s) {
  finishWrestlingRounds(s);
  s.phase = 'postSugar';
  await saveSession(s);
  render();
}

// ---------- Ticker ----------
let lastPlankBeep = null;
function tick() {
  const now = Date.now();
  document.querySelectorAll('[data-until]').forEach((el) => {
    el.textContent = mmss(+el.dataset.until - now);
  });
  document.querySelectorAll('[data-since]').forEach((el) => {
    const sec = Math.floor((now - +el.dataset.since) / 1000);
    el.textContent = `${sec} s`;
    const key = el.dataset.since;
    if (sec >= +el.dataset.target && lastPlankBeep !== key) {
      lastPlankBeep = key;
      beep(1000, 0.3, 2);
    }
  });
  checkWaitAlarms(now);
  const s = activeSession();
  if (!s) return;
  document.querySelectorAll('[data-gate]').forEach((el) => {
    const ctx = el.dataset.gate;
    const g = ctx === 'unwell' ? s.unwell && s.unwell.gate : (s.gates || {})[ctx];
    el.disabled = !gateCanContinue(g, now);
  });
  if (s.rest && s.rest.pausedRemaining == null && now >= s.rest.endsAt) {
    const late = now - s.rest.endsAt;
    s.rest = null;
    if (late < 5000) { beep(880, 0.35, 3); vibrate([300, 150, 300]); }
    const b = document.getElementById('rest-banner');
    if (b) b.remove();
    saveSession(s);
  }
  if (s.phase === 'wrestling' && s.wrestling && s.wrestling.startedAt && !(s.unwell && s.unwell.open)) {
    const el = wrestlingElapsed(s.wrestling, now);
    const st = wrestlingAt(el, wcfg(s));
    const key = `${st.round}-${st.phase}`;
    if (st.phase === 'done') {
      beep(660, 0.6, 2);
      vibrate([400, 150, 400]);
      wrestlingDone(s);
      return;
    }
    if (S.route === 'today' && S.inWorkout && S.ui.wrKey && S.ui.wrKey !== key) {
      if (st.phase === 'work') beep(1000, 0.4, 2); else beep(660, 0.6, 1);
      vibrate([400, 150, 400]);
      render();
      return;
    }
    if (st.phase === 'work' && st.remaining <= WRESTLING.warnSec && S.ui.warnKey !== key && !s.wrestling.pausedAt) {
      S.ui.warnKey = key;
      beep(1200, 0.15, 1);
    }
    const t = document.getElementById('wr-time');
    if (t) t.textContent = mmss(st.remaining * 1000);
  }
}
setInterval(tick, 250);

// ---------- Biblioteka vježbi ----------
function renderLibrary() {
  const group = (title, keys) => `<section class="card"><h3>${title}</h3><ul class="links">
    ${keys.map((k) => `<li><button class="link" data-a="go" data-r="exercise" data-arg="${k}">${h(EXERCISES[k].name)}</button></li>`).join('')}</ul></section>`;
  return `<header class="top"><h1>Vježbe</h1></header>
    <section class="card"><h3>Zagrijavanje</h3><ul class="plain">${WARMUP.map((w) => `<li>${h(w)}</li>`).join('')}</ul></section>
    ${group('Trening A', WORKOUTS.A)}
    ${group('Trening B', WORKOUTS.B)}
    <section class="card"><h3>Hrvanje</h3><ul class="links">
      ${WRESTLING_ROUNDS.map((r, i) => `<li><button class="link" data-a="go" data-r="exercise" data-arg="W${i + 1}">${i + 1}. ${h(r.name)}</button></li>`).join('')}
    </ul></section>`;
}

function renderLibraryDetail(key) {
  if (key && key.startsWith('W')) {
    const i = +key.slice(1) - 1;
    const r = WRESTLING_ROUNDS[i];
    return `<button class="btn ghost small" data-a="go" data-r="exercises">← Vježbe</button>
      <h1>${h(r.name)}</h1>${wrVideo(i)}<section class="card"><p>${h(r.text)}</p></section>`;
  }
  const ex = EXERCISES[key];
  if (!ex) return renderLibrary();
  const p = prog(key);
  let cur = '';
  if (ex.kind === 'single' || ex.kind === 'double') cur = `${p.weight} kg · ${platesText(p.weight)}`;
  else if (ex.kind === 'body') cur = `Varijanta: ${ex.variants[p.variant]}`;
  else cur = `Cilj ${ex.reps[0]}-${p.plankUpper} s`;
  return `<button class="btn ghost small" data-a="go" data-r="exercises">← Vježbe</button>
    <h1>${h(ex.name)}</h1>
    ${exVideo(key)}
    <section class="card"><h3>Ključne tačke</h3><p>${h(ex.points)}</p>
      ${ex.warning ? `<div class="alert warn"><b>Upozorenje:</b> ${h(ex.warning)}</div>` : ''}</section>
    <section class="card"><h3>Greške</h3><p>${h(ex.errors)}</p><h3>Gdje treba da osjetiš</h3><p>${h(ex.feel)}</p></section>
    <section class="card"><h3>Sada</h3><p>${h(cur)}</p>
      <p class="muted">${ex.kind === 'plank' ? '' : `${ex.reps[0]}-${ex.reps[1]} ponavljanja${ex.perSide ? ` po ${ex.sideWord}` : ''}`}</p></section>`;
}

// ---------- Napredak ----------
function chart(points, unit) {
  if (points.length < 1) return '<p class="muted">Još nema podataka.</p>';
  const W = 320; const H = 160; const P = 28;
  const xs = points.map((p) => p.x); const ys = points.map((p) => p.y);
  const x0 = Math.min(...xs); const x1 = Math.max(...xs);
  let y0 = Math.min(...ys); let y1 = Math.max(...ys);
  if (y0 === y1) { y0 -= 1; y1 += 1; }
  const X = (x) => (x1 === x0 ? W / 2 : P + ((x - x0) / (x1 - x0)) * (W - 2 * P));
  const Y = (y) => H - P - ((y - y0) / (y1 - y0)) * (H - 2 * P);
  const line = points.map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafikon">
    <line x1="${P}" y1="${H - P}" x2="${W - P}" y2="${H - P}" class="axis"/>
    <text x="2" y="${Y(y1) + 4}" class="lbl">${formatDecimal(y1)}</text>
    <text x="2" y="${Y(y0) + 4}" class="lbl">${formatDecimal(y0)}</text>
    <text x="${P}" y="${H - 6}" class="lbl">${fmtDate(x0)}</text>
    <text x="${W - P}" y="${H - 6}" class="lbl" text-anchor="end">${fmtDate(x1)}</text>
    <polyline points="${line}" class="ln"/>
    ${points.map((p) => `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="4" class="pt"/>`).join('')}
  </svg><p class="muted">Zadnje: ${formatDecimal(last.y)} ${unit}</p>`;
}

function exerciseSeries(key) {
  const ex = EXERCISES[key];
  const pts = [];
  [...S.sessions].sort((a, b) => a.startedAt - b.startedAt).forEach((s) => {
    const e = (s.entries || []).find((x) => x.key === key && x.sets.length);
    if (!e) return;
    const best = Math.max(...e.sets.map((st) => setValue(ex, st)));
    pts.push({ x: s.startedAt, y: best, w: Math.max(...e.sets.map((st) => setWeight(e, st))) });
  });
  return pts;
}

const FORM_CHIP = { clean: ['Č', 'Čista'], ok: ['M', 'Može bolje'], bad: ['L', 'Loša'] };
function formCard() {
  const rows = Object.keys(EXERCISES).map((k) => {
    const list = formHistory(S.sessions, k, 10);
    const chips = list.length
      ? list.map((f) => `<span class="fchip ${f.form}" title="${fmtDate(f.ts)}: ${FORM_CHIP[f.form][1]}">${FORM_CHIP[f.form][0]}</span>`).join('')
      : '<span class="muted small-t">još nema</span>';
    return `<li><div class="fname">${h(EXERCISES[k].name)}</div><div class="fchips" aria-label="${list.map((f) => FORM_CHIP[f.form][1]).join(', ') || 'još nema'}">${chips}</div></li>`;
  }).join('');
  return `<section class="card" id="form-card"><h3>Ocjena forme (zadnjih 10)</h3>
    <p class="muted small-t">Od starije prema novijoj. <span class="fchip clean">Č</span> čista · <span class="fchip ok">M</span> može bolje · <span class="fchip bad">L</span> loša</p>
    <ul class="flist">${rows}</ul></section>`;
}

function renderProgress() {
  const tab = S.ui.progTab || 'charts';
  const parts = [`<header class="top"><h1>Napredak</h1></header>
    <div class="tabs"><button class="tab ${tab === 'charts' ? 'on' : ''}" data-a="prog-tab" data-t="charts">Grafikoni</button>
    <button class="tab ${tab === 'history' ? 'on' : ''}" data-a="prog-tab" data-t="history">Istorija</button></div>`];
  if (tab === 'charts') {
    const body = [...S.body].sort((a, b) => a.ts - b.ts);
    parts.push(`<button class="btn secondary" data-a="go" data-r="bodyForm">Upiši težinu i struk</button>`);
    parts.push(`<section class="card"><h3>Težina</h3>${chart(body.filter((b) => b.weight != null).map((b) => ({ x: b.ts, y: b.weight })), 'kg')}</section>`);
    parts.push(`<section class="card"><h3>Struk</h3>${chart(body.filter((b) => b.waist != null).map((b) => ({ x: b.ts, y: b.waist })), 'cm')}</section>`);
    const key = S.ui.chartEx || 'A1';
    const ex = EXERCISES[key];
    const pts = exerciseSeries(key);
    const weighted = ex.kind === 'single' || ex.kind === 'double';
    parts.push(`<section class="card"><h3>Po vježbi</h3>
      <select class="sel" data-a="chart-ex">${Object.keys(EXERCISES).map((k) => `<option value="${k}" ${k === key ? 'selected' : ''}>${h(EXERCISES[k].name)}</option>`).join('')}</select>
      ${weighted ? `<h4>Težina (kg)</h4>${chart(pts.map((p) => ({ x: p.x, y: p.w })), 'kg')}` : ''}
      <h4>${ex.kind === 'plank' ? 'Najduže (s)' : 'Najbolja serija (ponavljanja)'}</h4>${chart(pts.map((p) => ({ x: p.x, y: p.y })), ex.kind === 'plank' ? 's' : 'pon.')}
    </section>`);
    parts.push(formCard());
  } else {
    const items = [];
    S.sessions.filter((s) => s.closed).forEach((s) => items.push({ ts: s.startedAt, html: `<b>Trening ${s.type}</b> · ${s.status === 'completed' ? 'završen' : 'prekinut'}${s.light ? ' · lagani' : ''}
      <div class="muted">${s.entries.filter((e) => e.sets.length).map((e) => h(EXERCISES[e.key].name)).join(', ')}</div>
      <div class="row"><button class="btn ghost small" data-a="go" data-r="editSession" data-arg="${s.id}">Ispravi</button>
      <button class="btn ghost small" data-a="del" data-store="sessions" data-id="${s.id}">Obriši</button></div>` }));
    S.body.forEach((b) => items.push({ ts: b.ts, html: `<b>Mjere</b> · ${b.weight != null ? `${formatDecimal(b.weight)} kg` : ''} ${b.waist != null ? `· struk ${formatDecimal(b.waist)} cm` : ''}
      <div class="row"><button class="btn ghost small" data-a="edit-body" data-id="${b.id}">Ispravi</button>
      <button class="btn ghost small" data-a="del" data-store="body" data-id="${b.id}">Obriši</button></div>` }));
    S.measurements.forEach((m) => items.push({ ts: m.ts, html: `<b>Šećer</b> · ${formatDecimal(m.value)} mmol/L · <span class="muted">${h({ pre: 'prije treninga', preWrestling: 'prije hrvanja', post: 'poslije treninga', unwell: 'loše mi je', anytime: 'loše mi je', followup: 'ponovno mjerenje' }[m.context] || '')}</span>
      <div class="row"><button class="btn ghost small" data-a="edit-meas" data-id="${m.id}">Ispravi</button>
      <button class="btn ghost small" data-a="del" data-store="measurements" data-id="${m.id}">Obriši</button></div>` }));
    items.sort((a, b) => b.ts - a.ts);
    parts.push(items.length ? `<ul class="hist">${items.map((it) => `<li><div class="muted">${fmtDate(it.ts)} ${fmtTime(it.ts)}</div>${it.html}</li>`).join('')}</ul>` : '<p class="muted">Još nema zapisa.</p>');
  }
  return parts.join('');
}

function renderBodyForm() {
  const edit = S.ui.editBody ? S.body.find((b) => b.id === S.ui.editBody) : null;
  return `<header class="top"><h1>${edit ? 'Ispravi mjere' : 'Težina i struk'}</h1></header>
    <section class="card">
      <label class="lbl" for="bw">Težina (kg)</label>
      <input id="bw" class="num" type="text" inputmode="decimal" value="${edit && edit.weight != null ? h(formatDecimal(edit.weight)) : ''}">
      <label class="lbl" for="bwaist">Struk u visini pupka (cm)</label>
      <input id="bwaist" class="num" type="text" inputmode="decimal" value="${edit && edit.waist != null ? h(formatDecimal(edit.waist)) : ''}">
      <div id="body-err"></div>
    </section>
    <button class="btn primary big" data-a="body-save">Sačuvaj</button>
    <button class="btn ghost" data-a="body-cancel">Odustani</button>`;
}

function renderEditSession(id) {
  const s = S.sessions.find((x) => x.id === id);
  if (!s) return renderProgress();
  const rows = s.entries.map((e, i) => {
    const ex = EXERCISES[e.key];
    if (!e.sets.length) return '';
    const weighted = ex.kind === 'single' || ex.kind === 'double';
    return `<section class="card"><h3>${h(ex.name)}</h3>
      ${e.sets.map((st, j) => {
        const sw = setWeight(e, st);
        const wsel = weighted ? `<label class="lbl">Serija ${j + 1}: težina (kg)</label><select class="sel" data-edit-w="${i}:${j}">${weightList(ex.kind).map((w) => `<option ${w === sw ? 'selected' : ''}>${w}</option>`).join('')}</select>` : '';
        const f = (name, v, lbl) => `<label class="lbl">${lbl}</label><input class="num sm" inputmode="numeric" data-edit="${i}:${j}:${name}" value="${v}">`;
        let inner;
        if (ex.kind === 'plank') inner = f('seconds', st.seconds, `Serija ${j + 1} (s)`);
        else if (ex.perSide) inner = f('left', st.left, `Serija ${j + 1} lijeva`) + f('right', st.right, 'desna');
        else inner = f('reps', st.reps, `Serija ${j + 1}`);
        return `<div class="edit-set">${wsel}${inner}</div>`;
      }).join('')}</section>`;
  }).join('');
  return `<header class="top"><h1>Ispravi trening ${s.type}</h1><span class="muted">${fmtDate(s.startedAt)}</span></header>
    ${rows}<div id="edit-err"></div>
    <button class="btn primary big" data-a="edit-save" data-id="${s.id}">Sačuvaj</button>
    <button class="btn ghost" data-a="go" data-r="progress">Odustani</button>`;
}

// ---------- Podešavanja ----------
function renderSettings() {
  const light = !!S.settings.light;
  const vids = S.settings.videos || {};
  const slots = [...WORKOUTS.A, ...WORKOUTS.B].map((k) => ({ slot: k, name: EXERCISES[k].name, def: { id: EXERCISES[k].video, start: 0, short: true } }))
    .concat(WRESTLING_ROUNDS.map((r, i) => ({ slot: `W${i + 1}`, name: `Hrvanje ${i + 1}: ${r.name}`, def: { id: r.video, start: 0, short: true } })));
  return `<header class="top"><h1>Podešavanja</h1></header>
    <section class="card">
      <button class="toggle ${light ? 'on' : ''}" data-a="toggle-light" role="switch" aria-checked="${light}">
        <span>Lagani trening</span><span class="tg">${light ? 'UKLJUČEN' : 'ISKLJUČEN'}</span></button>
      <p>1 serija po vježbi i bez hrvanja.</p>
      <p class="muted">${h(LIGHT_NOTE)}</p>
    </section>
    <section class="card"><h3>Šećer</h3><p>${h(SUGAR_TEXT.settingsNote)}</p>
      <button class="btn secondary" data-a="export-csv">Izvezi mjerenja šećera (CSV)</button></section>
    <section class="card"><h3>Backup</h3>
      <p class="muted">Zadnji backup: ${S.settings.lastBackupAt ? fmtDate(S.settings.lastBackupAt) : 'nikad'}</p>
      <button class="btn secondary" data-a="export-json">Izvezi sve (JSON)</button>
      <label class="btn secondary file-btn">Uvezi iz JSON fajla<input type="file" accept="application/json,.json" id="import-file" hidden></label>
    </section>
    <section class="card"><h3>Video linkovi</h3><p class="muted">Zalijepi YouTube link ili ID. Prazno = početni video.</p>
      ${slots.map((x) => {
        const o = vids[x.slot];
        return `<label class="lbl" for="vid-${x.slot}">${h(x.name)}</label>
        <div class="row"><input id="vid-${x.slot}" class="txt" type="url" value="${o ? h(watchUrl(o)) : ''}" placeholder="${h(watchUrl(x.def))}">
        <button class="btn secondary small" data-a="vid-save" data-slot="${x.slot}">Sačuvaj</button></div>`;
      }).join('')}
      <div id="vid-msg"></div>
    </section>
    <section class="card"><h3>Čuvanje</h3><p id="persist-status" class="muted">Provjeravam…</p>
      <p class="muted">Verzija ${APP_VERSION}</p></section>`;
}

// ---------- Izvoz / uvoz ----------
function download(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function exportJson() {
  const data = await db.exportAll();
  const backup = buildBackup(data);
  download(`my-training-backup-${localDateKey(Date.now())}.json`, JSON.stringify(backup), 'application/json');
  await setSetting('lastBackupAt', Date.now());
  render();
}

async function importJson(file) {
  const text = await file.text();
  let backup;
  try { backup = parseBackup(text); } catch (e) {
    await modal({ title: 'Uvoz nije moguć', text: e.message, buttons: [{ label: 'U redu', value: true, cls: 'primary' }] });
    return;
  }
  const ok = await confirmBox('Uvoz ZAMJENJUJE sve postojeće podatke na ovom telefonu. Nastaviti?', 'Da, zamijeni', 'Odustani');
  if (!ok) return;
  await db.replaceAll(backup.data);
  await load();
  S.inWorkout = false;
  await modal({ text: 'Podaci su uvezeni.', buttons: [{ label: 'U redu', value: true, cls: 'primary' }] });
  go('today');
}

// ---------- SLIKE POD ŠIFROM ----------
const PHOTO_LABELS = { front: 'Sprijeda', side: 'Sa strane', back: 'Straga' };
const COMPARE_OFFER_DAYS = 30;

function revokePhotoUrls() {
  for (const u of S.photoUrls) URL.revokeObjectURL(u);
  S.photoUrls = [];
}

// Zaključava: ključ i dešifrovane slike nestaju iz memorije i s ekrana.
function lockPhotos() {
  const was = !!S.pkey;
  S.pkey = null;
  S.photos = [];
  revokePhotoUrls();
  document.querySelectorAll('img[data-thumb], img[data-full]').forEach((img) => { img.removeAttribute('src'); });
  S.ui.cmp = null;
  return was;
}

// Kamera ili galerija otvorena: slike ostaju otključane do 2 minute u pozadini (stvarno vrijeme).
const PICK_GRACE_MS = 2 * 60 * 1000;
const PICK_WAIT_MS = 4000;
function stopPicking(lock) {
  S.picking = false;
  S.pickHiddenAt = null;
  if (lock && S.pkey) lockPhotos();
  if (S.route === 'photos') render();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    if (S.picking) {
      S.pickHiddenAt = Date.now();
    } else if (S.pkey) {
      lockPhotos();
      if (S.route === 'photos') render();
    }
    return;
  }
  if (S.picking) {
    if (S.pickHiddenAt && Date.now() - S.pickHiddenAt >= PICK_GRACE_MS && S.pkey) {
      lockPhotos();
      if (S.route === 'photos') render();
    }
    // Povratak bez slike: zaključaj.
    const started = S.pickStartedAt;
    setTimeout(() => {
      if (S.picking && !S.processing && S.pickStartedAt === started) stopPicking(true);
    }, PICK_WAIT_MS);
  }
});

// 1 slika, 2 slike, 5 slika
function plural(n, one, few, many) {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return one;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return few;
  return many;
}
function fmtMB(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${formatDecimal(bytes / (1024 * 1024))} MB`;
}
function weeksBetween(a, b) {
  return Math.round(Math.abs(b - a) / (7 * DAY));
}

function photoMsg() {
  const m = S.ui.photoMsg;
  if (!m) return '';
  return `<div class="alert ${m.kind}" role="status">${m.title ? `<b>${h(m.title)}</b>` : ''}${m.lines.map((l) => `<p>${h(l)}</p>`).join('')}</div>`;
}

function renderPhotos() {
  const sub = S.routeArg || '';
  if (S.ui.photoImport) return renderPhotoImport();
  if (!S.vaultRec) return renderPhotoSetup();
  if (!S.pkey) return renderPhotoLocked();
  if (sub.startsWith('view:')) return renderPhotoView(sub.slice(5));
  if (sub === 'compare') return renderPhotoCompare();
  if (sub === 'changePw') return renderChangePw();
  return renderPhotoMain();
}

function importPhotosButton() {
  return `<label class="btn ghost small file-btn">Uvezi slike iz backupa<input type="file" accept="application/json,.json" id="photo-import" hidden></label>`;
}

function renderPhotoSetup() {
  return `<header class="top"><h1>Slike</h1></header>
    <section class="card">
      <p>Slike napretka čuvaju se šifrovane, samo na ovom telefonu.</p>
      <div class="alert danger"><b>UPOZORENJE</b><p>Ako zaboraviš šifru, slike se ne mogu vratiti.</p></div>
      <label class="lbl" for="pw1">Nova šifra (najmanje 8 znakova)</label>
      <input id="pw1" class="txt pw" type="password" autocomplete="new-password">
      <label class="lbl" for="pw2">Ponovi šifru</label>
      <input id="pw2" class="txt pw" type="password" autocomplete="new-password">
      <div id="pw-msg">${photoMsg()}</div>
    </section>
    <button class="btn primary big" data-p="setup">Postavi šifru</button>
    ${importPhotosButton()}`;
}

function pendingNote() {
  if (!S.pending) return '';
  return `<div class="alert info" id="pending-note"><b>Slika čeka</b><p>Upiši šifru da je sačuvaš. Do tada je samo u memoriji.</p></div>`;
}

function renderPhotoImport() {
  const imp = S.ui.photoImport;
  return `<header class="top"><h1>Uvoz slika</h1></header>
    <section class="card">
      <p>Fajl: ${h(imp.name)} · ${imp.parsed.photos.length} ${plural(imp.parsed.photos.length, 'slika', 'slike', 'slika')}</p>
      <p class="muted">Upiši šifru koja je važila kad je backup napravljen. Dok provjera ne uspije, postojeće slike se ne diraju.</p>
      <label class="lbl" for="pw-import">Šifra ovog fajla</label>
      <input id="pw-import" class="txt pw" type="password" autocomplete="off">
      <div id="pw-msg">${photoMsg()}</div>
    </section>
    <button class="btn primary big" data-p="import-go">Provjeri i uvezi</button>
    <button class="btn ghost" data-p="import-cancel">Odustani</button>`;
}

function renderPhotoLocked() {
  return `<header class="top"><h1>Slike</h1></header>
    ${pendingNote()}
    <section class="card">
      <p>Odjeljak je zaključan.</p>
      <label class="lbl" for="pw-unlock">Šifra</label>
      <input id="pw-unlock" class="txt pw" type="password" autocomplete="current-password">
      <div id="pw-msg">${photoMsg()}</div>
    </section>
    <button class="btn primary big" data-p="unlock">Otključaj</button>
    ${importPhotosButton()}`;
}

function photosByLabel(label) {
  return S.photos.filter((p) => p.label === label).sort((a, b) => a.ts - b.ts);
}

function compareOfferLabel(now) {
  if (!S.photos.length) return null;
  const first = Math.min(...S.photos.map((p) => p.ts));
  const ref = Math.max(first, S.settings.compareOfferAt || 0);
  if (now - ref < COMPARE_OFFER_DAYS * DAY) return null;
  return Object.keys(PHOTO_LABELS).find((l) => photosByLabel(l).length >= 2) || null;
}

function renderPhotoMain() {
  const now = Date.now();
  const label = S.ui.plabel || 'front';
  const parts = [`<header class="top"><h1>Slike</h1><button class="btn ghost small" data-p="lock">Zaključaj</button></header>`];
  const offer = compareOfferLabel(now);
  if (offer) {
    parts.push(`<section class="card hl"><h3>Prošlo je ${COMPARE_OFFER_DAYS} dana</h3><p>Uporedi prvu i zadnju sliku (${h(PHOTO_LABELS[offer])}).</p>
      <div class="row"><button class="btn primary" data-p="offer-yes" data-l="${offer}">Uporedi</button>
      <button class="btn ghost" data-p="offer-no">Kasnije</button></div></section>`);
  }
  if (S.pending) parts.push(pendingCard());
  parts.push(`<section class="card"><h3>Dodaj sliku</h3>
    <div class="seg">${Object.entries(PHOTO_LABELS).map(([k, v]) => `<button class="seg-b ${k === label ? 'on' : ''}" data-p="label" data-l="${k}" aria-pressed="${k === label}">${v}</button>`).join('')}</div>
    <label class="btn primary big file-pick">Slikaj<input type="file" accept="image/*" capture="environment" data-photo-input="camera" hidden></label>
    <label class="btn secondary big file-pick">Iz galerije<input type="file" accept="image/*" data-photo-input="gallery" hidden></label>
    <div id="photo-msg">${photoMsg()}</div>
  </section>`);
  for (const [k, v] of Object.entries(PHOTO_LABELS)) {
    const list = photosByLabel(k);
    if (!list.length) continue;
    parts.push(`<section class="card"><h3>${v} (${list.length})</h3><div class="thumbs">
      ${list.map((p) => `<button class="thumb" data-p="view" data-id="${p.id}"><img data-thumb="${p.id}" alt="${h(v)} ${fmtDate(p.ts)}"><span>${fmtDate(p.ts)}</span></button>`).join('')}
    </div></section>`);
  }
  if (S.photos.length >= 2) parts.push('<button class="btn secondary big" data-p="compare">Uporedi slike</button>');
  const used = S.photos.reduce((n, p) => n + p.data.byteLength + p.thumb.byteLength, 0);
  parts.push(`<section class="card"><h3>Prostor</h3><p>Slike zauzimaju ${fmtMB(used)} (${S.photos.length} ${plural(S.photos.length, 'slika', 'slike', 'slika')}).</p>
    <p class="muted" id="storage-est"></p></section>`);
  parts.push(`<section class="card"><h3>Backup slika</h3><p class="muted">Poseban fajl. Slike ostaju šifrovane i otvaraju se istom šifrom.</p>
    <button class="btn secondary" data-p="export">Izvezi slike (šifrovano)</button>
    ${importPhotosButton()}</section>`);
  parts.push(`<section class="card"><h3>Šifra</h3>
    <button class="btn secondary" data-p="go-changePw">Promijeni šifru</button>
    <button class="btn unwell" data-p="wipe" style="width:100%;margin-top:10px">Obriši sve slike i šifru</button></section>`);
  return parts.join('');
}

function renderPhotoView(id) {
  const p = S.photos.find((x) => x.id === id);
  if (!p) return renderPhotoMain();
  return `<header class="top"><h1>${h(PHOTO_LABELS[p.label] || '')}</h1><span class="muted">${fmtDate(p.ts)}</span></header>
    <div class="photo-full"><img data-full="${p.id}" alt="Slika ${fmtDate(p.ts)}"></div>
    <button class="btn unwell" data-p="del-one" data-id="${p.id}" style="width:100%;margin-top:6px">Obriši ovu sliku</button>
    <button class="btn secondary big" data-p="back">Nazad</button>`;
}

function todayInput() {
  return localDateKey(Date.now());
}
function pendingCard() {
  const p = S.pending;
  if (!p.url) p.url = URL.createObjectURL(new Blob([p.thumb], { type: 'image/jpeg' }));
  const gallery = p.source === 'gallery';
  return `<section class="card hl" id="pending-card"><h3>Nova slika · ${h(PHOTO_LABELS[p.label])}</h3>
    <img class="pending-img" src="${p.url}" alt="Nova slika">
    ${gallery ? `<label class="lbl" for="photo-date">Datum slike</label>
    <input id="photo-date" class="txt" type="date" value="${todayInput()}" max="${todayInput()}">` : ''}
    <div id="pending-msg"></div>
    <div class="row"><button class="btn primary" data-p="pending-save">Sačuvaj sliku</button>
    <button class="btn ghost" data-p="pending-drop">Odbaci</button></div></section>`;
}
function dropPending() {
  const p = S.pending;
  if (!p) return;
  if (p.url) URL.revokeObjectURL(p.url);
  p.full.fill(0);
  p.thumb.fill(0);
  S.pending = null;
}

function renderPhotoCompare() {
  const c = S.ui.cmp || {};
  const label = c.label || Object.keys(PHOTO_LABELS).find((l) => photosByLabel(l).length >= 2) || 'front';
  const list = photosByLabel(label);
  const a = list.find((p) => p.id === c.a) || list[0];
  const b = list.find((p) => p.id === c.b) || list[list.length - 1];
  S.ui.cmp = { label, a: a && a.id, b: b && b.id, pos: c.pos ?? 50 };
  const opts = (sel) => list.map((p) => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${fmtDate(p.ts)}</option>`).join('');
  let body = '<p class="muted">Za poređenje trebaju bar dvije slike s istom oznakom.</p>';
  if (list.length >= 2 && a && b) {
    body = `<div class="row"><select class="sel" data-p-sel="a">${opts(a.id)}</select><select class="sel" data-p-sel="b">${opts(b.id)}</select></div>
      <p class="cmp-info">${fmtDate(a.ts)} → ${fmtDate(b.ts)} · ${weeksBetween(a.ts, b.ts)} ${plural(weeksBetween(a.ts, b.ts), 'sedmica', 'sedmice', 'sedmica')}</p>
      <div class="cmp" id="cmp">
        <img data-full="${b.id}" alt="Kasnija slika ${fmtDate(b.ts)}">
        <div class="cmp-top" id="cmp-top" style="clip-path: inset(0 ${100 - S.ui.cmp.pos}% 0 0)"><img data-full="${a.id}" alt="Ranija slika ${fmtDate(a.ts)}"></div>
        <div class="cmp-line" id="cmp-line" style="left:${S.ui.cmp.pos}%"></div>
      </div>
      <input type="range" min="0" max="100" value="${S.ui.cmp.pos}" class="cmp-range" id="cmp-range" aria-label="Klizač za poređenje">
      <div class="row muted small-t"><span>← ${fmtDate(a.ts)}</span><span style="margin-left:auto">${fmtDate(b.ts)} →</span></div>`;
  }
  return `<header class="top"><h1>Poređenje</h1></header>
    <div class="seg">${Object.entries(PHOTO_LABELS).map(([k, v]) => `<button class="seg-b ${k === label ? 'on' : ''}" data-p="cmp-label" data-l="${k}">${v}</button>`).join('')}</div>
    ${body}
    <button class="btn secondary big" data-p="back">Nazad</button>`;
}

function renderChangePw() {
  return `<header class="top"><h1>Promijeni šifru</h1></header>
    <section class="card">
      <label class="lbl" for="pw-old">Stara šifra</label>
      <input id="pw-old" class="txt pw" type="password" autocomplete="current-password">
      <label class="lbl" for="pw1">Nova šifra (najmanje 8 znakova)</label>
      <input id="pw1" class="txt pw" type="password" autocomplete="new-password">
      <label class="lbl" for="pw2">Ponovi novu šifru</label>
      <input id="pw2" class="txt pw" type="password" autocomplete="new-password">
      <div class="alert warn"><b>UPOZORENJE</b><p>Ako zaboraviš šifru, slike se ne mogu vratiti.</p></div>
      <div id="pw-msg">${photoMsg()}</div>
    </section>
    <button class="btn primary big" data-p="changePw">Promijeni šifru</button>
    <button class="btn ghost" data-p="back">Odustani</button>`;
}

// Dešifruje samo slike koje su na ekranu. Ako se u međuvremenu zaključa, sve se briše.
async function hydratePhotos() {
  const key = S.pkey;
  if (!key) return;
  const imgs = [...document.querySelectorAll('img[data-thumb]:not([src]), img[data-full]:not([src])')];
  for (const img of imgs) {
    const full = img.hasAttribute('data-full');
    const p = S.photos.find((x) => x.id === (full ? img.dataset.full : img.dataset.thumb));
    if (!p) continue;
    let url;
    try {
      const bytes = full ? await decryptBytes(key, p.iv, p.data) : await decryptBytes(key, p.tIv, p.thumb);
      url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
      bytes.fill(0);
    } catch { continue; }
    if (S.pkey !== key || !img.isConnected) { URL.revokeObjectURL(url); continue; }
    S.photoUrls.push(url);
    img.src = url;
  }
  const est = document.getElementById('storage-est');
  if (est && navigator.storage && navigator.storage.estimate) {
    try {
      const e = await navigator.storage.estimate();
      if (e.quota) est.textContent = `Aplikacija ukupno: ${fmtMB(e.usage || 0)}. Slobodno za aplikaciju: oko ${fmtMB(Math.max(0, e.quota - (e.usage || 0)))}.`;
    } catch { /* nije podržano */ }
  }
}

async function loadPhotos() {
  S.photos = await db.all('photos');
}

function setPhotoMsg(kind, lines, title) {
  S.ui.photoMsg = { kind, lines, title };
}

function isQuota(e) {
  return !!e && (e.name === 'QuotaExceededError' || /quota/i.test(String(e.message || '')));
}

async function addPhoto(file, source) {
  if (!file) { stopPicking(true); return; }
  S.processing = true;
  setPhotoMsg('info', ['Obrađujem sliku…']);
  if (S.route === 'photos') render();
  const label = S.ui.plabel || 'front';
  try {
    let img;
    try { img = await processImage(file); } catch {
      setPhotoMsg('warn', ['Ovu sliku ne mogu otvoriti. Probaj drugu.'], 'Slika nije sačuvana.');
      return;
    }
    dropPending();
    // Slika je samo u memoriji dok se ne šifruje i sačuva.
    S.pending = { full: img.full, thumb: img.thumb, w: img.w, h: img.h, label, source, ts: Date.now() };
    if (source === 'camera' && S.pkey) await savePending(Date.now());
    else if (S.pkey) setPhotoMsg('info', ['Izaberi datum slike i sačuvaj.']);
    else S.ui.photoMsg = null;
  } finally {
    S.processing = false;
    S.picking = false;
    S.pickHiddenAt = null;
    if (S.route === 'photos') render();
  }
}

async function savePending(ts) {
  const key = S.pkey;
  const p = S.pending;
  if (!key || !p) return false;
  const f = await encryptBytes(key, p.full);
  const t = await encryptBytes(key, p.thumb);
  const now = Date.now();
  const rec = { id: newId(), ts, addedAt: now, label: p.label, w: p.w, h: p.h, iv: f.iv, data: f.data, tIv: t.iv, thumb: t.data };
  try {
    await db.put('photos', rec);
  } catch (e) {
    setPhotoMsg('danger', [isQuota(e) ? 'Nema dovoljno mjesta na telefonu. Postojeće slike i podaci su sačuvani.' : 'Greška pri čuvanju. Postojeće slike su sačuvane.'], 'Slika nije sačuvana.');
    return false;
  }
  const source = p.source;
  dropPending();
  if (S.pkey === key) S.photos.push(rec);
  if (!S.settings.photosAddedAt || (S.settings.photoBackupAt || 0) >= S.settings.photosAddedAt) await setSetting('photosPendingSince', now);
  await setSetting('photosAddedAt', now);
  const lines = ['Slika je sačuvana.'];
  if (source === 'camera') lines.push('Provjeri je li slika ostala i u galeriji.');
  setPhotoMsg('ok', lines);
  return true;
}

async function exportPhotos() {
  const photos = await db.all('photos');
  const rec = await db.get('vault', 'main');
  if (!rec) return;
  download(`my-training-slike-${localDateKey(Date.now())}.json`, buildPhotoBackup(rec, photos), 'application/json');
  await setSetting('photoBackupAt', Date.now());
  setPhotoMsg('ok', ['Backup slika je izvezen. Slike u njemu su šifrovane.']);
  render();
}

// Uvoz backupa slika: prvo šifra tog fajla i provjera. Postojeće slike se ne diraju dok to ne uspije.
async function importPhotos(file) {
  const text = await file.text();
  let parsed;
  try { parsed = parsePhotoBackup(text); } catch (e) {
    await modal({ title: 'Uvoz nije moguć', text: e.message, buttons: [{ label: 'U redu', value: true, cls: 'primary' }] });
    return;
  }
  S.ui.photoImport = { parsed, name: file.name || 'backup' };
  S.ui.photoMsg = null;
  go('photos', 'import');
}

async function importPhotosGo(el) {
  const imp = S.ui.photoImport;
  if (!imp) return;
  const pw = pwValue('pw-import');
  el.disabled = true;
  el.textContent = 'Provjeravam…';
  let key;
  try {
    key = await unlockVault(imp.parsed.record, pw);
  } catch {
    clearPw();
    setPhotoMsg('warn', ['Pogrešna šifra za ovaj fajl. Postojeće slike nisu dirane.']);
    render();
    return;
  }
  clearPw();
  // Provjeri da se svaka slika može otvoriti.
  try {
    for (const ph of imp.parsed.photos) {
      const t = await decryptBytes(key, ph.tIv, ph.thumb);
      t.fill(0);
    }
  } catch {
    setPhotoMsg('danger', ['Fajl je oštećen. Postojeće slike nisu dirane.'], 'Uvoz nije moguć.');
    render();
    return;
  }
  const hasExisting = !!(await db.get('vault', 'main')) || (await db.all('photos')).length > 0;
  if (hasExisting) {
    const ok = await confirmBox('Šifra je tačna. Uvoz ZAMJENJUJE sve postojeće slike i šifru. Poslije uvoza važi šifra ovog fajla. Nastaviti?', 'Da, zamijeni', 'Odustani');
    if (!ok) { S.ui.photoImport = null; S.ui.photoMsg = null; go('photos'); return; }
  }
  try {
    await replacePhotos(imp.parsed.record, imp.parsed.photos);
  } catch (e) {
    setPhotoMsg('danger', [isQuota(e) ? 'Nema dovoljno mjesta na telefonu. Postojeće slike su ostale.' : 'Greška pri uvozu. Postojeće slike su ostale.'], 'Uvoz nije uspio.');
    render();
    return;
  }
  lockPhotos();
  S.ui.photoImport = null;
  S.vaultRec = imp.parsed.record;
  S.pkey = key;
  await loadPhotos();
  setPhotoMsg('ok', [`Uvezeno slika: ${imp.parsed.photos.length}. Važi šifra ovog fajla.`]);
  go('photos');
}

function pwValue(id) {
  const el = document.getElementById(id);
  return el ? el.value : '';
}
function clearPw() {
  document.querySelectorAll('input.pw').forEach((i) => { i.value = ''; });
}

document.addEventListener('click', async (ev) => {
  if (ev.target.closest('label.file-pick')) {
    S.picking = true;
    S.pickStartedAt = Date.now();
    S.pickHiddenAt = null;
    return;
  }
  const el = ev.target.closest('[data-p]');
  if (!el || el.disabled) return;
  const a = el.dataset.p;
  switch (a) {
    case 'setup': {
      const err = checkNewPassword(pwValue('pw1'), pwValue('pw2'));
      if (err) { setPhotoMsg('warn', [err]); document.getElementById('pw-msg').innerHTML = photoMsg(); return; }
      el.disabled = true; el.textContent = 'Radim…';
      const { record, dataKey } = await createVault(pwValue('pw1'));
      clearPw();
      await db.put('vault', record);
      S.vaultRec = record;
      S.pkey = dataKey;
      await loadPhotos();
      setPhotoMsg('ok', ['Šifra je postavljena. Zapamti je: bez nje se slike ne mogu vratiti.']);
      render();
      break;
    }
    case 'unlock': {
      const pw = pwValue('pw-unlock');
      el.disabled = true; el.textContent = 'Provjeravam…';
      try {
        S.pkey = await unlockVault(S.vaultRec, pw);
        await loadPhotos();
        S.ui.photoMsg = null;
        if (S.pending && S.pending.source === 'camera') await savePending(S.pending.ts);
        else if (S.pending) setPhotoMsg('info', ['Izaberi datum slike i sačuvaj.']);
      } catch {
        setPhotoMsg('warn', ['Pogrešna šifra.']);
      }
      clearPw();
      render();
      break;
    }
    case 'lock':
      lockPhotos();
      S.ui.photoMsg = null;
      render();
      break;
    case 'label':
      S.ui.plabel = el.dataset.l;
      document.querySelectorAll('[data-p="label"]').forEach((b) => { b.classList.toggle('on', b === el); b.setAttribute('aria-pressed', b === el); });
      break;
    case 'view':
      go('photos', `view:${el.dataset.id}`);
      break;
    case 'compare':
      S.ui.cmp = null;
      go('photos', 'compare');
      break;
    case 'cmp-label':
      S.ui.cmp = { label: el.dataset.l };
      revokePhotoUrls();
      render();
      break;
    case 'offer-yes':
    case 'offer-no':
      await setSetting('compareOfferAt', Date.now());
      if (a === 'offer-yes') { S.ui.cmp = { label: el.dataset.l }; go('photos', 'compare'); } else render();
      break;
    case 'back':
      if (!handleBack()) go('photos');
      break;
    case 'go-changePw':
      S.ui.photoMsg = null;
      go('photos', 'changePw');
      break;
    case 'changePw': {
      const err = checkNewPassword(pwValue('pw1'), pwValue('pw2'));
      if (err) { setPhotoMsg('warn', [err]); document.getElementById('pw-msg').innerHTML = photoMsg(); return; }
      el.disabled = true; el.textContent = 'Radim…';
      try {
        const { record, dataKey } = await changePassword(S.vaultRec, pwValue('pw-old'), pwValue('pw1'));
        await db.put('vault', record);
        S.vaultRec = record;
        S.pkey = dataKey;
        clearPw();
        setPhotoMsg('ok', ['Šifra je promijenjena.']);
        go('photos');
      } catch {
        clearPw();
        setPhotoMsg('warn', ['Stara šifra nije tačna.']);
        render();
      }
      break;
    }
    case 'export':
      await exportPhotos();
      break;
    case 'import-go':
      await importPhotosGo(el);
      break;
    case 'import-cancel':
      S.ui.photoImport = null;
      S.ui.photoMsg = null;
      go('photos');
      break;
    case 'pending-save': {
      const p = S.pending;
      if (!p) break;
      let ts = p.ts;
      const d = document.getElementById('photo-date');
      if (d) {
        if (!d.value) { document.getElementById('pending-msg').innerHTML = '<div class="alert warn">Izaberi datum.</div>'; break; }
        const [y, m, dd] = d.value.split('-').map(Number);
        const day = new Date(y, m - 1, dd).getTime();
        if (!(day <= Date.now())) { document.getElementById('pending-msg').innerHTML = '<div class="alert warn">Datum ne može biti u budućnosti.</div>'; break; }
        ts = localDateKey(day) === localDateKey(Date.now()) ? Date.now() : day + 12 * 3600 * 1000;
      }
      el.disabled = true;
      await savePending(ts);
      render();
      break;
    }
    case 'pending-drop':
      dropPending();
      S.ui.photoMsg = null;
      render();
      break;
    case 'del-one': {
      const ok = await confirmBox('Obrisati ovu sliku? Ne može se vratiti, osim iz backupa slika.', 'Da, obriši', 'Odustani');
      if (!ok) break;
      await db.del('photos', el.dataset.id);
      S.photos = S.photos.filter((x) => x.id !== el.dataset.id);
      revokePhotoUrls();
      setPhotoMsg('ok', ['Slika je obrisana.']);
      navStack.length = 0;
      navStack.push({ route: 'today', arg: null, inWorkout: false });
      go('photos', null, { fromBack: true });
      break;
    }
    case 'wipe': {
      const one = await modal({ title: 'Obriši sve slike i šifru', text: 'Ovo briše SVE slike i šifru s ovog telefona. Slike se ne mogu vratiti, osim iz backupa slika.', buttons: [{ label: 'Nastavi', value: true, cls: 'unwell' }, { label: 'Odustani', value: false, cls: 'secondary' }] });
      if (!one) break;
      const two = await modal({ title: 'Zadnja potvrda', text: 'Sigurno obrisati sve slike i šifru?', buttons: [{ label: 'Da, obriši sve', value: true, cls: 'unwell' }, { label: 'Odustani', value: false, cls: 'secondary' }] });
      if (!two) break;
      await replacePhotos(null, []);
      lockPhotos();
      dropPending();
      S.vaultRec = null;
      await setSetting('photosAddedAt', 0);
      setPhotoMsg('ok', ['Sve slike i šifra su obrisani.']);
      go('photos');
      break;
    }
    default:
      break;
  }
});

document.addEventListener('change', async (ev) => {
  const t = ev.target;
  if (t.id === 'photo-import' && t.files && t.files[0]) {
    const f = t.files[0];
    t.value = '';
    await importPhotos(f);
  }
  if (t.dataset && t.dataset.pSel) {
    S.ui.cmp[t.dataset.pSel] = t.value;
    revokePhotoUrls();
    render();
  }
});
// Slušaoci su na samom polju: slika iz kamere stiže i ako je ekran u međuvremenu zaključan
// i polje više nije na ekranu.
function bindPhotoInputs() {
  document.querySelectorAll('input[data-photo-input]').forEach((inp) => {
    if (inp.bound) return;
    inp.bound = true;
    inp.addEventListener('change', async () => {
      const f = inp.files && inp.files[0];
      const src = inp.dataset.photoInput;
      inp.value = '';
      await addPhoto(f, src);
    });
    inp.addEventListener('cancel', () => stopPicking(true));
  });
}
document.addEventListener('input', (ev) => {
  if (ev.target.id === 'cmp-range') {
    const v = +ev.target.value;
    S.ui.cmp.pos = v;
    document.getElementById('cmp-top').style.clipPath = `inset(0 ${100 - v}% 0 0)`;
    document.getElementById('cmp-line').style.left = `${v}%`;
  }
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && ev.target.id === 'pw-unlock') { ev.preventDefault(); document.querySelector('[data-p="unlock"]')?.click(); }
});

// ---------- Klikovi ----------
document.addEventListener('click', async (ev) => {
  const navBtn = ev.target.closest('#nav button');
  if (navBtn) {
    const r = navBtn.dataset.go;
    if (r === 'today') S.inWorkout = !!activeSession() && S.inWorkout;
    // Glavne kartice: Nazad vodi na Danas, a s Danas izlazi iz aplikacije.
    const inWk = S.inWorkout && !!activeSession();
    navStack.length = 0;
    if (r !== 'today') navStack.push({ route: 'today', arg: null, inWorkout: inWk });
    go(r, null, { fromBack: true });
    return;
  }
  if (ev.target.closest('#update-btn')) {
    if (activeSession()) return;
    S.userUpdate = true;
    if (S.updateReg && S.updateReg.waiting) S.updateReg.waiting.postMessage('skipWaiting');
    else location.reload();
    return;
  }
  const el = ev.target.closest('[data-a]');
  if (!el || el.disabled) return;
  const a = el.dataset.a;
  const s = activeSession();
  switch (a) {
    case 'go':
      if (el.dataset.r === 'bodyForm') S.ui.editBody = null;
      go(el.dataset.r, el.dataset.arg || null);
      break;
    case 'start':
      await startWorkout();
      break;
    case 'resume':
      S.inWorkout = true;
      render();
      break;
    case 'cancel-start': {
      if (!s) break;
      const hasMeas = S.measurements.some((m) => m.sessionId === s.id);
      if (hasMeas) {
        s.status = 'aborted'; s.closed = true; s.endedAt = Date.now();
        await saveSession(s);
      } else {
        S.sessions = S.sessions.filter((x) => x.id !== s.id);
        await db.del('sessions', s.id);
      }
      S.inWorkout = false;
      go('today');
      break;
    }
    case 'anytime':
      S.ui.anytime = {};
      go('anytime');
      break;
    case 'anytime-close':
      S.ui.anytime = null;
      go('today');
      break;
    case 'sugar-save':
      await handleSugarSave(el.dataset.ctx);
      break;
    case 'remeasure': {
      const ctx = el.dataset.ctx;
      const inp = document.getElementById(`sugar-${ctx}`);
      if (inp) { inp.value = ''; inp.focus(); }
      break;
    }
    case 'gate-continue':
      await gateContinue(el.dataset.ctx);
      break;
    case 'sugar-end-today':
      await endToday(el.dataset.ctx);
      break;
    case 'warm-check':
      s.warmup = s.warmup || [];
      s.warmup[+el.dataset.i] = !s.warmup[+el.dataset.i];
      await saveSession(s);
      render();
      break;
    case 'warm-done':
      s.phase = 'exercise';
      s.exIndex = 0;
      await saveSession(s);
      render();
      break;
    case 'video-load':
      S.ui.videoLoaded = `${el.dataset.slot}:${el.dataset.v}`;
      {
        const box = el.closest('.video');
        const [id, start, short] = el.dataset.v.split(':');
        box.innerHTML = videoIframe({ id, start: +start, short: short === '1' });
      }
      break;
    case 'step': {
      const f = el.dataset.f;
      const d = +el.dataset.d;
      const inp = S.ui.input;
      if (!inp) break;
      const stepSize = f === 'seconds' ? 5 : 1;
      inp[f] = Math.max(0, Math.min(f === 'seconds' ? 600 : 99, inp[f] + d * stepSize));
      const out = document.getElementById(`val-${f}`);
      if (out) out.textContent = inp[f];
      break;
    }
    case 'set-done':
      await setDone();
      break;
    case 'form':
      await answerForm(el.dataset.v);
      break;
    case 'rest-add':
      if (s && s.rest) {
        s.rest.endsAt = Math.max(s.rest.endsAt, Date.now()) + REST_ADD_SECONDS * 1000;
        const t = document.querySelector('#rest-banner [data-until]');
        if (t) t.dataset.until = s.rest.endsAt;
        await saveSession(s);
        tick();
      }
      break;
    case 'rest-skip':
      if (s) {
        s.rest = null;
        const b = document.getElementById('rest-banner');
        if (b) b.remove();
        await saveSession(s);
      }
      break;
    case 'fix-last': {
      const entry = currentEntry(s);
      const last = entry.sets.pop();
      if (typeof last.weight === 'number') entry.weight = last.weight;
      entry.awaitingForm = false;
      entry.form = null;
      await saveSession(s);
      S.ui.input = null;
      const ex = EXERCISES[entry.key];
      const target = targetFor({ ex, setIndex: entry.sets.length, prevEntry: prevEntry(entry.key, s.id), weight: entry.weight, variant: entry.variant, plankUpper: entry.plankUpper, light: s.light });
      ensureInput(s, ex, entry, target);
      Object.assign(S.ui.input, last);
      render();
      break;
    }
    case 'skip-ex': {
      const ok = await confirmBox('Preskočiti ovu vježbu?', 'Preskoči', 'Ne');
      if (!ok) break;
      const entry = currentEntry(s);
      entry.skipped = true;
      entry.awaitingForm = false;
      s.plank = null;
      await advanceExercise(s);
      break;
    }
    case 'swap-ex': {
      const entry = currentEntry(s);
      const target = EXERCISES[entry.slot].swap;
      const ne = makeEntry(target, entry.slot);
      ne.swappedFrom = entry.slot;
      s.entries[s.exIndex] = ne;
      S.ui.input = null;
      await saveSession(s);
      render();
      break;
    }
    case 'change-weight': {
      const entry = currentEntry(s);
      const ex = EXERCISES[entry.key];
      const w = await pickModal('Težina po bučici', weightList(ex.kind).map((x) => ({ label: `${x} kg · ${platesText(x)}`, value: x })));
      if (w === null || w === undefined) break;
      entry.weight = w;
      S.ui.input = null;
      await saveSession(s);
      render();
      break;
    }
    case 'plank-start':
      s.plank = { startedAt: Date.now() };
      await saveSession(s);
      render();
      break;
    case 'plank-stop': {
      const sec = Math.floor((Date.now() - s.plank.startedAt) / 1000);
      s.plank = null;
      if (S.ui.input) S.ui.input.seconds = sec;
      await saveSession(s);
      render();
      break;
    }
    case 'skip-pw':
      s.phase = 'wrestling';
      s.wrestling = {};
      await saveSession(s);
      render();
      break;
    case 'end-no-wrestling':
      s.phase = 'postSugar';
      await saveSession(s);
      render();
      break;
    case 'wr-start':
      s.wrestling = { startedAt: Date.now(), pausedTotal: 0, level: S.settings.wrestlingLevel || 1 };
      S.ui.warnKey = null;
      beep(1000, 0.4, 2);
      vibrate([400, 150, 400]);
      await saveSession(s);
      render();
      break;
    case 'wr-pause': {
      const w = s.wrestling;
      if (w.pausedAt) {
        w.pausedTotal = (w.pausedTotal || 0) + (Date.now() - w.pausedAt);
        w.pausedAt = null;
      } else {
        w.pausedAt = Date.now();
        w.autoPaused = false;
      }
      await saveSession(s);
      render();
      break;
    }
    case 'wr-end': {
      const ok = await confirmBox('Završiti hrvanje?', 'Završi', 'Ne');
      if (ok) await wrestlingDone(s);
      break;
    }
    case 'to-summary':
      await finalize(s);
      break;
    case 'end-workout': {
      const ok = await confirmBox('Završiti trening sada?', 'Završi', 'Ne');
      if (!ok) break;
      s.rest = null;
      s.plank = null;
      if (s.wrestling && s.wrestling.startedAt) finishWrestlingRounds(s);
      s.phase = 'postSugar';
      await saveSession(s);
      render();
      break;
    }
    case 'unwell-open':
      pauseTimers(s);
      s.unwell = { open: true, wasWeights: weightsPhase(s), gate: null };
      await saveSession(s);
      render();
      break;
    case 'unwell-back':
    case 'unwell-continue':
      resumeTimers(s);
      s.unwell.open = false;
      await saveSession(s);
      render();
      break;
    case 'unwell-stop': {
      s.unwell.open = false;
      s.rest = null;
      if (s.wrestling && s.wrestling.startedAt) finishWrestlingRounds(s);
      s.phase = 'postSugar';
      await saveSession(s);
      render();
      break;
    }
    case 'sug-yes':
    case 'sug-no':
      await acceptSuggestion(+el.dataset.i, a === 'sug-yes');
      break;
    case 'close-session':
      s.closed = true;
      await saveSession(s);
      S.inWorkout = false;
      S.ui = { justClosed: s.status === 'completed' };
      go(el.dataset.photo ? 'photos' : 'today');
      break;
    case 'prog-tab':
      S.ui.progTab = el.dataset.t;
      render();
      break;
    case 'body-save': {
      const wRaw = $('#bw').value.trim();
      const cRaw = $('#bwaist').value.trim();
      const w = wRaw ? parseDecimal(wRaw) : null;
      const c = cRaw ? parseDecimal(cRaw) : null;
      const err = (t) => { $('#body-err').innerHTML = `<div class="alert warn"><b>Provjeri unos.</b> ${h(t)}</div>`; };
      if (w === null && c === null) { err('Upiši bar jednu vrijednost.'); break; }
      if (w !== null && !(w >= 30 && w <= 300)) { err('Težina mora biti od 30 do 300 kg.'); break; }
      if (c !== null && !(c >= 40 && c <= 200)) { err('Struk mora biti od 40 do 200 cm.'); break; }
      const now = Date.now();
      const existing = S.ui.editBody ? S.body.find((b) => b.id === S.ui.editBody) : null;
      const rec = existing ? { ...existing, weight: w, waist: c } : { id: newId(), ts: now, date: localDateKey(now), weight: w, waist: c };
      const i = S.body.findIndex((b) => b.id === rec.id);
      if (i === -1) S.body.push(rec); else S.body[i] = rec;
      await db.put('body', rec);
      S.ui.editBody = null;
      go(existing ? 'progress' : 'today');
      break;
    }
    case 'body-cancel':
      S.ui.editBody = null;
      go('today');
      break;
    case 'edit-body':
      S.ui.editBody = el.dataset.id;
      go('bodyForm');
      break;
    case 'edit-meas': {
      const m = S.measurements.find((x) => x.id === el.dataset.id);
      if (!m) break;
      const wrap = document.createElement('div');
      wrap.className = 'modal-wrap';
      wrap.innerHTML = `<div class="modal"><h2>Ispravi šećer</h2>
        <input class="num" id="meas-edit" type="text" inputmode="decimal" value="${h(formatDecimal(m.value))}">
        <div id="meas-err"></div>
        <div class="modal-btns"><button class="btn primary" data-m="ok">Sačuvaj</button><button class="btn ghost" data-m="no">Odustani</button></div></div>`;
      document.body.appendChild(wrap);
      wrap.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-m]');
        if (!b) return;
        if (b.dataset.m === 'ok') {
          const v = parseDecimal(wrap.querySelector('#meas-edit').value);
          if (!(v >= 1 && v <= 35)) { wrap.querySelector('#meas-err').innerHTML = `<div class="alert warn">${h(SUGAR_TEXT.invalid)}</div>`; return; }
          m.value = v;
          await db.put('measurements', m);
        }
        wrap.remove();
        render();
      });
      break;
    }
    case 'del': {
      const ok = await confirmBox('Obrisati ovaj zapis? Ovo se ne može vratiti.', 'Obriši', 'Odustani');
      if (!ok) break;
      const store = el.dataset.store;
      const id = el.dataset.id;
      await db.del(store, id);
      if (store === 'sessions') S.sessions = S.sessions.filter((x) => x.id !== id);
      if (store === 'body') S.body = S.body.filter((x) => x.id !== id);
      if (store === 'measurements') S.measurements = S.measurements.filter((x) => x.id !== id);
      render();
      break;
    }
    case 'edit-save': {
      const sess = S.sessions.find((x) => x.id === el.dataset.id);
      let bad = false;
      document.querySelectorAll('[data-edit]').forEach((inp) => {
        const [i, j, f] = inp.dataset.edit.split(':');
        const v = parseInt(inp.value, 10);
        if (!Number.isFinite(v) || v < 0 || v > 600) { bad = true; return; }
        sess.entries[+i].sets[+j][f] = v;
      });
      document.querySelectorAll('[data-edit-w]').forEach((sel) => {
        const [i, j] = sel.dataset.editW.split(':');
        sess.entries[+i].sets[+j].weight = +sel.value;
      });
      if (bad) { $('#edit-err').innerHTML = '<div class="alert warn"><b>Provjeri unos.</b> Upiši cijele brojeve.</div>'; break; }
      await saveSession(sess);
      go('progress');
      break;
    }
    case 'toggle-pause':
      await setSetting('pause', !S.settings.pause);
      render();
      break;
    case 'level-up':
    case 'level-down': {
      const cur = S.settings.wrestlingLevel || 1;
      const to = a === 'level-up' ? cur + 1 : cur - 1;
      const ok = await confirmBox(`Hrvanje: pređi na nivo N${to}? ${levelText(to)}.`, `Da, N${to}`, 'Ne');
      if (!ok) break;
      await setSetting('wrestlingLevel', to);
      await setSetting('wrestlingLevelSince', Date.now());
      render();
      break;
    }
    case 'toggle-light':
      await setSetting('light', !S.settings.light);
      render();
      break;
    case 'vid-save': {
      const slot = el.dataset.slot;
      const val = document.getElementById(`vid-${slot}`).value.trim();
      const vids = { ...(S.settings.videos || {}) };
      const msg = $('#vid-msg');
      if (!val) {
        delete vids[slot];
        await setSetting('videos', vids);
        msg.innerHTML = '<div class="alert ok">Vraćen početni video.</div>';
        break;
      }
      const v = parseVideo(val);
      if (!v) { msg.innerHTML = '<div class="alert warn"><b>Provjeri link.</b> To nije YouTube link.</div>'; break; }
      vids[slot] = v;
      await setSetting('videos', vids);
      msg.innerHTML = '<div class="alert ok">Sačuvano.</div>';
      break;
    }
    case 'export-json':
      await exportJson();
      break;
    case 'photo-backup':
      await exportPhotos();
      S.ui.photoMsg = null;
      render();
      break;
    case 'export-csv':
      download(`secer-${localDateKey(Date.now())}.csv`, sugarCsv(S.measurements, S.sessions), 'text/csv');
      break;
    case 'backup-snooze':
      await setSetting('backupSnoozeUntil', Date.now() + DAY);
      render();
      break;
    default:
      break;
  }
});

document.addEventListener('change', async (ev) => {
  if (ev.target.id === 'import-file' && ev.target.files[0]) {
    const f = ev.target.files[0];
    ev.target.value = '';
    await importJson(f);
  }
  if (ev.target.matches('[data-a="chart-ex"]')) {
    S.ui.chartEx = ev.target.value;
    render();
  }
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && ev.target.matches('input[id^="sugar-"]')) {
    ev.preventDefault();
    handleSugarSave(ev.target.id.slice(6));
  }
});

window.addEventListener('online', () => render());
window.addEventListener('offline', () => render());

// ---------- Service worker i nova verzija ----------
function setupSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (S.userUpdate) location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const mark = () => { if (reg.waiting && navigator.serviceWorker.controller) { S.updateReg = reg; renderUpdateBanner(); } };
    mark();
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (nw) nw.addEventListener('statechange', () => { if (nw.state === 'installed') mark(); });
    });
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
}

async function persistStatus() {
  const el = document.getElementById('persist-status');
  let text = 'Trajno čuvanje nije podržano na ovom pregledniku.';
  if (navigator.storage && navigator.storage.persisted) {
    const p = await navigator.storage.persisted();
    text = p ? 'Trajno čuvanje: uključeno.' : 'Trajno čuvanje: preglednik ga još nije odobrio. Dodaj aplikaciju na početni ekran.';
  }
  if (el) el.textContent = text;
}

async function init() {
  await load();
  if (navigator.storage && navigator.storage.persist) {
    try { await navigator.storage.persist(); } catch { /* nije podržano */ }
  }
  render();
  setupBack();
  setupSW();
  const obs = new MutationObserver(() => { if (document.getElementById('persist-status')) persistStatus(); });
  obs.observe(main(), { childList: true });
}

init();
