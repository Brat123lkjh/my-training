import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDecimal, evaluateSugar, isSecondLow, updateGate, gateCanContinue,
  nextWorkoutType, setsPerExercise, isCompleted, trainedRecently, weeklyCount, nightCheckDue, startOfWeek,
  platesPerSide, platesText, nextWeight, prevWeight, setWeight, targetFor, suggestionFor, isRecord,
  wrestlingAt, wrestlingTotalSec, trainingBlock, lastLowWaitUntil, parseVideo, embedUrl, buildBackup, parseBackup, sugarCsv,
  watchUrl, levelCfg, levelText, roundInfo, wrestlingFinished, wrestlingLevelState, mapState, mapFieldFor, stageOfField,
  goalsBeaten, lastResultText, formHistory,
} from '../js/logic.js';
import { EXERCISES, SUGAR_TEXT, WEIGHTS_SINGLE, WEIGHTS_DOUBLE } from '../js/config.js';

const DAY = 86400000;
const BOUNDARY = ['3,8', '3,9', '4,9', '5,0', '6,9', '7,0', '13,9', '14,0'];

// ---------- 1. Šećer ----------
test('decimale sa zarezom i tačkom', () => {
  assert.equal(parseDecimal('5,5'), 5.5);
  assert.equal(parseDecimal('5.5'), 5.5);
  assert.equal(parseDecimal(' 7 '), 7);
  assert.ok(Number.isNaN(parseDecimal('abc')));
  assert.ok(Number.isNaN(parseDecimal('')));
  assert.ok(Number.isNaN(parseDecimal('5,5,5')));
});

test('šećer van 1-35 traži provjeru unosa', () => {
  for (const v of ['0,9', '35,1', 'abc', '', '-3']) {
    const r = evaluateSugar(v, 'pre');
    assert.equal(r.valid, false, v);
    assert.equal(r.outcome, 'invalid');
  }
  assert.equal(evaluateSugar('1', 'pre').valid, true);
  assert.equal(evaluateSugar('35', 'pre').valid, true);
});

test('šećer PRIJE TRENINGA na granicama', () => {
  const exp = {
    '3,8': ['abort', [SUGAR_TEXT.lowTraining, SUGAR_TEXT.swallow], 15],
    '3,9': ['wait', [SUGAR_TEXT.caution, SUGAR_TEXT.swallow], 15],
    '4,9': ['wait', [SUGAR_TEXT.caution, SUGAR_TEXT.swallow], 15],
    '5,0': ['go', [SUGAR_TEXT.juice], 0],
    '6,9': ['go', [SUGAR_TEXT.juice], 0],
    '7,0': ['go', [], 0],
    '13,9': ['go', [], 0],
    '14,0': ['high', [SUGAR_TEXT.highTraining], 0],
  };
  for (const v of BOUNDARY) {
    const r = evaluateSugar(v, 'pre');
    assert.equal(r.outcome, exp[v][0], v);
    assert.deepEqual(r.lines, exp[v][1], v);
    assert.equal(r.timerMin, exp[v][2], v);
  }
});

test('šećer PRIJE HRVANJA na granicama (ista pravila)', () => {
  const exp = { '3,8': 'abort', '3,9': 'wait', '4,9': 'wait', '5,0': 'go', '6,9': 'go', '7,0': 'go', '13,9': 'go', '14,0': 'high' };
  for (const v of BOUNDARY) {
    const r = evaluateSugar(v, 'preWrestling');
    assert.equal(r.outcome, exp[v], v);
  }
  assert.deepEqual(evaluateSugar('6,9', 'preWrestling').lines, [SUGAR_TEXT.juice]);
  assert.deepEqual(evaluateSugar('7,0', 'preWrestling').lines, []);
});

test('šećer POSLIJE TRENINGA: bez teksta o prekidu treninga', () => {
  const exp = {
    '3,8': ['wait', [SUGAR_TEXT.lowPlain, SUGAR_TEXT.swallow]],
    '3,9': ['wait', [SUGAR_TEXT.caution, SUGAR_TEXT.swallow]],
    '4,9': ['wait', [SUGAR_TEXT.caution, SUGAR_TEXT.swallow]],
    '5,0': ['done', []],
    '6,9': ['done', []],
    '7,0': ['done', []],
    '13,9': ['done', []],
    '14,0': ['done', [SUGAR_TEXT.highPlain]],
  };
  for (const v of BOUNDARY) {
    const r = evaluateSugar(v, 'post');
    assert.equal(r.outcome, exp[v][0], v);
    assert.deepEqual(r.lines, exp[v][1], v);
    for (const l of r.lines) assert.ok(!/treninga|Ne počinji/.test(l), `${v}: ${l}`);
  }
});

test('"Loše mi je": 5 do 13,9 kaže da odmoriš', () => {
  for (const v of ['5,0', '6,9', '7,0', '13,9']) {
    const r = evaluateSugar(v, 'unwell');
    assert.equal(r.outcome, 'rest');
    assert.deepEqual(r.lines, [SUGAR_TEXT.unwellOk]);
  }
  assert.equal(evaluateSugar('3,8', 'unwell').outcome, 'abort');
  assert.equal(evaluateSugar('4,9', 'unwell').outcome, 'wait');
  assert.equal(evaluateSugar('14,0', 'unwell').outcome, 'high');
  assert.deepEqual(evaluateSugar('6,0', 'anytime').lines, [SUGAR_TEXT.unwellOk]);
  assert.equal(evaluateSugar('3,8', 'anytime').outcome, 'wait');
});

