// Prelaz sa stare verzije (1.0.1) na trenutnu: ništa se ne smije izgubiti.
// Stara verzija se uzima iz git istorije (OLD_REF, zadano: zadnji commit verzije 1.0.1).
// Pokretanje iz foldera repozitorija: node tests/migration-check.cjs
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const OLD_REF = process.env.OLD_REF || '682e8c2';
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
  await page.fill('#vid-A1', 'https://www.youtube.com/watch?v=abcdefghijk');
  await page.locator('[data-a="vid-save"][data-slot="A1"]').click();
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
  const before = await page.evaluate(async () => (await import('./js/db.js')).db.exportAll());
  check(before.sessions.length === 1 && before.measurements.length === 3 && before.body.length === 1 && before.settings.length >= 2,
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
  check(stores[0] === 2 && stores[1].includes('photos') && stores[1].includes('vault'), `baza nadograđena (verzija ${stores[0]}: ${stores[1].join(', ')})`);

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
  await page.locator('#nav button', { hasText: 'Slike' }).click();
  check(await page.isVisible('text=Ako zaboraviš šifru, slike se ne mogu vratiti.'), 'novi odjeljak Slike radi');

  await browser.close();
  server.close();
  fs.rmSync(ROOT, { recursive: true, force: true });
  console.log(failures ? `\n${failures} PROVJERA NIJE PROŠLO` : '\nSVE PROVJERE PROŠLE');
  process.exit(failures ? 1 : 0);
})();
