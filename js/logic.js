// Čista logika, bez ekrana. Testira se u tests/.
import {
  SUGAR, SUGAR_TEXT, SETS_LIGHT, SETS_START, SETS_FULL, START_PERIOD_DAYS, NIGHT_CHECK_COUNT,
  WEIGHTS_SINGLE, WEIGHTS_DOUBLE, PLATES_PER_SIDE, PLANK, WRESTLING, EXERCISES,
} from './config.js';

const DAY = 24 * 60 * 60 * 1000;

// ---------- Brojevi ----------
export function parseDecimal(input) {
  if (typeof input === 'number') return Number.isFinite(input) ? input : NaN;
  const s = String(input ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  return parseFloat(s);
}

export function formatDecimal(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '';
  return String(Math.round(n * 10) / 10).replace('.', ',');
}

// ---------- Šećer ----------
export function isValidSugar(v) {
  return Number.isFinite(v) && v >= SUGAR.MIN_INPUT && v <= SUGAR.MAX_INPUT;
}

export function sugarLevel(v) {
  if (v < SUGAR.LOW) return 'low';
  if (v < SUGAR.CAUTION) return 'caution';
  if (v <= SUGAR.HIGH) return 'ok';
  return 'high';
}

// Je li prethodno mjerenje bilo nisko i skoro (dva niska zaredom)
export function isSecondLow(prevMeasurement, now) {
  if (!prevMeasurement) return false;
  if (!(prevMeasurement.value < SUGAR.LOW)) return false;
  return now - prevMeasurement.ts <= SUGAR.CONSECUTIVE_WINDOW_MIN * 60 * 1000;
}

// context: 'pre' (prije treninga), 'preWrestling', 'unwell' (loše mi je tokom treninga),
//          'post' (poslije treninga), 'anytime' (loše mi je van treninga), 'followup' (poslije prekida)
// outcome: 'invalid' | 'abort' | 'wait' | 'go' | 'high' | 'rest' | 'done'
export function evaluateSugar(value, context, { secondLow = false } = {}) {
  const v = parseDecimal(value);
  if (!isValidSugar(v)) {
    return { valid: false, value: v, level: null, outcome: 'invalid', lines: [SUGAR_TEXT.invalid], timerMin: 0, lowScreen: false };
  }
  const level = sugarLevel(v);
  const training = context === 'pre' || context === 'preWrestling' || context === 'unwell';
  const r = { valid: true, value: v, level, outcome: 'done', lines: [], timerMin: 0, lowScreen: false };

  if (level === 'low') {
    r.lines.push(training ? SUGAR_TEXT.lowTraining : SUGAR_TEXT.lowPlain);
    if (secondLow) r.lines.push(SUGAR_TEXT.secondLow);
    r.lines.push(SUGAR_TEXT.swallow);
    r.timerMin = SUGAR.WAIT_MINUTES;
    r.lowScreen = true;
    r.outcome = training ? 'abort' : 'wait';
  } else if (level === 'caution') {
    r.lines.push(SUGAR_TEXT.caution);
    r.lines.push(SUGAR_TEXT.swallow);
    r.timerMin = SUGAR.WAIT_MINUTES;
    r.lowScreen = true;
    r.outcome = 'wait';
  } else if (level === 'ok') {
    if (context === 'pre' || context === 'preWrestling') {
      if (v < SUGAR.JUICE_LINE) r.lines.push(SUGAR_TEXT.juice);
      r.outcome = 'go';
    } else if (context === 'unwell' || context === 'anytime') {
      r.lines.push(SUGAR_TEXT.unwellOk);
      r.outcome = context === 'unwell' ? 'rest' : 'done';
    } else {
      r.outcome = 'done';
    }
  } else {
    r.lines.push(training ? SUGAR_TEXT.highTraining : SUGAR_TEXT.highPlain);
    r.outcome = training ? 'high' : 'done';
  }
  return r;
}

// Kapija za nastavak poslije čekanja: zadnje mjerenje od 5 do 13,9 i prošlo je 15 min
export function gateCanContinue(gate, now) {
  if (!gate || !gate.lastLevel) return false;
  if (gate.lastLevel !== 'ok') return false;
  if (gate.waitUntil && now < gate.waitUntil) return false;
  // Otključava samo mjerenje upisano NAKON isteka čekanja.
  if (gate.waitUntil && !(gate.lastTs >= gate.waitUntil)) return false;
  return true;
}

export function updateGate(gate, measurement) {
  const g = { ...(gate || {}) };
  const level = sugarLevel(measurement.value);
  g.lastLevel = level;
  g.lastValue = measurement.value;
  g.lastTs = measurement.ts;
  if (level === 'low' || level === 'caution') {
    g.waitUntil = measurement.ts + SUGAR.WAIT_MINUTES * 60 * 1000;
  }
  return g;
}

// ---------- Zabrana novog treninga (računa se iz sačuvanih mjerenja) ----------
// Konteksti "u toku treninga": nisko ovdje = tog dana nema novog treninga.
export const DAY_BLOCK_CONTEXTS = ['pre', 'unwell', 'preWrestling', 'followup'];

// Vraća null (može), { type: 'lowToday' } ili { type: 'wait', until, needMeasure }
export function trainingBlock(measurements, now) {
  const today = startOfDay(now);
  const lowToday = measurements.some((m) => DAY_BLOCK_CONTEXTS.includes(m.context)
    && m.value < SUGAR.LOW && startOfDay(m.ts) === today);
  if (lowToday) return { type: 'lowToday' };
  const sorted = [...measurements].sort((a, b) => a.ts - b.ts);
  let idx = -1;
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].value < SUGAR.CAUTION) { idx = i; break; }
  }
  if (idx === -1) return null;
  const low = sorted[idx];
  const until = low.ts + SUGAR.WAIT_MINUTES * 60 * 1000;
  // Nisko nekog od prethodnih dana: samo mora proći 15 min (i preko ponoći).
  // Dovoljno je obavezno mjerenje na početku treninga.
  if (startOfDay(low.ts) < today) {
    return now < until ? { type: 'wait', until, needMeasure: false, previousDay: true } : null;
  }
  // Danas: treba mjerenje od 5 do 13,9 upisano NAKON isteka 15 min.
  const okAfter = sorted.slice(idx + 1).some((m) => m.ts >= until && m.value >= SUGAR.CAUTION && m.value <= SUGAR.HIGH);
  if (okAfter && now >= until) return null;
  return { type: 'wait', until, needMeasure: true, previousDay: false };
}