test('drugo nisko mjerenje zaredom', () => {
  const now = 1_000_000_000_000;
  assert.equal(isSecondLow({ value: 3.5, ts: now - 15 * 60000 }, now), true);
  assert.equal(isSecondLow({ value: 3.9, ts: now - 15 * 60000 }, now), false);
  assert.equal(isSecondLow({ value: 3.5, ts: now - 3 * 3600000 }, now), false);
  assert.equal(isSecondLow(null, now), false);
  const r = evaluateSugar('3,5', 'pre', { secondLow: true });
  assert.ok(r.lines.includes(SUGAR_TEXT.secondLow));
  assert.ok(r.lines.includes(SUGAR_TEXT.swallow));
});

test('ekran niskog šećera uvijek ima rečenicu o gutanju', () => {
  for (const ctx of ['pre', 'preWrestling', 'post', 'unwell', 'anytime', 'followup']) {
    for (const v of ['2', '3,8', '3,9', '4,9']) {
      const r = evaluateSugar(v, ctx);
      assert.ok(r.lowScreen && r.lines.includes(SUGAR_TEXT.swallow), `${ctx} ${v}`);
    }
  }
});

test('nastavak tek poslije 15 min i mjerenja od 5 naviše upisanog NAKON isteka', () => {
  const t0 = 1_000_000_000_000;
  let g = updateGate(null, { value: 4.5, ts: t0 });
  assert.equal(gateCanContinue(g, t0 + 20 * 60000), false); // još 4,5
  g = updateGate(g, { value: 5.5, ts: t0 + 5 * 60000 });     // mjerenje prije isteka
  assert.equal(gateCanContinue(g, t0 + 10 * 60000), false);
  assert.equal(gateCanContinue(g, t0 + 60 * 60000), false, 'ranije mjerenje ne otključava ni kasnije');
  g = updateGate(g, { value: 5.5, ts: t0 + 15 * 60000 });    // tačno na isteku
  assert.equal(gateCanContinue(g, t0 + 15 * 60000), true);
  g = updateGate(g, { value: 4.2, ts: t0 + 16 * 60000 });    // opet nisko: novih 15 min
  g = updateGate(g, { value: 6, ts: t0 + 20 * 60000 });
  assert.equal(gateCanContinue(g, t0 + 40 * 60000), false, 'mjerenje prije novog isteka');
  g = updateGate(g, { value: 6, ts: t0 + 32 * 60000 });
  assert.equal(gateCanContinue(g, t0 + 32 * 60000), true);
  assert.equal(gateCanContinue(updateGate(null, { value: 8, ts: t0 }), t0), true);
  assert.equal(gateCanContinue(updateGate(null, { value: 14.5, ts: t0 }), t0), false);
});

// ---------- 2. Smjena A/B ----------
const ent = (n) => Array.from({ length: 5 }, (_, i) => ({ key: `A${i + 1}`, sets: i < n ? [{ reps: 8 }] : [] }));
let clock = 1_700_000_000_000;
const sess = (type, status, extra = {}) => {
  clock += DAY;
  return { id: `s${clock}`, type, status, startedAt: clock, endedAt: clock + 3600000, light: false, entries: ent(5), ...extra };
};

test('prvi trening je A, zatim smjena po zadnjem ZAVRŠENOM', () => {
  assert.equal(nextWorkoutType([]), 'A');
  const a = sess('A', 'completed');
  assert.equal(nextWorkoutType([a]), 'B');
  const b = sess('B', 'completed');
  assert.equal(nextWorkoutType([a, b]), 'A');
});

test('prekinut trening ne mijenja redoslijed', () => {
  const a = sess('A', 'completed');
  const bAborted = sess('B', 'aborted');
  assert.equal(nextWorkoutType([a, bAborted]), 'B');
  const bAborted2 = sess('B', 'aborted');
  assert.equal(nextWorkoutType([a, bAborted, bAborted2]), 'B');
});

test('preskočen trening (nije ni počet) ne mijenja redoslijed', () => {
  const a = sess('A', 'completed');
  clock += 7 * DAY; // sedmica bez treninga
  assert.equal(nextWorkoutType([a]), 'B');
});

test('završen = bar jedna serija na 3 od 5 vježbi', () => {
  assert.equal(isCompleted({ entries: ent(3) }), true);
  assert.equal(isCompleted({ entries: ent(2) }), false);
  assert.equal(isCompleted({ entries: ent(0) }), false);
});

test('tegovi gotovi, hrvanje prekinuto = završen; tegovi prekinuti zbog šećera = ponavlja se', () => {
  assert.equal(isCompleted({ entries: ent(5), wrestlingAborted: true }), true);
  assert.equal(isCompleted({ entries: ent(4), weightsAbortedBySugar: true }), false);
});

test('lagani trening se računa u smjenu A/B', () => {
  const a = sess('A', 'completed', { light: true });
  assert.equal(nextWorkoutType([a]), 'B');
});

test('upozorenje bez dana odmora (juče ili danas), bez blokade', () => {
  const now = new Date(2027, 0, 14, 10, 0).getTime();
  const y = { id: 'y', startedAt: new Date(2027, 0, 13, 10, 0).getTime(), entries: ent(1) };
  const old = { id: 'o', startedAt: new Date(2027, 0, 12, 10, 0).getTime(), entries: ent(5) };
  const empty = { id: 'e', startedAt: now - 3600000, entries: ent(0) };
  assert.equal(trainedRecently([y], now), true);
  assert.equal(trainedRecently([old], now), false);
  assert.equal(trainedRecently([empty], now), false);
});

