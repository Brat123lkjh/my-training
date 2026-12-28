// Verzija 1.2.0: tema, Shorts, Put do maja, Prošli ja, hrvački nivoi, ocjene forme, popravke slika.
// Slike za test su generisane (obojene površine), bez ljudi.
// Pokretanje: posluži roditeljski folder pa: node tests/browser-check-round2.cjs
// SHOTS=/putanja snima slike ekrana.
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8123/my-training/';
const SHOTS = process.env.SHOTS || '';
let failures = 0;
function check(cond, msg) { console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`); if (!cond) failures++; }
const DAY = 86400000;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); failures++; });
  // Ponedjeljak 11.1.2027. u 17:00
  await page.clock.install({ time: new Date(2027, 0, 11, 17, 0) });
  const seen = async (t, ms = 4000) => { try { await page.waitForSelector(`text=${t}`, { timeout: ms }); return true; } catch { return false; } };
  const click = (t) => page.getByRole('button', { name: t, exact: true }).first().click();
  const modalClick = (t) => page.locator('.modal button', { hasText: t }).click();
  const nav = (t) => page.locator('#nav button', { hasText: t }).click();
  // Cijeli ekran: visina prozora se privremeno izjednači s visinom stranice, da meni ostane dolje.
  const shot = async (n, full = false) => {
    if (!SHOTS) return;
    await page.waitForTimeout(1300); // animacije do kraja
    if (full) {
      const hgt = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width: 360, height: hgt });
      await page.waitForTimeout(200);
    }
    await page.screenshot({ path: `${SHOTS}/${n}.png` });
    if (full) await page.setViewportSize({ width: 360, height: 780 });
  };
  const noOverflow = async (where) => {
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    check(w <= 360, `${where}: stane na 360 px (širina ${w})`);
  };
  const dbPut = (store, recs) => page.evaluate(async ({ store, recs }) => {
    const { db } = await import('./js/db.js');
    for (const r of recs) await db.put(store, r);
  }, { store, recs });
  const reload = async () => { await page.reload(); await page.clock.resume(); await page.waitForSelector('#main h1'); };

  await page.goto(BASE);
  await page.clock.resume();
  await page.waitForSelector('text=Danas');

  // ---------- Tema ----------
  const meta = await page.evaluate(async () => {
    const m = await (await fetch('manifest.webmanifest')).json();
    return [document.querySelector('meta[name=theme-color]').content, m.theme_color, m.background_color];
  });
  check(meta[0] === '#FF7A3D' && meta[1] === '#FF7A3D' && meta[2] === '#EEF6FF', `boje u manifestu i statusnoj traci (${meta})`);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check(bg === 'rgb(238, 246, 255)', `svijetloplava pozadina (${bg})`);
  check(await page.isVisible('.today-top .today-icon svg'), 'Danas: veseli vrh s ikonicom treninga');

  // ---------- Prošli ja prije prvog treninga ----------
  check(await seen('Prvi trening postavlja tvoj rezultat.'), 'prije prvog treninga: "Prvi trening postavlja tvoj rezultat."');
  check(await seen('Polje 0 od 66'), 'Put do maja: polje 0 od 66');
  check(await seen('Hrvanje se otključava kad isključiš lagani trening.'), 'lagani trening: hrvanje zaključano');
  const order = await page.evaluate(() => {
    const m = document.querySelector('#main');
    const i = (sel) => [...m.querySelectorAll('*')].indexOf(m.querySelector(sel));
    return [i('[data-a="start"]'), i('.map-card'), i('.past-card'), i('.wr-card')];
  });
  check(order.every((v, k) => v > -1 && (k === 0 || v > order[k - 1])), 'ispod dugmeta za trening: mapa, Prošli ja, hrvanje');

  // ---------- Prvi trening (lagani) ----------
  const doTraining = async (form = 'Čista', post = '6,5') => {
    await click(`Počni trening ${await page.evaluate(() => document.querySelector('[data-a="start"]').textContent.trim().slice(-1))}`);
    await page.fill('#sugar-pre', '7,5');
    await click('Sačuvaj');
    await click('Dalje na vježbe');
    for (let i = 0; i < 30; i++) {
      await page.waitForSelector('text=Serija gotova, text=Kakva je bila forma?, text=Šećer prije hrvanja, text=Šećer poslije treninga', { timeout: 5000 }).catch(() => {});
      if (await page.isVisible('text=Šećer prije hrvanja') || await page.isVisible('text=Šećer poslije treninga')) break;
      if (await page.isVisible('#rest-banner')) await page.locator('[data-a="rest-skip"]').click();
      if (await page.isVisible('text=Kakva je bila forma?')) { await click(form); continue; }
      await page.locator('[data-a="set-done"]').click();
      await page.waitForTimeout(150);
    }
  };
  await doTraining();
  await page.waitForSelector('text=Šećer poslije treninga');
  await page.fill('#sugar-post', '6,5');
  await click('Sačuvaj');
  await click('Dalje na sažetak');
  await page.waitForSelector('text=Trening A završen');
  check(await seen('Polje 1 od 66 popunjeno'), 'sažetak: polje 1 popunjeno');
  const anim = await page.evaluate(() => getComputedStyle(document.querySelector('.fw-dot')).animationName);
  check(anim === 'fill-in', 'sažetak: animacija popunjenog polja');
  check(await seen('Pobijeđeni ciljevi: 5 od 5'), 'sažetak: pobijeđeni ciljevi (prvi put cilj je donja granica)');
  await click('Gotovo');
  await page.waitForSelector('.map-card');
  check(await seen('Polje 1 od 66'), 'Danas: polje 1 od 66');
  const popAnim = await page.evaluate(() => { const c = document.querySelector('.circle.pop'); return c ? getComputedStyle(c).animationName : ''; });
  check(popAnim === 'pop', 'sedmični krug: animacija popunjenog kruga');

  // Prošli ja za sljedeći trening (B prvi put) i A (zadnji rezultat)
  check(await page.isVisible('.past-card table.goals'), 'Prošli ja: tabela zadnje / cilj');
  check(await seen('prvi put'), 'Prošli ja: vježba bez zapisa piše "prvi put"');

  // ---------- Ciljevi: lagani i loša forma bez većeg cilja ----------
  const goalsFor = (type) => page.evaluate(async (type) => {
    const rows = [...document.querySelectorAll('.past-card tbody tr')];
    return rows.map((r) => [r.querySelector('th').textContent, r.children[1].textContent, r.children[2].textContent]);
  }, type);
  // Drugi trening (B) s lošom formom pa A: cilj isti kao prošli put
  await page.clock.fastForward(2 * DAY);
  await reload();
  await doTraining('Loša');
  await page.fill('#sugar-post', '6,5');
  await click('Sačuvaj');
  await click('Dalje na sažetak');
  await page.waitForSelector('text=Trening B završen');
  await click('Gotovo');
  await page.waitForSelector('.map-card');
  // Isključi lagani: A sa čistom formom ranije -> cilj +1
  await nav('Podešavanja');
  await page.locator('[data-a="toggle-light"]').click();
  await nav('Danas');
  let g = await goalsFor('A');
  check(g[0][1] === '14 kg × 8' && g[0][2] === '14 kg × 9', `Prošli ja: zadnje 14 kg × 8, cilj 14 kg × 9 (${g[0].slice(1)})`);
  await nav('Podešavanja');
  await page.locator('[data-a="toggle-light"]').click();
  await nav('Danas');
  g = await goalsFor('A');
  check(g[0][2] === '14 kg × 8', `lagani trening: bez većeg cilja (${g[0][2]})`);
  // B poslije loše forme
  const bTargets = await page.evaluate(async () => {
    const L = await import('./js/logic.js');
    const C = await import('./js/config.js');
    const { db } = await import('./js/db.js');
    const s = (await db.all('sessions')).find((x) => x.type === 'B');
    const e = s.entries.find((x) => x.key === 'B2');
    return [e.sets[0].reps, L.targetFor({ ex: C.EXERCISES.B2, setIndex: 0, prevEntry: e, weight: 0, variant: 0, plankUpper: 15, light: false })];
  });
  check(bTargets[0] === bTargets[1], `poslije loše forme: cilj isti kao prošli put (${bTargets})`);

  // ---------- Put do maja: 10 završenih + ovaj = etapa ----------
  const t0 = new Date(2026, 11, 29, 17).getTime();
  const fake = [];
  for (let i = 0; i < 8; i++) {
    fake.push({ id: `fk${i}`, type: i % 2 ? 'B' : 'A', light: true, startedAt: t0 - 5 * DAY + i, endedAt: t0 - 5 * DAY + i, status: 'completed', closed: true, entries: [] });
  }
  fake[0].startedAt = new Date(2026, 11, 20).getTime(); // prije starta staze: ne računa se
  for (let i = 1; i < 8; i++) fake[i].startedAt = t0 + i * 3600000;
  await dbPut('sessions', fake);
  await reload();
  check(await seen('Polje 9 od 66'), 'mapa: završeni treninzi od 29.12.2026. (raniji se ne računa)');
  await page.locator('.map-card [data-r="map"]').click();
  await page.waitForSelector('.map-svg');
  const mapInfo = await page.evaluate(() => [document.querySelectorAll('.map-f').length, document.querySelectorAll('.map-f.on').length,
    [...document.querySelectorAll('.map-stage text')].map((t) => t.textContent), document.querySelectorAll('.map-f.cur').length]);
  check(mapInfo[0] === 66 && mapInfo[1] === 9 && mapInfo[3] === 1, `cijela mapa: 66 polja, 9 popunjenih, trenutno označeno (${mapInfo[0]}/${mapInfo[1]})`);
  check(mapInfo[2].join(',') === 'Start,Navika,Snaga,Izdržljivost,Forma,Maj', `etape: ${mapInfo[2].join(', ')}`);
  check(await seen('29.12.2026. – 31.5.2027.'), 'mapa: od 29.12.2026. do 31.5.2027.');
  await noOverflow('Cijela mapa');
  await shot('r2-mapa', true);
  // Pauza
  await page.locator('[data-a="toggle-pause"]').click();
  check(await seen('UKLJUČENO'), 'Pauza ili lakši period: uključeno');
  await page.goBack();
  check(await page.isVisible('.map-card .pill.pause'), 'kartica pokazuje "Pauza"');
  check(await seen('Polje 9 od 66'), 'pauza ništa ne briše');
  check(!(await page.isVisible('text=Propustio')) && !(await page.isVisible('text=zaostaješ')), 'nema poruka krivice');
  await page.locator('.map-card [data-r="map"]').click();
  await page.locator('[data-a="toggle-pause"]').click();
  await nav('Danas');
  // 10. trening, pa 11. = etapa Start
  await dbPut('sessions', [{ id: 'fk10', type: 'A', light: true, startedAt: t0 + 10 * 3600000, endedAt: t0 + 10 * 3600000, status: 'completed', closed: true, entries: [] }]);
  await page.clock.fastForward(2 * DAY);
  await reload();
  check(await seen('Polje 10 od 66'), 'mapa: polje 10');
  const next = await page.evaluate(() => document.querySelector('[data-a="start"]').textContent.trim());
  await doTraining();
  await page.fill('#sugar-post', '6,5');
  await click('Sačuvaj');
  await click('Dalje na sažetak');
  check(await seen('Polje 11 od 66 popunjeno'), `sažetak (${next}): polje 11 popunjeno`);
  check(await seen('Etapa Start završena'), 'sažetak: etapa Start završena');
  await shot('r2-sazetak', true);
  await noOverflow('Sažetak');
  await click('Gotovo');
  await page.waitForSelector('.map-card');
  check(await seen('Etapa: Navika'), 'Danas: sljedeća etapa Navika');
  await shot('r2-danas', true);
  await noOverflow('Danas');

  // ---------- Hrvački nivoi ----------
  await nav('Podešavanja');
  await page.locator('[data-a="toggle-light"]').click();
  await nav('Danas');
  check(await seen('0 od 4 do sljedećeg'), 'nivo N1: 0 od 4 do sljedećeg');
  const wr = (i, level, rounds) => ({ id: `wr${i}`, type: 'A', light: false, startedAt: t0 + (20 + i) * 3600000, endedAt: t0 + (20 + i) * 3600000,
    status: 'completed', closed: true, entries: [], wrestling: { startedAt: 1, level, roundsDone: rounds, endedAt: t0 + (20 + i) * 3600000 } });
  await dbPut('sessions', [wr(1, undefined, 5), wr(2, 1, 5), wr(3, 1, 3)]);
  await reload();
  check(await seen('2 od 4 do sljedećeg'), 'nivo: 2 od 4 (stari zapis bez nivoa = N1, nedovršeno se ne računa)');
  check(!(await page.isVisible('[data-a="level-up"]')), 'prije 4 hrvanja nema ponude');
  await dbPut('sessions', [wr(4, 1, 5), wr(5, 1, 5)]);
  await reload();
  check(await seen('4 od 4 do sljedećeg'), 'nivo: 4 od 4');
  await page.locator('[data-a="level-up"]').first().click();
  check(await seen('pređi na nivo N2? N2: 6 × 1:00 rad / 1:00 pauza.'), 'ponuda sljedećeg nivoa traži potvrdu');
  await modalClick('Ne');
  check(await page.isVisible('.wr-card .lvl-badge:has-text("N1")'), '"Ne": ostaje N1');
  await page.locator('[data-a="level-up"]').first().click();
  await modalClick('Da, N2');
  await page.waitForSelector('.wr-card .lvl-badge:has-text("N2")');
  check(await seen('0 od 4 do sljedećeg'), 'potvrđeno: N2, brojanje ispočetka');
  check(await page.isVisible('[data-a="level-down"]'), 'može se vratiti na niži nivo');
  await page.locator('[data-a="level-down"]').click();
  await modalClick('Da, N1');
  try { await page.waitForSelector('.wr-card .lvl-badge:has-text("N1")', { timeout: 3000 }); check(true, 'vraćen na N1'); } catch { check(false, 'vraćen na N1'); }
  await page.locator('[data-a="level-up"]').click().catch(() => {});
  if (await page.isVisible('.modal')) await modalClick('Ne');
  // postavi N2 direktno i provjeri 6. rundu
  await page.evaluate(async () => { const { db } = await import('./js/db.js'); await db.setSetting('wrestlingLevel', 2); await db.setSetting('wrestlingLevelSince', Date.now()); });
  await page.clock.fastForward(2 * DAY);
  await reload();
  await doTraining();
  await page.waitForSelector('text=Šećer prije hrvanja');
  await page.locator('[data-a="skip-pw"]').click();
  check(await seen('N2: 6 × 1:00 rad / 1:00 pauza'), 'hrvanje: nivo N2, 6 rundi');
  await click('Počni hrvanje');
  await page.waitForSelector('text=RUNDA 1/6 · RAD');
  check(true, 'runda 1/6');
  const wrC = await page.evaluate(() => {
    const parse = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
    const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const bgc = getComputedStyle(document.querySelector('.wr-box.work')).backgroundImage.match(/rgb\([^)]+\)/g).map(parse);
    const fg = lum(parse(getComputedStyle(document.querySelector('.wr-label')).color));
    return Math.min(...bgc.map((b) => (Math.max(fg, lum(b)) + 0.05) / (Math.min(fg, lum(b)) + 0.05)));
  });
  check(wrC >= 4.5, `hrvanje: kontrast teksta na ljubičastoj ${wrC.toFixed(2)}`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('r2-hrvanje');
  await noOverflow('Hrvanje');
  await page.clock.fastForward(10 * 60 * 1000 + 2000);
  check(await seen('RUNDA 6/6 · RAD'), 'runda 6/6');
  check(await page.isVisible('.card h3:has-text("Sve zajedno")'), '6. runda ponavlja "Sve zajedno"');
  await page.clock.fastForward(61 * 1000);
  await page.waitForSelector('text=Šećer poslije treninga', { timeout: 8000 });
  await page.fill('#sugar-post', '6,5');
  await click('Sačuvaj');
  await click('Dalje na sažetak');
  check(await seen('Hrvanje N2: 6 od 6 rundi'), 'sažetak: N2, 6 od 6');
  check(await seen('Hrvački nivo N2: 1 od 4 do sljedećeg'), 'sažetak: napredak nivoa');
  check(await page.isVisible('.rec-line') || await seen('Novih rekorda danas nema.'), 'sažetak: novi rekordi');
  await click('Gotovo');
  await page.waitForSelector('.map-card');

  // ---------- Ocjena forme u Napretku ----------
  await nav('Napredak');
  await page.waitForSelector('#form-card');
  const chips = await page.evaluate(() => [...document.querySelectorAll('#form-card .flist li')].map((li) => li.querySelectorAll('.fchip').length));
  check(chips.length === 10 && chips[0] >= 2 && chips.every((n) => n <= 10), `ocjena forme po vježbi, najviše 10 (${chips})`);
  check(await page.isVisible('#form-card .fchip.bad'), 'loša forma se vidi u Napretku');
  await noOverflow('Napredak');

  // ---------- Video: Shorts ----------
  await nav('Vježbe');
  await page.getByRole('button', { name: 'Čučanj s bučicom' }).click();
  const vbox = await page.evaluate(() => {
    const v = document.querySelector('.video'); const r = v.getBoundingClientRect();
    return [v.classList.contains('short'), Math.round(r.width), Math.round(r.height), window.innerHeight, Math.round(r.left + r.width / 2),
      document.querySelector('a.yt').href];
  });
  check(vbox[0] && Math.abs(vbox[1] / vbox[2] - 9 / 16) < 0.02, `uspravan okvir 9:16 (${vbox[1]}×${vbox[2]})`);
  check(vbox[2] <= vbox[3] * 0.56, `najviše ~55% visine ekrana (${vbox[2]} od ${vbox[3]})`);
  check(Math.abs(vbox[4] - 180) <= 2, 'okvir u sredini');
  check(vbox[5] === 'https://www.youtube.com/shorts/0OWbS1WiUGU', `Otvori na YouTube: shorts link (${vbox[5]})`);
  await shot('r2-vjezba-video');
  await page.locator('[data-a="video-load"]').click();
  const src = await page.getAttribute('.video iframe', 'src');
  check(/embed\/0OWbS1WiUGU\?/.test(src) && /autoplay=1/.test(src) && /mute=1/.test(src) && /loop=1/.test(src) && /playlist=0OWbS1WiUGU/.test(src) && !/start=/.test(src),
    'na dodir: bez zvuka, u krug, od početka');
  const ids = await page.evaluate(async () => {
    const C = await import('./js/config.js');
    return [...Object.values(C.EXERCISES).map((e) => e.video), ...C.WRESTLING_ROUNDS.map((r) => r.video), C.WRESTLING_ROUNDS.some((r) => r.start)];
  });
  check(ids.slice(0, 15).join(' ') === '0OWbS1WiUGU Pw3glZCQMGM maCG2yJl34o wqMYwk_-P14 MKWBV29S6c0 bsAEibPzKuo ba8tr1NzwXU jjSaYXeKiNk sMhkmr27L58 9j8-dM55J0M iMjA-f-mLGE GdRnWpize4A cdpOFdi1IR4 a427utf7x5I zdfSMXZ1Uso'
    && ids[15] === false, 'svih 15 Shorts ID-eva, bez vremena početka');
  // Vlastiti link ostaje
  await nav('Podešavanja');
  await page.fill('#vid-A2', 'https://www.youtube.com/watch?v=abcdefghijk&t=30s');
  await page.locator('[data-a="vid-save"][data-slot="A2"]').click();
  await nav('Vježbe');
  await page.getByRole('button', { name: 'Veslanje jednom rukom' }).click();
  const own = await page.evaluate(() => [document.querySelector('a.yt').href, document.querySelector('.video').classList.contains('short')]);
  check(own[0] === 'https://www.youtube.com/watch?v=abcdefghijk&t=30s' && !own[1], 'vlastiti link iz Podešavanja ostaje');

  // ---------- Kontrast ----------
  await nav('Danas');
  const ratios = await page.evaluate(() => {
    const parse = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
    const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const bgOf = (el) => { while (el) { const b = getComputedStyle(el).backgroundColor; if (b && !b.startsWith('rgba(0, 0, 0, 0)') && b !== 'transparent') return b; el = el.parentElement; } return 'rgb(255,255,255)'; };
    const ratio = (el) => { const a = lum(parse(getComputedStyle(el).color)); const b = lum(parse(bgOf(el))); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
    const out = {};
    const add = (name, el) => { if (el) out[name] = Math.round(ratio(el) * 100) / 100; };
    add('tekst', document.querySelector('.card p'));
    add('sivi tekst', document.querySelector('.muted'));
    add('glavno dugme', document.querySelector('.btn.primary'));
    add('nivo', document.querySelector('.lvl-badge'));
    add('cilj', document.querySelector('.goals .goal'));
    add('meni', document.querySelector('#nav button'));
    add('meni aktivno', document.querySelector('#nav button.on'));
    add('loše mi je', document.querySelector('.btn.unwell'));
    add('datum gore', document.querySelector('.today-date'));
    return out;
  });
  const low = Object.entries(ratios).filter(([, r]) => r < 4.5);
  check(Object.keys(ratios).length >= 8 && !low.length, `kontrast najmanje 4,5:1 (${Object.entries(ratios).map(([k, v]) => `${k} ${v}`).join(', ')})`);

  // Smanjene animacije
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => { const d = document.createElement('div'); d.className = 'fw-dot'; d.id = 'rm'; document.body.appendChild(d); });
  const rm = await page.evaluate(() => getComputedStyle(document.getElementById('rm')).animationName);
  check(rm === 'none', 'poštuje "smanjene animacije" na telefonu');
  await page.evaluate(() => document.getElementById('rm').remove());
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // ---------- Slike ----------
  const makeJpeg = (w, h, color) => page.evaluate(async ({ w, h, color }) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, w, h);
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    return Array.from(new Uint8Array(await b.arrayBuffer()));
  }, { w, h, color });
  const jpgA = Buffer.from(await makeJpeg(300, 400, '#12B5A6'));
  const jpgB = Buffer.from(await makeJpeg(300, 400, '#7C5CFC'));
  const PW = 'Proba-12345';
  const photoCount = () => page.evaluate(async () => (await (await import('./js/db.js')).db.all('photos')).length);
  const setHidden = (hidden) => page.evaluate((hidden) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await nav('Slike');
  await page.fill('#pw1', PW); await page.fill('#pw2', PW);
  await click('Postavi šifru');
  await seen('Šifra je postavljena.', 20000);

  // a) Kamera, 1 min u pozadini: ostaje otključano
  let [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('label.file-pick:has-text("Slikaj")').click()]);
  await setHidden(true);
  await page.clock.fastForward(60 * 1000);
  await setHidden(false);
  await chooser.setFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: jpgA });
  check(await seen('Slika je sačuvana.', 10000), 'kamera, 1 min u pozadini: otključano, slika sačuvana');
  check(await photoCount() === 1, '1 slika u bazi');

  // b) Kamera, više od 2 min u pozadini: traži šifru, slika čeka u memoriji
  [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('label.file-pick:has-text("Slikaj")').click()]);
  await setHidden(true);
  await page.clock.fastForward(2 * 60 * 1000 + 5000);
  await setHidden(false);
  check(await seen('Odjeljak je zaključan.'), 'poslije 2 min u pozadini (stvarno vrijeme): traži šifru');
  await chooser.setFiles({ name: 'b.jpg', mimeType: 'image/jpeg', buffer: jpgB });
  check(await seen('Slika čeka'), 'slika stigla poslije zaključavanja: čeka u memoriji');
  check(await photoCount() === 1, 'nije zapisana dok se ne upiše šifra');
  await page.fill('#pw-unlock', PW);
  await click('Otključaj');
  check(await seen('Slika je sačuvana.', 20000), 'poslije šifre: slika sačuvana');
  check(await photoCount() === 2, '2 slike u bazi');

  // c) Povratak bez slike: zaključaj
  [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('label.file-pick:has-text("Slikaj")').click()]);
  await setHidden(true);
  await page.clock.fastForward(10 * 1000);
  await setHidden(false);
  await page.clock.fastForward(5000);
  check(await seen('Odjeljak je zaključan.'), 'povratak bez slike: zaključano');
  await page.fill('#pw-unlock', PW);
  await click('Otključaj');
  await seen('Dodaj sliku', 20000);

  // d) Galerija: datum, ne u budućnosti
  await page.locator('[data-p="label"][data-l="side"]').click();
  await page.setInputFiles('input[data-photo-input="gallery"]', { name: 'g.jpg', mimeType: 'image/jpeg', buffer: jpgA });
  await page.waitForSelector('#photo-date');
  const maxD = await page.getAttribute('#photo-date', 'max');
  check(maxD === await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }), 'datum: najviše danas');
  await page.fill('#photo-date', '2030-01-01');
  await page.locator('[data-p="pending-save"]').click();
  check(await seen('Datum ne može biti u budućnosti.'), 'datum u budućnosti se odbija');
  await page.fill('#photo-date', '2026-12-30');
  await page.locator('[data-p="pending-save"]').click();
  check(await seen('Slika je sačuvana.', 10000), 'slika iz galerije sačuvana s izabranim datumom');
  check(await seen('30.12.2026.'), 'prikazan izabrani datum');
  await page.waitForTimeout(500);
  await shot('r2-slike', true);
  await noOverflow('Slike');

  // e) Obriši ovu sliku
  await page.locator('.thumb').first().click();
  await page.waitForSelector('[data-p="del-one"]');
  await page.locator('[data-p="del-one"]').click();
  await modalClick('Odustani');
  check(await photoCount() === 3, 'Odustani: slika ostaje');
  await page.locator('[data-p="del-one"]').click();
  await modalClick('Da, obriši');
  check(await seen('Slika je obrisana.') && await photoCount() === 2, 'Obriši ovu sliku: uz potvrdu');

  // f) Backup slika, uvoz sa šifrom fajla
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Izvezi slike (šifrovano)')]);
  const file = await dl.path();
  await page.locator('[data-p="label"][data-l="back"]').click();
  await page.setInputFiles('input[data-photo-input="gallery"]', { name: 'h.jpg', mimeType: 'image/jpeg', buffer: jpgB });
  await page.locator('[data-p="pending-save"]').click();
  await seen('Slika je sačuvana.', 10000);
  check(await photoCount() === 3, 'treća slika (nije u backupu)');
  await page.setInputFiles('#photo-import', file);
  await page.waitForSelector('#pw-import');
  await page.fill('#pw-import', 'pogresna-sifra');
  await click('Provjeri i uvezi');
  check(await seen('Pogrešna šifra za ovaj fajl. Postojeće slike nisu dirane.', 20000), 'uvoz: pogrešna šifra fajla se odbija');
  check(await photoCount() === 3, 'postojeće slike nisu dirane');
  await page.fill('#pw-import', PW);
  await click('Provjeri i uvezi');
  check(await seen('Šifra je tačna. Uvoz ZAMJENJUJE', 20000), 'uvoz: tačna šifra, pa pitanje za zamjenu');
  await modalClick('Da, zamijeni');
  check(await seen('Uvezeno slika: 2.', 20000), 'uvoz: zamjena poslije potvrde');
  check(false === (await page.isVisible('.modal')), 'nema otvorenog prozora');
  check(await photoCount() === 2, 'poslije uvoza: slike iz fajla');

  // g) Podsjetnik na backup za nove slike
  await page.setInputFiles('input[data-photo-input="gallery"]', { name: 'i.jpg', mimeType: 'image/jpeg', buffer: jpgA });
  await page.locator('[data-p="pending-save"]').click();
  await seen('Slika je sačuvana.', 10000);
  await nav('Danas');
  check(!(await page.isVisible('#photo-backup-card')), 'odmah poslije slike: bez podsjetnika');
  const tNow = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(tNow + 15 * DAY);
  await reload();
  check(await page.isVisible('#photo-backup-card'), 'poslije 14 dana: podsjetnik i za nove slike');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.locator('[data-a="photo-backup"]').click()]);
  check(!!(await dl2.path()), 'backup slika direktno s ekrana Danas');
  await page.waitForTimeout(300);
  check(!(await page.isVisible('#photo-backup-card')), 'poslije backupa podsjetnik nestaje');

  await browser.close();
  console.log(failures ? `\n${failures} PROVJERA NIJE PROŠLO` : '\nSVE PROVJERE PROŠLE');
  process.exit(failures ? 1 : 0);
})();
