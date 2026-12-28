// Sve granice, liste i tekstovi pravila su ovdje, na jednom mjestu.

export const APP_VERSION = '1.2.0';

// Šećer u mmol/L
export const SUGAR = {
  MIN_INPUT: 1,      // najmanja vrijednost koju prihvatamo
  MAX_INPUT: 35,     // najveća vrijednost koju prihvatamo
  LOW: 3.9,          // ispod ovoga je nisko
  CAUTION: 5,        // od LOW do ispod ovoga: uzmi glukozu i čekaj
  JUICE_LINE: 7,     // od CAUTION do ispod ovoga: red o soku
  HIGH: 13.9,        // iznad ovoga je visoko
  WAIT_MINUTES: 15,  // tajmer do novog mjerenja
  CONSECUTIVE_WINDOW_MIN: 60, // dva niska mjerenja u ovom roku su "zaredom"
};

export const SUGAR_TEXT = {
  lowTraining: 'Danas bez treninga. Uzmi 15-20 g glukoze, izmjeri ponovo za 15 min.',
  lowPlain: 'Uzmi 15-20 g glukoze, izmjeri ponovo za 15 min.',
  caution: 'Uzmi 10-20 g glukoze i izmjeri za 15 min.',
  juice: 'Drži sok pri ruci, prije hrvanja uzmi 10 g glukoze.',
  highTraining: 'Ne počinji. Provjeri ketone i izmjeri ponovo kasnije. Ako ih ima, zovi doktora.',
  highPlain: 'Provjeri ketone i izmjeri ponovo kasnije. Ako ih ima, zovi doktora.',
  unwellOk: 'Odmori. Ako ti je i dalje loše, prekini.',
  swallow: 'Ako osoba ne može gutati: ništa u usta, 194.',
  secondLow: 'Reci ukućanima, uzmi još glukoze i zovi doktora ili 194.',
  invalid: 'Provjeri unos. Upiši broj od 1 do 35.',
  bedtime: 'Izmjeri šećer prije spavanja. Ispod 3,9: uzmi 15-20 g glukoze. Od 3,9 do ispod 5: uzmi 10-20 g. Izmjeri ponovo za 15 min i ne liježi dok ne pređe 5.',
  night: 'Izmjeri i u 02:00.',
  lowTodayBlock: 'Danas bez treninga zbog niskog šećera. Vidimo se sljedeći put.',
  waitBlock: 'Zadnji šećer je bio ispod 5. Novi trening može tek kad prođe 15 min i novo mjerenje bude od 5 do 13,9.',
  waitBlockPrevDay: 'Zadnji šećer ispod 5 bio je prije današnjeg dana. Novi trening može kad prođe 15 min od tog mjerenja.',
  alarm: 'Ako gasiš ekran, postavi alarm na telefonu.',
  settingsNote: 'Opšta pravila. Granice potvrdi s doktorom.',
};

// Raspored: 0 = nedjelja, 2 = utorak, 4 = četvrtak
export const TRAINING_DAYS = [2, 4, 0];
export const WEEKLY_GOAL = 3;
export const BODY_PROMPT_DAY = 0; // nedjelja

// Serije
export const SETS_LIGHT = 1;
export const SETS_START = 2;
export const SETS_FULL = 3;
export const START_PERIOD_DAYS = 14;
export const NIGHT_CHECK_COUNT = 2; // "Izmjeri i u 02:00" poslije prva dva treninga

export const REST_SECONDS = 90;
export const REST_ADD_SECONDS = 30;
export const BACKUP_REMIND_DAYS = 14;

// Težina = zbir ploča na JEDNOJ bučici
export const WEIGHTS_SINGLE = [0, 4, 8, 10, 14, 18, 20, 24];
export const WEIGHTS_DOUBLE = [0, 4, 10, 14, 20, 24];
export const PLATES_PER_SIDE = {
  0: [], 4: [2], 8: [2, 2], 10: [5], 14: [5, 2], 18: [5, 2, 2], 20: [5, 5], 24: [5, 5, 2],
};