test('sedmica počinje ponedjeljkom; sedmični krugovi', () => {
  const sunday = new Date(2027, 0, 17, 18).getTime();
  const monday = new Date(2027, 0, 11).getTime();
  assert.equal(startOfWeek(sunday), monday);
  const list = [
    { status: 'completed', startedAt: new Date(2027, 0, 12, 17).getTime(), endedAt: new Date(2027, 0, 12, 18).getTime() },
    { status: 'completed', startedAt: new Date(2027, 0, 10, 17).getTime(), endedAt: new Date(2027, 0, 10, 18).getTime() },
    { status: 'aborted', startedAt: new Date(2027, 0, 14, 17).getTime(), endedAt: new Date(2027, 0, 14, 18).getTime() },
  ];
  assert.equal(weeklyCount(list, sunday), 1);
});

// ---------- 3. Serije ----------
test('lagani trening = 1 serija', () => {
  assert.equal(setsPerExercise([], true, Date.now()), 1);
  const full = { status: 'completed', light: false, startedAt: 0, endedAt: 1 };
  assert.equal(setsPerExercise([full], true, 100 * DAY), 1);
});

test('2 serije prve 2 sedmice od prvog treninga BEZ laganog moda, zatim 3', () => {
  const t = new Date(2027, 0, 5, 10, 0).getTime();
  assert.equal(setsPerExercise([], false, t), 2);
  const lights = [
    { status: 'completed', light: true, startedAt: t - 40 * DAY, endedAt: t - 40 * DAY },
    { status: 'completed', light: true, startedAt: t - 30 * DAY, endedAt: t - 30 * DAY },
  ];
  assert.equal(setsPerExercise(lights, false, t), 2, 'lagani ne pokreće 2 sedmice');
  const firstFull = { status: 'completed', light: false, startedAt: t, endedAt: t + 3600000 };
  const list = [...lights, firstFull];
  assert.equal(setsPerExercise(list, false, t + 13 * DAY), 2);
  assert.equal(setsPerExercise(list, false, t + 14 * DAY - 1), 2);
  assert.equal(setsPerExercise(list, false, t + 14 * DAY), 3);
  const abortedFull = { status: 'aborted', light: false, startedAt: t - 20 * DAY, endedAt: t - 20 * DAY };
  assert.equal(setsPerExercise([abortedFull, ...list], false, t + 14 * DAY), 3, 'prekinut se ne računa');
});

test('"Izmjeri i u 02:00": prva dva treninga i prva dva bez laganog', () => {
  const mk = (id, light, day) => ({ id, light, status: 'completed', startedAt: day * DAY, endedAt: day * DAY + 1 });
  const s1 = mk('1', true, 1); const s2 = mk('2', true, 3); const s3 = mk('3', true, 5);
  const s4 = mk('4', false, 7); const s5 = mk('5', false, 9); const s6 = mk('6', false, 11);
  const all = [s1, s2, s3, s4, s5, s6];
  assert.deepEqual(all.map((s) => nightCheckDue(all, s)), [true, true, false, true, true, false]);
  assert.equal(nightCheckDue(all, { ...s3, status: 'aborted' }), false);
});

// ---------- 4. Ploče i napredovanje ----------
test('raspored ploča po strani za svaku težinu', () => {
  const exp = { 0: [], 4: [2], 8: [2, 2], 10: [5], 14: [5, 2], 18: [5, 2, 2], 20: [5, 5], 24: [5, 5, 2] };
  for (const [w, p] of Object.entries(exp)) {
    assert.deepEqual(platesPerSide(+w), p, `${w} kg`);
    assert.equal(p.reduce((a, b) => a + b, 0) * 2, +w, `zbir ${w}`);
  }
  assert.equal(platesText(14), 'Na svaku stranu: 5 + 2 kg');
  assert.equal(platesText(0), 'Bez ploča, samo ručka');
});

test('ploče su dovoljne: 8 × 5 kg i 4 × 2 kg', () => {
  const count = (list, n) => list.map((w) => {
    const p = platesPerSide(w);
    return { five: p.filter((x) => x === 5).length * 2 * n, two: p.filter((x) => x === 2).length * 2 * n };
  });
  for (const c of count(WEIGHTS_SINGLE, 1)) assert.ok(c.five <= 8 && c.two <= 4);
  for (const c of count(WEIGHTS_DOUBLE, 2)) assert.ok(c.five <= 8 && c.two <= 4);
});

test('liste težina: jedna i dvije bučice', () => {
  const seq = (kind, start) => { const out = [start]; let w = start; while ((w = nextWeight(kind, w)) !== null) out.push(w); return out; };
  assert.deepEqual(seq('single', 0), [0, 4, 8, 10, 14, 18, 20, 24]);
  assert.deepEqual(seq('double', 0), [0, 4, 10, 14, 20, 24]);
  assert.equal(nextWeight('single', 24), null);
  assert.equal(prevWeight('double', 10), 4);
  assert.equal(prevWeight('single', 0), null);
});

const set = (r) => ({ reps: r });
const side = (l, r) => ({ left: l, right: r });

test('prijedlog veće težine: sve serije na gornjoj granici i forma čista', () => {
  const ex = EXERCISES.A1; // 8-12, jedna bučica
  const entry = { weight: 14, sets: [set(12), set(12)], form: 'clean' };
  assert.deepEqual(suggestionFor({ ex, entry, setsPlanned: 2, light: false }).to, 18);
  assert.equal(suggestionFor({ ex, entry: { ...entry, form: 'ok' }, setsPlanned: 2 }), null);
  assert.equal(suggestionFor({ ex, entry: { ...entry, sets: [set(12), set(11)] }, setsPlanned: 2 }), null);
  assert.equal(suggestionFor({ ex, entry: { ...entry, sets: [set(12)] }, setsPlanned: 2 }), null, 'nisu sve serije');
  assert.equal(suggestionFor({ ex, entry, setsPlanned: 2, light: true }), null, 'lagani: bez prijedloga');
});

