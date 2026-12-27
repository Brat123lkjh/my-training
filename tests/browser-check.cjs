// Provjera u pravom browseru (Chromium preko Playwrighta).
// Pokretanje: posluži roditeljski folder (npr. python3 -m http.server 8123) pa: node tests/browser-check.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:8123/my-training/';
const SHOTS = process.env.SHOTS || '';
let failures = 0;
function check(cond, msg) {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) failures++;
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); failures++; });
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: !process.env.VIEWPORT }); };
  const noOverflow = async (where) => {
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    check(w <= 360, `${where}: nema horizontalnog skrolanja na 360 px (širina ${w})`);
  };
  const seen = async (text) => { try { await page.waitForSelector(`text=${text}`, { timeout: 4000 }); return true; } catch { return false; } };
  const click = (text) => page.getByRole('button', { name: text, exact: true }).first().click();

  await page.clock.install({ time: new Date(2027, 0, 5, 10, 0) });
  await page.goto(BASE);
  await page.clock.resume();
  await page.waitForSelector('text=Počni trening A');
  check(true, 'prvo otvaranje: nudi Trening A');
  check(await page.isVisible('text=1 serija po vježbi'), 'lagani trening uključen na početku (1 serija)');
  await noOverflow('Danas');
  await shot('01-danas');

  // Početak treninga
  await click('Počni trening A');
  await page.waitForSelector('text=Šećer prije treninga');
  check(!(await page.isVisible('button:has-text("Dalje")')), 'mjerenje prije treninga je obavezno (nema Dalje bez unosa)');
  await page.fill('#sugar-pre', '40');
  await click('Sačuvaj');
  check(await seen('Upiši broj od 1 do 35'), 'vrijednost 40 traži provjeru unosa');
  await page.fill('#sugar-pre', '6,5');
  await click('Sačuvaj');
  check(await seen('Drži sok pri ruci, prije hrvanja uzmi 10 g glukoze.'), '6,5 pokazuje red o soku');
  await shot('02-secer');
  await click('Dalje');
  await page.waitForSelector('text=Zagrijavanje');
  await page.locator('.check').first().click();
  await noOverflow('Zagrijavanje');
  await click('Dalje na vježbe');

  // Vježba 1
  await page.waitForSelector('h1:has-text("Čučanj s bučicom")');
  check(await page.isVisible('text=Otvori na YouTube'), 'dugme Otvori na YouTube');
  check(await page.isVisible('text=Pusti video'), 'video se učitava tek na dodir');
  check((await page.locator('iframe').count()) === 0, 'nema iframea prije dodira');
  check(await page.isVisible('text=Na svaku stranu: 5 + 2 kg'), '14 kg: ploče 5 + 2 po strani');
  check(await page.isVisible('text=Stani kad bi mogao još samo 2-3 čista ponavljanja.'), 'podsjetnik 2-3 ponavljanja');
  const order = await page.evaluate(() => {
    const m = document.querySelector('#main');
    const pos = (el) => (el ? [...m.querySelectorAll('*')].indexOf(el) : -1);
    return [pos(m.querySelector('.video')), pos([...m.querySelectorAll('h3')].find((x) => x.textContent === 'Ključne tačke')),
      pos([...m.querySelectorAll('h3')].find((x) => x.textContent === 'Greške')), pos(m.querySelector('.set-card'))];
  });
  check(order.every((v, i) => v > -1 && (i === 0 || v > order[i - 1])), 'redoslijed: video, ključne tačke, greške, unos serije');
  await noOverflow('Ekran vježbe');
  await shot('03-vjezba');
  await page.locator('[data-a="step"][data-f="reps"][data-d="1"]').click();
  check((await page.textContent('#val-reps')) === '9', '+ povećava ponavljanja (8 → 9)');
  await click('Serija gotova');
  await page.waitForSelector('text=Kakva je bila forma?');
  check(await page.isVisible('#rest-banner'), 'odmor 90 s počinje poslije serije');
  await click('Čista');
  await page.waitForSelector('h1:has-text("Veslanje jednom rukom")');
  check(await page.isVisible('#rest-banner'), 'odmor teče i na sljedećoj vježbi');
  check(await page.isVisible('text=Lijeva') && await page.isVisible('text=Desna'), 'po ruci: lijeva i desna posebno');
  await shot('04-odmor');

  // Zatvaranje usred treninga
  await page.reload();
  await page.waitForSelector('text=Nastavi trening');
  check(true, 'poslije zatvaranja nudi "Nastavi trening"');
  await click('Nastavi trening');
  await page.waitForSelector('h1:has-text("Veslanje jednom rukom")');
  check(await page.isVisible('#rest-banner'), 'nastavak: odmor i dalje teče (iz stvarnog vremena)');
  check(await page.isVisible('text=Čučanj s bučicom') === false, 'nastavak na istoj vježbi');

  // "Loše mi je" tokom treninga
  await page.locator('[data-a="unwell-open"]').click();
  await page.waitForSelector('text=PAUZIRAN');
  await page.fill('#sugar-unwell', '6');
  await click('Sačuvaj');
  check(await seen('Odmori. Ako ti je i dalje loše, prekini.'), 'Loše mi je + 6: "Odmori..."');
  await click('Nastavi trening');

  // Ostale vježbe (lagani: 1 serija)
  for (let i = 0; i < 4; i++) {
    await page.waitForSelector('text=Serija gotova');
    if (await page.isVisible('#rest-banner')) await click('Preskoči');
    await click('Serija gotova');
    await page.waitForSelector('text=Kakva je bila forma?');
    if (i === 3) check(!(await page.isVisible('#rest-banner')), 'nema odmora poslije zadnje vježbe');
    await click('Čista');
  }
  await page.waitForSelector('text=Šećer poslije treninga');
  check(true, 'lagani trening: bez hrvanja, ide na šećer poslije treninga');
  await page.fill('#sugar-post', '4.5');
  await click('Sačuvaj');
  check(await seen('Uzmi 10-20 g glukoze i izmjeri za 15 min.'), 'poslije treninga 4,5: glukoza i 15 min');
  check(await page.isVisible('text=Ako osoba ne može gutati: ništa u usta, 194.'), 'tekst o gutanju i 194');
  check(await page.isVisible('text=Novo mjerenje za'), 'tajmer 15 min');
  await shot('05-nizak');
  await click('Dalje na sažetak');
  await page.waitForSelector('text=Trening A završen');
  check(await page.isVisible('text=Izmjeri šećer prije spavanja. Ispod 3,9'), 'podsjetnik prije spavanja s uputstvom');
  check(await page.isVisible('text=Izmjeri i u 02:00.'), 'prvi trening: "Izmjeri i u 02:00."');
  await noOverflow('Sažetak');
  await shot('06-sazetak');
  await click('Gotovo');
  check(await seen('Zadnji šećer je bio ispod 5.'), 'poslije 4,5: novi trening tek poslije 15 min i mjerenja 5-13,9');
  await page.fill('#sugar-recheck', '6');
  await click('Sačuvaj');
  await page.clock.fastForward(15 * 60000);
  await page.waitForSelector('text=Počni trening B');
  check(true, 'poslije završenog A slijedi B');
  check(await page.isVisible('text=Nisi imao dan odmora'), 'upozorenje: nema dana odmora (ne blokira)');

  // Prekid zbog niskog šećera prije treninga
  await click('Počni trening B');
  await page.fill('#sugar-pre', '3,8');
  await click('Sačuvaj');
  await page.waitForSelector('h1:has-text("Trening prekinut")');
  check(await page.isVisible('text=Danas bez treninga. Uzmi 15-20 g glukoze, izmjeri ponovo za 15 min.'), '3,8: Danas bez treninga');
  await page.fill('#sugar-followup', '3,5');
  await click('Sačuvaj');
  check(await seen('Reci ukućanima, uzmi još glukoze i zovi doktora ili 194.'), 'drugo nisko zaredom: ukućani i 194');
  await shot('07-prekid');
  await click('Završi');
  await page.waitForSelector('text=Trening prekinut');
  await click('Gotovo');
  check(await seen('Danas bez treninga zbog niskog šećera. Vidimo se sljedeći put.'), 'poslije 3,8: danas bez treninga');
  await page.clock.fastForward(24 * 3600000);
  await page.reload();
  await page.fill('#sugar-recheck', '7');
  await click('Sačuvaj');
  await page.waitForSelector('text=Počni trening B');
  check(true, 'prekinut trening: sutradan opet B');

  // Visok šećer
  await click('Počni trening B');
  await page.fill('#sugar-pre', '14');
  await click('Sačuvaj');
  check(await seen('Ne počinji. Provjeri ketone i izmjeri ponovo kasnije. Ako ih ima, zovi doktora.'), '14,0: Ne počinji');
  check(await page.isVisible('text=Izmjeri ponovo') && await page.isVisible('text=Završi za danas'), 'dugmad Izmjeri ponovo / Završi za danas');
  await click('Završi za danas');
  await page.waitForSelector('text=Trening prekinut');
  await click('Gotovo');

  // Podešavanja
  await page.getByRole('button', { name: 'Podešavanja' }).click();
  check(await page.isVisible('text=Opšta pravila. Granice potvrdi s doktorom.'), 'tekst o granicama u podešavanjima');
  check(await page.isVisible('text=UKLJUČEN'), 'Lagani trening: UKLJUČEN');
  await noOverflow('Podešavanja');
  await shot('08-podesavanja');

  // Backup: izvoz pa uvoz
  const before = await page.evaluate(async () => (await import('./js/db.js')).db.exportAll());
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Izvezi sve (JSON)')]);
  const file = await dl.path();
  const fileData = JSON.parse(fs.readFileSync(file, 'utf8')).data;
  const norm = (d) => JSON.stringify(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, [...v].sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)])));
  check(norm(fileData) === norm(before), 'izvezeni fajl sadrži sve podatke');
  await page.evaluate(async () => { const { db } = await import('./js/db.js'); for (const s of await db.all('sessions')) await db.del('sessions', s.id); });
  await page.setInputFiles('#import-file', file);
  await page.waitForSelector('text=ZAMJENJUJE');
  check(true, 'upozorenje prije uvoza');
  await click('Da, zamijeni');
  await page.waitForSelector('text=Podaci su uvezeni.');
  await click('U redu');
  const after = await page.evaluate(async () => (await import('./js/db.js')).db.exportAll());
  check(norm(after) === norm(fileData), 'uvoz vraća iste podatke');

  // Napredak
  await page.getByRole('button', { name: 'Napredak' }).click();
  await click('Istorija');
  check(await page.isVisible('text=Trening A'), 'istorija prikazuje trening');
  await noOverflow('Napredak');
  await shot('09-istorija');

  // Offline
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.clock.resume();
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('text=Danas');
  check(await page.isVisible('text=Počni trening'), 'offline: aplikacija se otvara');
  await page.getByRole('button', { name: 'Vježbe' }).click();
  await page.getByRole('button', { name: 'Čučanj s bučicom' }).click();
  check(await page.isVisible('text=Video traži internet'), 'offline: "Video traži internet" i tekst uputstva');
  check(await page.isVisible('text=Pete se dižu'), 'offline: greške se vide');
  await shot('10-offline');
  await ctx.setOffline(false);

  await browser.close();
  console.log(failures ? `\n${failures} PROVJERA NIJE PROŠLO` : '\nSVE PROVJERE PROŠLE');
  process.exit(failures ? 1 : 0);
})();
