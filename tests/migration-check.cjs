// Prelaz sa stare verzije na trenutnu: ništa se ne smije izgubiti.
// Stara verzija se uzima iz git istorije (OLD_REF, zadano: verzija 1.1.0; 682e8c2 je 1.0.1).
// Ako stara verzija ima Slike, test postavi šifru i doda generisanu sliku.
// Pokretanje iz foldera repozitorija: node tests/migration-check.cjs
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const OLD_REF = process.env.OLD_REF || '975b16b';
const PORT = 8125;
const REPO = path.resolve(__dirname, '..');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-migr-'));
const APP = path.join(ROOT, 'my-training');
let failures = 0;
function check(cond, msg) { console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`); if (!cond) failures++; }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
function serve() {
  return http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(fs.readFileSync(f));
  }).listen(PORT);
}
function putVersion(ref) {
  fs.rmSync(APP, { recursive: true, force: true });
  fs.mkdirSync(APP, { recursive: true });
  if (ref) {
    execSync(`git archive ${ref} | tar -x -C "${APP}"`, { cwd: REPO });
  } else {
    for (const f of ['index.html', 'sw.js', 'manifest.webmanifest']) fs.copyFileSync(path.join(REPO, f), path.join(APP, f));
    for (const d of ['js', 'css', 'icons']) fs.cpSync(path.join(REPO, d), path.join(APP, d), { recursive: true });
  }
}

(async () => {
  putVersion(OLD_REF);
  const oldVersion = /VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(APP, 'sw.js'), 'utf8'))[1];
  const server = serve();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  page.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); failures++; });
  const click = (t) => page.getByRole('button', { name: t, exact: true }).first().click();
  const BASE = `http://localhost:${PORT}/my-training/`;

  await page.goto(BASE);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForSelector('text=Danas');
  console.log(`stara verzija: ${oldVersion}`);

  // Podaci napravljeni kroz ekrane stare verzije: trening, mjerenja, mjere, podešavanja.
  await page.locator('#nav button', { hasText: 'Podešavanja' }).click();
  await page.locator('[data-a="toggle-light"]').click();
  await page.waitForSelector('text=ISKLJUČEN');
  await page.fill('#vid-A1', 'https://www.youtube.com/watch?v=abcdefghijk');
  await page.locator('[data-a="vid-save"][data-slot="A1"]').click();
  await page.waitForSelector('#vid-msg .alert');
  await page.locator('#nav button', { hasText: 'Danas' }).click();
  await click('Počni trening A');
  await page.fill('#sugar-pre', '7,5');
  await click('Sačuvaj');
  await click('Dalje na vježbe');
  for (let i = 0; i < 10; i++) {
    await page.waitForSelector('text=Serija gotova');
    if (await page.isVisible('#rest-banner')) await click('Preskoči');
    await click('Serija gotova');
    await page.waitForTimeout(300);
    if (await page.isVisible('text=Kakva je bila forma?')) await click('Čista');
    if (await page.isVisible('text=Šećer prije hrvanja')) break;
  }
  await page.waitForSelector('text=Šećer prije hrvanja');
  await page.locator('[data-a="end-no-wrestling"]').click();
  if (await page.isVisible('.modal')) await page.locator('.modal button').first().click();
  await page.waitForSelector('text=Šećer poslije treninga');
  await page.fill('#sugar-post', '6,4');
  await click('Sačuvaj');
  await click('Dalje na sažetak');
  await click('Gotovo');
  await page.locator('[data-a="anytime"]').click();
  await page.fill('#sugar-anytime', '8,2');
  await click('Sačuvaj');
  await click('Zatvori');
  await page.locator('#nav button', { hasText: 'Napredak' }).click();
  await page.locator('[data-r="bodyForm"]').first().click();
  await page.fill('#bw', '90,5');
  await page.fill('#bwaist', '95');
  await page.locator('[data-a="body-save"]').click();
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForSelector('text=Danas');
  const PW = 'Migracija-123';
  const hasPhotos = await page.isVisible('#nav button:has-text("Slike")');
  const rawPhotos = () => page.evaluate(async () => {
    const req = indexedDB.open('my-training');
    const d = await new Promise((r) => { req.onsuccess = () => r(req.result); });
    if (![...d.objectStoreNames].includes('photos')) { d.close(); return null; }
    const get = (n) => new Promise((r) => { const q = d.transaction(n).objectStore(n).getAll(); q.onsuccess = () => r(q.result); });
    const ph = await get('photos'); const v = await get('vault');
    d.close();
    const hex = (u) => Array.from(u).map((b) => b.toString(16).padStart(2, '0')).join('');
    return JSON.stringify([ph.map((p) => [p.id, p.ts, p.label, hex(p.iv), hex(p.data), hex(p.thumb)]), v.map((x) => [hex(x.salt), hex(x.wrapped)])]);
  });
  if (hasPhotos) {
    await page.locator('#nav button', { hasText: 'Slike' }).click();
    await page.fill('#pw1', PW);
    await page.fill('#pw2', PW);
    await click('Postavi šifru');
    await page.waitForSelector('text=Šifra je postavljena.', { timeout: 20000 });
    const jpg = Buffer.from(await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 200; c.height = 300;
      const x = c.getContext('2d'); x.fillStyle = '#12B5A6'; x.fillRect(0, 0, 200, 300);
      const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      return Array.from(new Uint8Array(await b.arrayBuffer()));
    }));
    await page.setInputFiles('input[data-photo-input="gallery"]', { name: 'm.jpg', mimeType: 'image/jpeg', buffer: jpg });
    await page.waitForSelector('text=Slika je sačuvana.', { timeout: 10000 });
    await page.locator('#nav button', { hasText: 'Danas' }).click();
  }
  const photosBefore = await rawPhotos();
  const before = await page.evaluate(async () => (await import('./js/db.js')).db.exportAll());
  check(before.sessions.length === 1 && before.measurements.length === 3 && before.body.length === 1
    && before.settings.find((x) => x.key === 'videos').value.A1 && before.settings.find((x) => x.key === 'light').value === false,
    `stara verzija ima trening, mjerenja, mjere i podešavanja (${before.sessions.length}/${before.measurements.length}/${before.body.length}/${before.settings.length})`);

  // Objavi novu verziju na istom mjestu
  putVersion(null);
  const newVersion = /VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(APP, 'sw.js'), 'utf8'))[1];
  check(newVersion !== oldVersion, `nova verzija: ${newVersion}`);
  const waiting = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg.update();
    for (let i = 0; i < 100 && !reg.waiting; i++) await new Promise((r) => setTimeout(r, 100));
    return !!reg.waiting;
  });
  check(waiting, 'nova verzija preuzeta i čeka');
  await page.waitForSelector('text=Nova verzija, osvježi', { timeout: 10000 });
  await click('Nova verzija, osvježi');
  await page.waitForLoadState('load');
  await page.waitForSelector('text=Danas');
  await page.waitForTimeout(800);

  const keys = await page.evaluate(() => caches.keys());
  check(keys.includes(`my-training-${newVersion}`) && !keys.includes(`my-training-${oldVersion}`), `aktivna nova verzija (${keys})`);
  const after = await page.evaluate(async () => (await import('./js/db.js')).db.exportAll());
  check(JSON.stringify(after) === JSON.stringify(before), 'svi treninzi, mjerenja, mjere i podešavanja su ostali isti');
  const stores = await page.evaluate(async () => {
    const req = indexedDB.open('my-training');
    const d = await new Promise((r) => { req.onsuccess = () => r(req.result); });
    const out = [d.version, [...d.objectStoreNames]];
    d.close();
    return out;
  });
  check(stores[0] === 2 && stores[1].includes('photos') && stores[1].includes('vault'), `baza ima tabele za slike (verzija ${stores[0]}: ${stores[1].join(', ')})`);
  if (hasPhotos) {
    check(photosBefore === (await rawPhotos()) && JSON.parse(photosBefore)[0].length === 1, 'šifrovane slike i ključ su ostali isti');
  }

  // Stari zapisi rade u novoj verziji
  await page.locator('#nav button', { hasText: 'Napredak' }).click();
  await click('Istorija');
  await page.locator('li:has-text("Trening A") [data-r="editSession"]').first().click();
  await page.waitForSelector('select[data-edit-w]');
  const oldW = before.sessions[0].entries[0].weight;
  const shown = await page.$$eval('select[data-edit-w^="0:"]', (els) => els.map((e) => Number(e.value)));
  check(shown.length >= 1 && shown.every((w) => w === oldW), `stari trening: svaka serija pokazuje težinu vježbe (${oldW} kg: ${shown})`);
  await page.locator('#nav button', { hasText: 'Danas' }).click();
  check(await page.isVisible('text=Trening A') || await page.isVisible('text=Trening B'), 'Danas radi sa starim podacima');
  check(await page.isVisible('.map-card') && await page.isVisible('.past-card') && await page.isVisible('.wr-card'), 'Danas: nove kartice rade sa starim podacima');
  check(await page.isVisible('.past-card table.goals'), 'Prošli ja: tabela s ciljevima iz starih podataka');
  await page.locator('#nav button', { hasText: 'Vježbe' }).click();
  await page.getByRole('button', { name: 'Čučanj s bučicom' }).click();
  await page.waitForSelector('a.yt');
  const yt = await page.getAttribute('a.yt', 'href');
  check(yt === 'https://www.youtube.com/watch?v=abcdefghijk', `vlastiti video link iz stare verzije ostaje (${yt})`);
  await page.locator('#nav button', { hasText: 'Slike' }).click();
  if (hasPhotos) {
    await page.fill('#pw-unlock', PW);
    await click('Otključaj');
    await page.waitForSelector('text=Dodaj sliku', { timeout: 20000 });
    await page.waitForTimeout(500);
    check((await page.locator('img[data-thumb][src^="blob:"]').count()) === 1, 'stara šifra otvara staru sliku u novoj verziji');
  } else {
    check(await page.isVisible('text=Ako zaboraviš šifru, slike se ne mogu vratiti.'), 'novi odjeljak Slike radi');
  }

  await browser.close();
  server.close();
  fs.rmSync(ROOT, { recursive: true, force: true });
  console.log(failures ? `\n${failures} PROVJERA NIJE PROŠLO` : '\nSVE PROVJERE PROŠLE');
  process.exit(failures ? 1 : 0);
})();