test('dvije bučice idu po listi za dvije', () => {
  const ex = EXERCISES.A3;
  const entry = { weight: 10, sets: [set(12), set(12), set(12)], form: 'clean' };
  assert.equal(suggestionFor({ ex, entry, setsPlanned: 3 }).to, 14);
  assert.equal(suggestionFor({ ex, entry: { ...entry, weight: 4 }, setsPlanned: 3 }).to, 10);
});

test('po ruci: obje strane moraju doći do gornje granice', () => {
  const ex = EXERCISES.A2;
  const ok = { weight: 14, sets: [side(12, 12), side(12, 12)], form: 'clean' };
  assert.equal(suggestionFor({ ex, entry: ok, setsPlanned: 2 }).to, 18);
  const one = { ...ok, sets: [side(12, 12), side(12, 11)] };
  assert.equal(suggestionFor({ ex, entry: one, setsPlanned: 2 }), null);
});

test('iznad 24 kg ne ide: predloži sporije spuštanje', () => {
  const ex = EXERCISES.A1;
  const s = suggestionFor({ ex, entry: { weight: 24, sets: [set(12), set(12)], form: 'clean' }, setsPlanned: 2 });
  assert.equal(s.type, 'info');
  assert.match(s.text, /sporije/);
});

test('bugarski čučanj: poslije 0 kg lista za jednu bučicu', () => {
  const ex = EXERCISES.B1;
  const s = suggestionFor({ ex, entry: { weight: 0, sets: [side(10, 10)], form: 'clean' }, setsPlanned: 1 });
  assert.equal(s.to, 4);
});

test('sklekovi: 3 sekunde, zatim noge na stolici; veslanje ispod stola: 3 sekunde', () => {
  const sk = EXERCISES.B2;
  const e = (v) => ({ variant: v, sets: [set(15), set(15)], form: 'clean' });
  assert.equal(suggestionFor({ ex: sk, entry: e(0), setsPlanned: 2 }).to, 1);
  assert.equal(suggestionFor({ ex: sk, entry: e(1), setsPlanned: 2 }).to, 2);
  assert.equal(suggestionFor({ ex: sk, entry: e(2), setsPlanned: 2 }), null);
  const vs = EXERCISES.B3;
  const e2 = (v) => ({ variant: v, sets: [set(12)], form: 'clean' });
  assert.equal(suggestionFor({ ex: vs, entry: e2(0), setsPlanned: 1 }).to, 1);
  assert.equal(suggestionFor({ ex: vs, entry: e2(1), setsPlanned: 1 }), null);
});

test('plank: na gornjoj granici +10 s, najviše 90', () => {
  const ex = EXERCISES.B5;
  const e = (sec) => ({ sets: [{ seconds: sec }, { seconds: sec }], form: 'clean' });
  assert.equal(suggestionFor({ ex, entry: e(45), setsPlanned: 2, plankUpper: 45 }).to, 55);
  assert.equal(suggestionFor({ ex, entry: e(44), setsPlanned: 2, plankUpper: 45 }), null);
  assert.equal(suggestionFor({ ex, entry: e(85), setsPlanned: 2, plankUpper: 85 }).to, 90);
  assert.equal(suggestionFor({ ex, entry: e(90), setsPlanned: 2, plankUpper: 90 }), null);
});

test('forma "Loša": manja težina; bez tega: manje ponavljanja i sporije', () => {
  const s = suggestionFor({ ex: EXERCISES.A1, entry: { weight: 14, sets: [set(12)], form: 'bad' }, setsPlanned: 1 });
  assert.equal(s.type, 'weightDown');
  assert.equal(s.to, 10);
  const b = suggestionFor({ ex: EXERCISES.B2, entry: { variant: 0, sets: [set(10)], form: 'bad' }, setsPlanned: 1 });
  assert.equal(b.type, 'info');
  assert.match(b.text, /manje ponavljanja i sporije spuštanje/);
  const z = suggestionFor({ ex: EXERCISES.B1, entry: { weight: 0, sets: [side(8, 8)], form: 'bad' }, setsPlanned: 1 });
  assert.match(z.text, /manje ponavljanja/);
});

test('"Prošli ja": cilj iz iste serije prošlog puta', () => {
  const ex = EXERCISES.A1;
  const prev = { weight: 14, sets: [set(10), set(9)], form: 'clean' };
  assert.equal(targetFor({ ex, setIndex: 0, prevEntry: prev, weight: 14 }), 11);
  assert.equal(targetFor({ ex, setIndex: 1, prevEntry: prev, weight: 14 }), 10);
  assert.equal(targetFor({ ex, setIndex: 2, prevEntry: prev, weight: 14 }), 8, 'nova serija: donja granica');
  assert.equal(targetFor({ ex, setIndex: 0, prevEntry: { ...prev, sets: [set(12)] }, weight: 14 }), 12, 'ne preko gornje');
  assert.equal(targetFor({ ex, setIndex: 0, prevEntry: prev, weight: 18 }), 8, 'veća težina: donja granica');
  assert.equal(targetFor({ ex, setIndex: 0, prevEntry: { ...prev, form: 'bad' }, weight: 14 }), 10, 'loša forma: isto');
  assert.equal(targetFor({ ex, setIndex: 0, prevEntry: prev, weight: 14, light: true }), 10, 'lagani: isto');
  assert.equal(targetFor({ ex, setIndex: 0, prevEntry: null, weight: 14 }), 8);
});