// Kraj čekanja od 15 min poslije zadnjeg mjerenja ispod 5 (za zvuk i vibraciju)
export function lastLowWaitUntil(measurements) {
  let last = null;
  for (const m of measurements) if (m.value < SUGAR.CAUTION && (!last || m.ts > last.ts)) last = m;
  return last ? last.ts + SUGAR.WAIT_MINUTES * 60 * 1000 : null;
}

// ---------- Datumi ----------
export function localDateKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// Sedmica počinje ponedjeljkom
export function startOfWeek(ts) {
  const d = new Date(startOfDay(ts));
  const dow = d.getDay(); // 0 = nedjelja
  const diff = dow === 0 ? 6 : dow - 1;
  d.setDate(d.getDate() - diff);
  return d.getTime();
}

// ---------- Raspored ----------
export function completedSessions(sessions) {
  return sessions
    .filter((s) => s.status === 'completed')
    .sort((a, b) => (a.endedAt || a.startedAt) - (b.endedAt || b.startedAt));
}

export function nextWorkoutType(sessions) {
  const done = completedSessions(sessions);
  if (!done.length) return 'A';
  return done[done.length - 1].type === 'A' ? 'B' : 'A';
}

export function setsPerExercise(sessions, light, now) {
  if (light) return SETS_LIGHT;
  const firstFull = completedSessions(sessions).find((s) => !s.light);
  if (!firstFull) return SETS_START;
  if (now - firstFull.startedAt < START_PERIOD_DAYS * DAY) return SETS_START;
  return SETS_FULL;
}