export const PLANK = { STEP_TARGET: 5, STEP_UPPER: 10, MAX_UPPER: 90 };

export const STOP_HINT = 'Stani kad bi mogao još samo 2-3 čista ponavljanja.';

export const WARMUP = [
  '1 min marširanja u mjestu',
  '10 krugova rukama naprijed i 10 nazad',
  '10 čučnjeva bez tega',
  '10 pretklona ravnih leđa',
  '8 sklekova s rukama na stolu',
];

// kind: 'single' (jedna bučica), 'double' (dvije bučice), 'body' (bez tega), 'plank'
export const EXERCISES = {
  A1: {
    name: 'Čučanj s bučicom', kind: 'single', reps: [8, 12], perSide: false, start: 14,
    video: '0OWbS1WiUGU',
    points: 'Drži bučicu uspravno uz grudi, stopala u širini ramena, spuštaj se 3 sekunde, pete ostaju na podu.',
    errors: 'Pete se dižu, koljena padaju unutra, leđa se savijaju.',
    feel: 'Prednja strana butina i stražnjica.',
  },
  A2: {
    name: 'Veslanje jednom rukom', kind: 'single', reps: [8, 12], perSide: true, sideWord: 'ruci', start: 14,
    video: 'Pw3glZCQMGM',
    points: 'Druga ruka na stolici, leđa ravna, vuci lakat prema kuku.',
    errors: 'Trzanje, okretanje trupa, rame uz uho.',
    feel: 'Leđa sa strane, ispod pazuha.',
  },
  A3: {
    name: 'Potisak s poda', kind: 'double', reps: [8, 12], perSide: false, start: 10,
    video: 'maCG2yJl34o',
    points: 'Lezi na leđa, savij koljena, guraj iznad grudi, spusti dok nadlaktice ne dotaknu pod.',
    errors: 'Laktovi pod 90 stepeni od tijela, odbijanje od poda.',
    feel: 'Grudi i triceps.',
  },
  A4: {
    name: 'Rumunsko mrtvo dizanje', kind: 'double', reps: [10, 12], perSide: false, start: 10,
    video: 'wqMYwk_-P14',
    points: 'Koljena malo savijena, guraj kukove nazad, leđa ravna, bučice idu uz noge do ispod koljena.',
    errors: 'Savijena leđa, previše savijena koljena, bučice daleko od nogu.',
    feel: 'Zadnja loža, ne donja leđa.',
  },
  A5: {
    name: 'Biceps', kind: 'single', reps: [10, 15], perSide: true, sideWord: 'ruci', start: 8,
    video: 'MKWBV29S6c0',
    points: 'Lakat miruje uz tijelo.',
    errors: 'Njihanje trupa, lakat ide naprijed.',
    feel: 'Prednja strana nadlaktice.',
  },
  B1: {
    name: 'Bugarski čučanj', kind: 'single', reps: [8, 10], perSide: true, sideWord: 'nozi', start: 0,
    video: 'bsAEibPzKuo',
    points: 'Stolica uza zid, zadnje stopalo na sjedalu, spuštaj se pravo dolje.',
    errors: 'Prednja noga preblizu stolici, odgurivanje zadnjom nogom.',
    feel: 'Butina i stražnjica prednje noge.',
  },
  B2: {
    name: 'Sklekovi', kind: 'body', reps: [8, 15], perSide: false,
    variants: ['Obični', 'Spuštanje od 3 sekunde', 'Noge na stolici'],
    video: 'ba8tr1NzwXU',
    points: 'Tijelo ravno, laktovi ukoso nazad.',
    errors: 'Kukovi propadaju, laktovi previše sa strane, pola pokreta.',
    feel: 'Grudi i triceps.',
  },
  B3: {
    name: 'Veslanje ispod stola', kind: 'body', reps: [6, 12], perSide: false,
    variants: ['Obično', 'Spuštanje od 3 sekunde'],
    video: 'jjSaYXeKiNk',
    points: 'Lezi ispod stola, uhvati ivicu, vuci grudi prema njoj.',
    warning: 'Provjeri da se sto ne prevrće.',
    swap: 'A2',
    errors: 'Kukovi propadaju, vučem bradu umjesto grudi.',
    feel: 'Sredina leđa.',
  },
  B4: {
    name: 'Potisak iznad glave', kind: 'single', reps: [8, 12], perSide: true, sideWord: 'ruci', start: 8,
    video: 'sMhkmr27L58',
    points: 'Od ramena do ispružene ruke, stomak čvrst.',
    errors: 'Savijanje u stranu, izvijena donja leđa.',
    feel: 'Ramena i čvrst stomak.',
  },
  B5: {
    name: 'Plank', kind: 'plank', reps: [30, 45], perSide: false,
    video: '9j8-dM55J0M',
    points: 'Podlaktice i prsti na podu, tijelo u ravnoj liniji.',
    errors: 'Kukovi previsoko ili prenisko, zadržavanje daha.',
    feel: 'Stomak, ne donja leđa.',
  },
};