test('"Prošli ja": po strani od slabije strane; plank +5 s; nova varijanta = donja', () => {
  assert.equal(targetFor({ ex: EXERCISES.A2, setIndex: 0, prevEntry: { weight: 14, sets: [side(10, 9)] }, weight: 14 }), 10);
  assert.equal(targetFor({ ex: EXERCISES.B5, setIndex: 0, prevEntry: { sets: [{ seconds: 35 }] }, plankUpper: 45 }), 40);
  assert.equal(targetFor({ ex: EXERCISES.B5, setIndex: 0, prevEntry: { sets: [{ seconds: 43 }] }, plankUpper: 45 }), 45);
  assert.equal(targetFor({ ex: EXERCISES.B2, setIndex: 0, prevEntry: { variant: 0, sets: [set(15)] }, variant: 1 }), 8);
});

test('rekord', () => {
  const ex = EXERCISES.A1;
  const prev = [{ weight: 14, sets: [set(10)] }, { weight: 14, sets: [set(11)] }];
  assert.equal(isRecord(ex, { weight: 14, sets: [set(12)] }, prev), true);
  assert.equal(isRecord(ex, { weight: 14, sets: [set(11)] }, prev), false);
  assert.equal(isRecord(ex, { weight: 18, sets: [set(8)] }, prev), true);
  assert.equal(isRecord(ex, { weight: 14, sets: [set(12)] }, []), false, 'prvi put nije rekord');
});

// ---------- Hrvanje i video ----------
test('hrvanje: 5 rundi, 1 min rada i 1 min pauze', () => {
  assert.deepEqual(wrestlingAt(0), { round: 0, phase: 'work', remaining: 60 });
  assert.deepEqual(wrestlingAt(59), { round: 0, phase: 'work', remaining: 1 });
  assert.deepEqual(wrestlingAt(60), { round: 0, phase: 'rest', remaining: 60 });
  assert.deepEqual(wrestlingAt(120), { round: 1, phase: 'work', remaining: 60 });
  assert.equal(wrestlingTotalSec(), 540);
  assert.deepEqual(wrestlingAt(539), { round: 4, phase: 'work', remaining: 1 });
  assert.equal(wrestlingAt(540).phase, 'done');
});

test('video linkovi', () => {
  assert.deepEqual(parseVideo('3O77G_yiFUw'), { id: '3O77G_yiFUw', start: 0 });
  assert.deepEqual(parseVideo('https://www.youtube.com/watch?v=gBAhX5t-GW4&t=200s'), { id: 'gBAhX5t-GW4', start: 200 });
  assert.deepEqual(parseVideo('https://youtu.be/gBAhX5t-GW4?t=718'), { id: 'gBAhX5t-GW4', start: 718 });
  assert.deepEqual(parseVideo('https://youtube.com/shorts/zF0jbubK_jU'), { id: 'zF0jbubK_jU', start: 0, short: true });
  assert.equal(parseVideo('https://example.com/x'), null);
  assert.match(embedUrl({ id: 'gBAhX5t-GW4', start: 24 }), /^https:\/\/www\.youtube-nocookie\.com\/embed\/gBAhX5t-GW4\?.*start=24/);
});

// ---------- 5. Backup ----------
test('izvoz pa uvoz vraća iste podatke', () => {
  const data = {
    sessions: [{ id: 's1', type: 'A', status: 'completed', startedAt: 1, entries: [{ key: 'A1', weight: 14, sets: [{ reps: 10 }] }] }],
    measurements: [{ id: 'm1', ts: 2, value: 6.4, context: 'pre', sessionId: 's1' }],
    body: [{ id: 'b1', ts: 3, date: '2027-01-03', weight: 80.5, waist: 85 }],
    progress: [{ key: 'A1', weight: 14, variant: 0, plankUpper: 12, lastForm: 'clean' }],
    settings: [{ key: 'light', value: true }, { key: 'videos', value: { A1: { id: 'abcdefghijk', start: 5 } } }],
  };
  const text = JSON.stringify(buildBackup(data, 123));
  const back = parseBackup(text);
  assert.deepEqual(back.data, data);
  assert.throws(() => parseBackup('nije json'), /JSON/);
  assert.throws(() => parseBackup('{"app":"drugo","data":{}}'), /backup/);
});

test('CSV mjerenja: datum, vrijeme, šećer, oznaka, trening', () => {
  const ts = new Date(2027, 0, 5, 10, 25).getTime();
  const csv = sugarCsv([{ id: 'm', ts, value: 6.4, context: 'pre', sessionId: 's1' }], [{ id: 's1', type: 'A' }]);
  const lines = csv.replace('\uFEFF', '').split('\r\n');
  assert.equal(lines[0], 'Datum;Vrijeme;Šećer (mmol/L);Oznaka;Trening');
  assert.equal(lines[1], '05.01.2027.;10:25;6,4;Prije treninga;Trening A');
});

// ---------- 6. Zabrana novog treninga ----------
const T0 = new Date(2027, 0, 5, 10, 0).getTime();
const MIN = 60000;
const m = (value, context, ts) => ({ id: `${context}${ts}${value}`, value, context, ts });