export function setsDoneCount(session) {
  return (session.entries || []).reduce((n, e) => n + (e.sets ? e.sets.length : 0), 0);
}

// Upozorenje: trenirao juče ili danas
export function trainedRecently(sessions, now, excludeId) {
  const today = startOfDay(now);
  const yesterday = today - DAY;
  return sessions.some((s) => s.id !== excludeId && setsDoneCount(s) > 0 && s.startedAt >= yesterday);
}

// Završen: došao do sažetka, bar jedna serija na 3 od 5 vježbi, tegovi nisu prekinuti zbog šećera
export function isCompleted(session) {
  if (session.weightsAbortedBySugar) return false;
  const withSets = (session.entries || []).filter((e) => e.sets && e.sets.length > 0).length;
  return withSets >= 3;
}

export function weeklyCount(sessions, now) {
  const from = startOfWeek(now);
  const to = from + 7 * DAY;
  return sessions.filter((s) => s.status === 'completed' && (s.endedAt || s.startedAt) >= from && (s.endedAt || s.startedAt) < to).length;
}

// "Izmjeri i u 02:00": poslije prva dva treninga i prva dva bez laganog moda
export function nightCheckDue(sessions, current) {
  if (!current || current.status !== 'completed') return false;
  const done = completedSessions(sessions);
  const all = done.findIndex((s) => s.id === current.id);
  if (all > -1 && all < NIGHT_CHECK_COUNT) return true;
  if (!current.light) {
    const full = done.filter((s) => !s.light);
    const i = full.findIndex((s) => s.id === current.id);
    if (i > -1 && i < NIGHT_CHECK_COUNT) return true;
  }
  return false;
}

// ---------- Težine i ploče ----------
export function weightList(kind) {
  if (kind === 'double') return WEIGHTS_DOUBLE;
  if (kind === 'single') return WEIGHTS_SINGLE;
  return [];
}

export function platesPerSide(weight) {
  const p = PLATES_PER_SIDE[weight];
  return p ? [...p] : null;
}

export function platesText(weight) {
  const p = platesPerSide(weight);
  if (!p) return '';
  if (!p.length) return 'Bez ploča, samo ručka';
  return `Na svaku stranu: ${p.join(' + ')} kg`;
}

export function nextWeight(kind, w) {
  const list = weightList(kind);
  return list.find((x) => x > w) ?? null;
}

export function prevWeight(kind, w) {
  const list = weightList(kind);
  const lower = list.filter((x) => x < w);
  return lower.length ? lower[lower.length - 1] : null;
}

// ---------- Ciljevi i napredovanje ----------
export function upperFor(ex, plankUpper) {
  return ex.kind === 'plank' ? plankUpper : ex.reps[1];
}

// Težina se čuva uz svaku seriju. Stari zapisi nemaju je u seriji: tada važi težina vježbe.
export function setWeight(entry, set) {
  if (set && typeof set.weight === 'number') return set.weight;
  return entry && typeof entry.weight === 'number' ? entry.weight : 0;
}

export function setValue(ex, set) {
  if (!set) return null;
  if (ex.kind === 'plank') return set.seconds;
  if (ex.perSide) return Math.min(set.left, set.right);
  return set.reps;
}

// Cilj za seriju: isti broj serije od prošlog puta + 1 (plank + 5 s), najviše gornja granica
export function targetFor({ ex, setIndex, prevEntry, weight, variant, plankUpper, light }) {
  const lo = ex.reps[0];
  const hi = upperFor(ex, plankUpper);
  if (!prevEntry || !prevEntry.sets || !prevEntry.sets[setIndex]) return lo;
  const prevSet = prevEntry.sets[setIndex];
  const raised =
    ((ex.kind === 'single' || ex.kind === 'double') && weight > setWeight(prevEntry, prevSet)) ||
    (ex.kind === 'body' && (variant ?? 0) > (prevEntry.variant ?? 0));
  if (raised) return lo;
  const base = setValue(ex, prevSet);
  if (light || prevEntry.form === 'bad') return Math.min(base, hi);
  const step = ex.kind === 'plank' ? PLANK.STEP_TARGET : 1;
  return Math.min(base + step, hi);
}