export const WORKOUTS = {
  A: ['A1', 'A2', 'A3', 'A4', 'A5'],
  B: ['B1', 'B2', 'B3', 'B4', 'B5'],
};

// Hrvanje: nivoi (rad/pauza u sekundama)
export const WRESTLING = { rounds: 5, workSec: 60, restSec: 60, warnSec: 10 };
export const WRESTLING_LEVELS = [
  { level: 1, rounds: 5, workSec: 60, restSec: 60 },
  { level: 2, rounds: 6, workSec: 60, restSec: 60 },
  { level: 3, rounds: 5, workSec: 90, restSec: 60 },
  { level: 4, rounds: 6, workSec: 90, restSec: 60 },
  { level: 5, rounds: 5, workSec: 120, restSec: 60 },
];
export const WRESTLING_LEVEL_UP_AFTER = 4; // završena hrvanja na nivou prije ponude sljedećeg
export const WRESTLING_LIGHT_TEXT = 'Hrvanje se otključava kad isključiš lagani trening.';

// Šesta runda ponavlja "Sve zajedno".
export const WRESTLING_ROUNDS = [
  { name: 'Stav i kretanje', video: 'iMjA-f-mLGE',
    text: 'Jedna noga pola koraka naprijed, koljena savijena, ruke ispred, glava gore. Mali koraci na sve strane, ne ukrštaj noge.' },
  { name: 'Promjena nivoa', video: 'GdRnWpize4A',
    text: 'Spusti se savijanjem koljena, ne leđa, i vrati se.' },
  { name: 'Sprawl', video: 'cdpOFdi1IR4',
    text: 'Dlanovi na pod, zabaci obje noge nazad, kukovi prema podu, vrati se u stav.' },
  { name: 'Ulaz u noge', video: 'a427utf7x5I',
    text: 'Spusti nivo, duboko zakorači prednjom nogom, lagano spusti to koljeno, prebaci zadnju nogu naprijed i ustani.' },
  { name: 'Sve zajedno', video: 'zdfSMXZ1Uso',
    text: 'Kretanje, spuštanje, ulaz, stav, sprawl.' },
];

// Put do maja: 66 polja, etapa na svakih 11 polja
export const MAP = {
  start: [2026, 12, 29], // godina, mjesec, dan
  end: [2027, 5, 31],
  fields: 66,
  stageEvery: 11,
  stages: ['Start', 'Navika', 'Snaga', 'Izdržljivost', 'Forma', 'Maj'],
};

export const LIGHT_NOTE = 'Isključi kad s doktorom dogovoriš terapiju za dane treninga.';