test('nisko (ispod 3,9) prije treninga: tog dana nema novog treninga', () => {
  const list = [m(3.2, 'pre', T0)];
  assert.deepEqual(trainingBlock(list, T0 + MIN), { type: 'lowToday' });
  list.push(m(7.5, 'recheck', T0 + 20 * MIN));
  assert.deepEqual(trainingBlock(list, T0 + 60 * MIN), { type: 'lowToday' }, 'ni dobro mjerenje kasnije ne skida zabranu tog dana');
  assert.deepEqual(trainingBlock(list, new Date(2027, 0, 5, 23, 59).getTime()), { type: 'lowToday' });
  assert.equal(trainingBlock(list, new Date(2027, 0, 6, 9, 0).getTime()), null, 'sutradan može');
});

test('nisko tokom treninga, prije hrvanja i poslije prekida: tog dana nema novog', () => {
  for (const ctx of ['unwell', 'preWrestling', 'followup']) {
    assert.deepEqual(trainingBlock([m(3.8, ctx, T0)], T0 + MIN), { type: 'lowToday' }, ctx);
  }
});

test('3,9 nije dnevna zabrana, ali traži čekanje', () => {
  const b = trainingBlock([m(3.9, 'pre', T0)], T0 + MIN);
  assert.equal(b.type, 'wait');
});

test('nisko poslije treninga ili na Danas: nije dnevna zabrana, nego čekanje', () => {
  for (const ctx of ['post', 'anytime', 'recheck']) {
    const b = trainingBlock([m(3.5, ctx, T0)], T0 + MIN);
    assert.equal(b.type, 'wait', ctx);
  }
});

test('zadnje mjerenje ispod 5 (danas): 15 min i novo mjerenje od 5 do 13,9 NAKON isteka', () => {
  const list = [m(4.5, 'pre', T0)];
  let b = trainingBlock(list, T0 + MIN);
  assert.equal(b.type, 'wait');
  assert.equal(b.until, T0 + 15 * MIN);
  assert.equal(b.needMeasure, true);
  assert.equal(trainingBlock(list, T0 + 3 * 3600000).type, 'wait', 'samo vrijeme nije dovoljno');
  list.push(m(7.5, 'recheck', T0 + 5 * MIN));
  assert.equal(trainingBlock(list, T0 + 10 * MIN).type, 'wait');
  assert.equal(trainingBlock(list, T0 + 30 * MIN).type, 'wait', 'mjerenje prije isteka ne otključava');
  list.push(m(7.1, 'recheck', T0 + 16 * MIN));
  assert.equal(trainingBlock(list, T0 + 16 * MIN), null, 'mjerenje poslije isteka otključava');
});

test('poslije niskog: 14,0 nije dovoljno, 13,9 i 5,0 jesu', () => {
  assert.equal(trainingBlock([m(4.9, 'anytime', T0), m(14, 'recheck', T0 + 20 * MIN)], T0 + 30 * MIN).type, 'wait');
  assert.equal(trainingBlock([m(4.9, 'anytime', T0), m(6, 'recheck', T0 + 10 * MIN)], T0 + 30 * MIN).type, 'wait', 'prije isteka');
  assert.equal(trainingBlock([m(4.9, 'anytime', T0), m(13.9, 'recheck', T0 + 20 * MIN)], T0 + 30 * MIN), null);
  assert.equal(trainingBlock([m(4.9, 'anytime', T0), m(5, 'recheck', T0 + 20 * MIN)], T0 + 30 * MIN), null);
  assert.equal(trainingBlock([m(4.9, 'anytime', T0), m(4.95, 'recheck', T0 + 20 * MIN)], T0 + 30 * MIN).type, 'wait');
});

test('zabrana se računa iz sačuvanih mjerenja: ispravka greške je skida', () => {
  const low = m(3.2, 'pre', T0);
  assert.deepEqual(trainingBlock([low], T0 + MIN), { type: 'lowToday' });
  assert.equal(trainingBlock([{ ...low, value: 7.2 }], T0 + MIN), null, 'ispravljeno na 7,2');
  assert.equal(trainingBlock([], T0 + MIN), null, 'obrisano');
});

test('bez mjerenja ispod 5: nema zabrane', () => {
  assert.equal(trainingBlock([m(6, 'pre', T0), m(15, 'post', T0 + 60 * MIN)], T0 + 61 * MIN), null);
});

test('tajmer za zvuk ostaje i kad zabrana prestane', () => {
  const list = [m(4.5, 'pre', T0), m(7.5, 'recheck', T0 + 15 * MIN)];
  assert.equal(lastLowWaitUntil(list), T0 + 15 * MIN);
  assert.equal(trainingBlock(list, T0 + 15 * MIN), null);
  assert.equal(lastLowWaitUntil([m(6, 'pre', T0)]), null);
});

test('nisko PRETHODNIH dana: na Danas ne traži dodatno mjerenje', () => {
  const y = new Date(2027, 0, 4, 18, 0).getTime();
  assert.equal(trainingBlock([m(4.2, 'anytime', y)], T0), null);
  assert.equal(trainingBlock([m(3.5, 'post', y)], T0), null);
});

test('preko ponoći: uvijek bar 15 min od niskog mjerenja', () => {
  const late = new Date(2027, 0, 4, 23, 55).getTime();
  const b = trainingBlock([m(4.4, 'anytime', late)], new Date(2027, 0, 5, 0, 5).getTime());
  assert.equal(b.type, 'wait');
  assert.equal(b.needMeasure, false, 'samo čekanje, bez dodatnog mjerenja');
  assert.equal(b.until, late + 15 * MIN);
  assert.equal(trainingBlock([m(4.4, 'anytime', late)], new Date(2027, 0, 5, 0, 10).getTime()), null);
  const lowPre = new Date(2027, 0, 4, 23, 58).getTime();
  assert.equal(trainingBlock([m(3.5, 'pre', lowPre)], new Date(2027, 0, 5, 0, 1).getTime()).type, 'wait', 'dnevna zabrana je prošla, ali 15 min nije');
  assert.equal(trainingBlock([m(3.5, 'pre', lowPre)], new Date(2027, 0, 5, 0, 14).getTime()), null);
});