export const BAD_FORM_BODY_TEXT = 'Sljedeći put: manje ponavljanja i sporije spuštanje.';
export const BAD_FORM_PLANK_TEXT = 'Sljedeći put: kraće drži, tijelo u ravnoj liniji.';
export const MAX_WEIGHT_TEXT = 'Na 24 kg si. Ne idi teže: sljedeći put spuštaj sporije.';

// Prijedlog poslije vježbe. Vraća null ili { type, to, text }
export function suggestionFor({ ex, entry, setsPlanned, light, plankUpper }) {
  if (light || !entry || entry.skipped) return null;
  const weighted = ex.kind === 'single' || ex.kind === 'double';
  if (entry.form === 'bad') {
    if (weighted && entry.weight > 0) {
      const to = prevWeight(ex.kind, entry.weight);
      return { type: 'weightDown', to, text: `Sljedeći put lakše: ${to} kg.` };
    }
    return { type: 'info', text: ex.kind === 'plank' ? BAD_FORM_PLANK_TEXT : BAD_FORM_BODY_TEXT };
  }
  if (entry.form !== 'clean') return null;
  const hi = upperFor(ex, plankUpper);
  if (entry.sets.length < setsPlanned) return null;
  const allTop = entry.sets.every((s) => {
    if (ex.kind === 'plank') return s.seconds >= hi;
    if (ex.perSide) return s.left >= hi && s.right >= hi;
    return s.reps >= hi;
  });
  if (!allTop) return null;
  if (weighted) {
    // Veću težinu predloži samo ako su sve serije urađene na istoj težini.
    const ws = entry.sets.map((st) => setWeight(entry, st));
    if (!ws.every((w) => w === ws[0])) return null;
    const to = nextWeight(ex.kind, ws[0]);
    if (to === null) return { type: 'info', text: MAX_WEIGHT_TEXT };
    return { type: 'weightUp', to, text: `Sljedeći put teže: ${to} kg. Cilj ${ex.reps[0]} ponavljanja.` };
  }
  if (ex.kind === 'body') {
    const v = entry.variant ?? 0;
    if (v + 1 < ex.variants.length) {
      return { type: 'variant', to: v + 1, text: `Sljedeći put: ${ex.variants[v + 1]}. Cilj ${ex.reps[0]} ponavljanja.` };
    }
    return null;
  }
  if (ex.kind === 'plank') {
    if (plankUpper >= PLANK.MAX_UPPER) return null;
    const to = Math.min(plankUpper + PLANK.STEP_UPPER, PLANK.MAX_UPPER);
    return { type: 'plank', to, text: `Sljedeći put cilj do ${to} s.` };
  }
  return null;
}

// Ocjena za rekord: veće je bolje
export function entryScore(ex, entry) {
  if (!entry || !entry.sets || !entry.sets.length) return null;
  if (ex.kind === 'plank') return [Math.max(...entry.sets.map((st) => setValue(ex, st)))];
  if (ex.kind === 'body') return [entry.variant ?? 0, Math.max(...entry.sets.map((st) => setValue(ex, st)))];
  let best = null;
  for (const st of entry.sets) {
    const t = [setWeight(entry, st), setValue(ex, st)];
    if (!best || cmp(t, best) > 0) best = t;
  }
  return best;
}