// ---------- 7. Težina uz svaku seriju ----------
test('težina se čuva uz seriju; stari zapisi koriste težinu vježbe', () => {
  const entry = { weight: 18, sets: [{ reps: 10, weight: 14 }, { reps: 9 }] };
  assert.equal(setWeight(entry, entry.sets[0]), 14);
  assert.equal(setWeight(entry, entry.sets[1]), 18, 'stari zapis bez težine u seriji');
  assert.equal(setWeight({ sets: [] }, { reps: 5 }), 0);
});

test('veća težina samo ako su sve serije na istoj težini', () => {
  const ex = EXERCISES.A1;
  const mixed = { weight: 18, sets: [{ reps: 12, weight: 14 }, { reps: 12, weight: 18 }], form: 'clean' };
  assert.equal(suggestionFor({ ex, entry: mixed, setsPlanned: 2 }), null);
  const same = { weight: 18, sets: [{ reps: 12, weight: 14 }, { reps: 12, weight: 14 }], form: 'clean' };
  assert.equal(suggestionFor({ ex, entry: same, setsPlanned: 2 }).to, 18, 'prijedlog od težine serija');
  const old = { weight: 14, sets: [{ reps: 12 }, { reps: 12 }], form: 'clean' };
  assert.equal(suggestionFor({ ex, entry: old, setsPlanned: 2 }).to, 18, 'stari zapis i dalje radi');
});

test('"Prošli ja" i rekord gledaju težinu serije', () => {
  const ex = EXERCISES.A1;
  const prev = { weight: 18, sets: [{ reps: 10, weight: 14 }, { reps: 8, weight: 18 }] };
  assert.equal(targetFor({ ex, setIndex: 0, prevEntry: prev, weight: 14 }), 11, 'serija 1 je bila na 14');
  assert.equal(targetFor({ ex, setIndex: 0, prevEntry: prev, weight: 18 }), 8, 'teže od serije 1: donja granica');
  assert.equal(targetFor({ ex, setIndex: 1, prevEntry: prev, weight: 18 }), 9);
  assert.equal(isRecord(ex, { weight: 14, sets: [{ reps: 12, weight: 14 }] }, [prev]), false, '18 kg serija je jača');
  assert.equal(isRecord(ex, { weight: 18, sets: [{ reps: 9, weight: 18 }] }, [prev]), true);
});

// ---------- 8. Shorts ----------
test('Shorts: bez zvuka, u krug, od početka; link na youtube.com/shorts', () => {
  const v = { id: '0OWbS1WiUGU', start: 0, short: true };
  const u = embedUrl(v);
  assert.match(u, /^https:\/\/www\.youtube-nocookie\.com\/embed\/0OWbS1WiUGU\?/);
  for (const part of ['autoplay=1', 'mute=1', 'loop=1', 'playlist=0OWbS1WiUGU', 'playsinline=1']) assert.ok(u.includes(part), part);
  assert.ok(!u.includes('start='));
  assert.equal(watchUrl(v), 'https://www.youtube.com/shorts/0OWbS1WiUGU');
  // vlastiti obični link ostaje kakav jeste
  assert.equal(watchUrl({ id: 'abcdefghijk', start: 30 }), 'https://www.youtube.com/watch?v=abcdefghijk&t=30s');
  assert.ok(!embedUrl({ id: 'abcdefghijk', start: 30 }).includes('mute=1'));
  const ids = [...Object.values(EXERCISES).map((e) => e.video)];
  assert.deepEqual(ids, ['0OWbS1WiUGU', 'Pw3glZCQMGM', 'maCG2yJl34o', 'wqMYwk_-P14', 'MKWBV29S6c0', 'bsAEibPzKuo', 'ba8tr1NzwXU', 'jjSaYXeKiNk', 'sMhkmr27L58', '9j8-dM55J0M']);
});

// ---------- 9. Hrvački nivoi ----------
test('nivoi N1-N5: runde, rad i pauza', () => {
  const want = [[5, 60, 60], [6, 60, 60], [5, 90, 60], [6, 90, 60], [5, 120, 60]];
  want.forEach(([r, w, p], i) => {
    const c = levelCfg(i + 1);
    assert.deepEqual([c.rounds, c.workSec, c.restSec], [r, w, p], `N${i + 1}`);
  });
  assert.equal(levelText(3), 'N3: 5 × 1:30 rad / 1:00 pauza');
  assert.equal(wrestlingTotalSec(levelCfg(2)), 6 * 60 + 5 * 60);
  const st = wrestlingAt(10 * 60 + 5, levelCfg(2));
  assert.deepEqual([st.round, st.phase], [5, 'work']);
  assert.equal(roundInfo(5).name, 'Sve zajedno', 'šesta runda ponavlja "Sve zajedno"');
  assert.equal(roundInfo(4).name, 'Sve zajedno');
  assert.equal(roundInfo(0).name, 'Stav i kretanje');
});

test('nivo: 4 završena hrvanja do ponude; stari zapisi su N1', () => {
  const w = (level, rounds, t = 10) => ({ status: 'completed', startedAt: t, wrestling: { startedAt: 1, level, roundsDone: rounds, endedAt: t } });
  assert.equal(wrestlingFinished(w(undefined, 5)), true, 'stari zapis: N1, 5 rundi');
  assert.equal(wrestlingFinished(w(2, 5)), false, 'N2 traži 6 rundi');
  assert.equal(wrestlingFinished({ status: 'completed' }), false);
  let st = wrestlingLevelState([w(undefined, 5), w(1, 5), w(1, 4)], {});
  assert.deepEqual([st.level, st.done, st.need, st.canUp, st.canDown], [1, 2, 4, false, false]);
  st = wrestlingLevelState([w(1, 5), w(1, 5), w(1, 5), w(1, 5)], {});
  assert.equal(st.canUp, true);
  st = wrestlingLevelState([w(1, 5), w(1, 5), w(1, 5), w(1, 5)], { wrestlingLevel: 2, wrestlingLevelSince: 5 });
  assert.deepEqual([st.level, st.done, st.canUp, st.canDown], [2, 0, false, true], 'novi nivo broji ispočetka');
  st = wrestlingLevelState([w(2, 6, 20)], { wrestlingLevel: 2, wrestlingLevelSince: 5 });
  assert.equal(st.done, 1);
  st = wrestlingLevelState(Array.from({ length: 6 }, () => w(5, 5)), { wrestlingLevel: 5 });
  assert.deepEqual([st.max, st.canUp], [true, false], 'N5 je najviši');
  // vraćanje na niži nivo: ranija hrvanja na tom nivou ne računaju se poslije promjene
  st = wrestlingLevelState([w(1, 5, 1), w(1, 5, 2)], { wrestlingLevel: 1, wrestlingLevelSince: 100 });
  assert.equal(st.done, 0);
});

// ---------- 10. Put do maja ----------
test('mapa: 66 polja od 29.12.2026, etape na svakih 11', () => {
  const start = new Date(2026, 11, 29, 8).getTime();
  const mk = (n, from = start) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, status: 'completed', startedAt: from + i * DAY }));
  assert.deepEqual(mapState([]), { filled: 0, fields: 66, next: 1, stage: 'Start', stageIdx: 0, finished: false });
  const before = { id: 'old', status: 'completed', startedAt: new Date(2026, 11, 28, 20).getTime() };
  const aborted = { id: 'ab', status: 'aborted', startedAt: start + 100 };
  const list = [before, aborted, ...mk(11)];
  const m = mapState(list);
  assert.equal(m.filled, 11, 'trening prije 29.12. i prekinut se ne računaju');
  assert.equal(m.stage, 'Navika');
  assert.deepEqual(mapFieldFor(list, list[12]), { field: 11, stageDone: 'Start' });
  assert.deepEqual(mapFieldFor(list, list[3]), { field: 2, stageDone: null });
  assert.equal(mapFieldFor(list, before), null);
  const full = mapState(mk(70));
  assert.deepEqual([full.filled, full.next, full.finished, full.stage], [66, null, true, 'Maj']);
  assert.equal(mapFieldFor(mk(66), mk(66)[65]).stageDone, 'Maj');
  assert.deepEqual([1, 11, 12, 22, 23, 56, 66].map(stageOfField), ['Start', 'Start', 'Navika', 'Navika', 'Snaga', 'Maj', 'Maj']);
});

// ---------- 11. Prošli ja ----------
test('pobijeđeni ciljevi: slabija strana, plank sekunde', () => {
  const s = { entries: [
    { key: 'A1', weight: 14, sets: [{ reps: 10, target: 9 }, { reps: 8, target: 9 }] },
    { key: 'A2', weight: 14, sets: [{ left: 10, right: 8, target: 9 }] },
    { key: 'B5', sets: [{ seconds: 35, target: 35 }] },
    { key: 'A3', weight: 10, sets: [{ reps: 8 }] }, // stari zapis bez cilja
  ] };
  assert.deepEqual(goalsBeaten(s), { total: 4, beaten: 2 });
});

test('zadnji rezultat i istorija ocjena forme', () => {
  assert.equal(lastResultText(EXERCISES.A1, { weight: 14, sets: [{ reps: 9 }] }), '14 kg × 9');
  assert.equal(lastResultText(EXERCISES.B1, { weight: 0, sets: [{ left: 8, right: 7 }] }), 'L 8 / D 7');
  assert.equal(lastResultText(EXERCISES.B5, { sets: [{ seconds: 40 }] }), '40 s');
  assert.equal(lastResultText(EXERCISES.A1, null), null);
  const sessions = Array.from({ length: 12 }, (_, i) => ({ startedAt: i, closed: true, entries: [{ key: 'A1', form: i === 11 ? 'bad' : 'clean', sets: [{ reps: 8 }] }] }));
  const fh = formHistory(sessions, 'A1', 10);
  assert.equal(fh.length, 10);
  assert.equal(fh[9].form, 'bad', 'najnovija zadnja');
  assert.equal(fh[0].ts, 2);
});

test('cilj u laganom treningu i poslije loše forme nije veći', () => {
  const ex = EXERCISES.A1;
  const prev = { weight: 14, form: 'clean', sets: [{ reps: 9, weight: 14 }] };
  assert.equal(targetFor({ ex, setIndex: 0, prevEntry: prev, weight: 14 }), 10);
  assert.equal(targetFor({ ex, setIndex: 0, prevEntry: prev, weight: 14, light: true }), 9);
  assert.equal(targetFor({ ex, setIndex: 0, prevEntry: { ...prev, form: 'bad' }, weight: 14 }), 9);
});