function cmp(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

export function isRecord(ex, entry, previousEntries) {
  const s = entryScore(ex, entry);
  if (!s) return false;
  const prev = previousEntries.map((e) => entryScore(ex, e)).filter(Boolean);
  if (!prev.length) return false;
  return prev.every((p) => cmp(s, p) > 0);
}

// ---------- Hrvanje: stanje iz proteklog vremena ----------
export function wrestlingAt(elapsedSec, cfg = WRESTLING) {
  let t = elapsedSec;
  for (let r = 0; r < cfg.rounds; r++) {
    if (t < cfg.workSec) return { round: r, phase: 'work', remaining: cfg.workSec - t };
    t -= cfg.workSec;
    if (r === cfg.rounds - 1) break;
    if (t < cfg.restSec) return { round: r, phase: 'rest', remaining: cfg.restSec - t };
    t -= cfg.restSec;
  }
  return { round: cfg.rounds - 1, phase: 'done', remaining: 0 };
}

export function wrestlingTotalSec(cfg = WRESTLING) {
  return cfg.rounds * cfg.workSec + (cfg.rounds - 1) * cfg.restSec;
}

// ---------- Video ----------
function parseTime(t) {
  if (!t) return 0;
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (!m) return 0;
  return (parseInt(m[1] || 0, 10) * 3600) + (parseInt(m[2] || 0, 10) * 60) + parseInt(m[3] || 0, 10);
}

export function parseVideo(input) {
  const s = String(input || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return { id: s, start: 0 };
  let url;
  try { url = new URL(s); } catch { return null; }
  const host = url.hostname.replace(/^www\.|^m\./, '');
  let id = null;
  if (host === 'youtu.be') id = url.pathname.slice(1, 12);
  else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
    if (url.searchParams.get('v')) id = url.searchParams.get('v');
    else {
      const m = /\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/.exec(url.pathname);
      if (m) id = m[1];
    }
  }
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  const start = parseTime(url.searchParams.get('t') || url.searchParams.get('start'));
  return { id, start };
}

export function embedUrl(v) {
  return `https://www.youtube-nocookie.com/embed/${v.id}?rel=0&playsinline=1${v.start ? `&start=${v.start}` : ''}`;
}

export function watchUrl(v) {
  return `https://www.youtube.com/watch?v=${v.id}${v.start ? `&t=${v.start}s` : ''}`;
}

// ---------- Backup ----------
export const BACKUP_STORES = ['sessions', 'measurements', 'body', 'progress', 'settings'];

export function buildBackup(data, now = Date.now()) {
  const out = { app: 'my-training', format: 1, exportedAt: now, data: {} };
  for (const k of BACKUP_STORES) out.data[k] = Array.isArray(data[k]) ? data[k] : [];
  return out;
}

export function parseBackup(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error('Fajl nije ispravan JSON.'); }
  if (!obj || obj.app !== 'my-training' || !obj.data) throw new Error('Ovo nije backup ove aplikacije.');
  for (const k of BACKUP_STORES) {
    if (obj.data[k] !== undefined && !Array.isArray(obj.data[k])) throw new Error('Backup je oštećen.');
    if (!obj.data[k]) obj.data[k] = [];
  }
  return obj;
}

// ---------- CSV mjerenja šećera ----------
export const CONTEXT_LABELS = {
  pre: 'Prije treninga',
  preWrestling: 'Prije hrvanja',
  post: 'Poslije treninga',
  unwell: 'Loše mi je (trening)',
  anytime: 'Loše mi je',
  followup: 'Ponovno mjerenje',
  recheck: 'Mjerenje prije novog treninga',
};

function csvCell(s) {
  const t = String(s ?? '');
  return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function sugarCsv(measurements, sessions) {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const rows = [['Datum', 'Vrijeme', 'Šećer (mmol/L)', 'Oznaka', 'Trening']];
  [...measurements].sort((a, b) => a.ts - b.ts).forEach((m) => {
    const d = new Date(m.ts);
    const date = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}.`;
    const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const s = m.sessionId ? byId.get(m.sessionId) : null;
    rows.push([date, time, formatDecimal(m.value), CONTEXT_LABELS[m.context] || m.context, s ? `Trening ${s.type}` : '']);
  });
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n');
}

export function exerciseFor(key) {
  return EXERCISES[key];
}
