// Faza 2: ponoć, težina po seriji, dugme "Nazad", slike pod šifrom.
// Slike za test su generisane (obojeni pravougaonici), bez ljudi.
// Pokretanje: posluži roditeljski folder pa: node tests/browser-check-phase2.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:8123/my-training/';
const SHOTS = process.env.SHOTS || '';
let failures = 0;
function check(cond, msg) { console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`); if (!cond) failures++; }

// ---------- Generisana JPEG slika s EXIF orijentacijom 6 i GPS podacima ----------
function exifSegment() {
  const tiff = Buffer.alloc(92);
  tiff.write('II', 0, 'latin1'); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(8, 4);
  // IFD0: Orientation = 6, GPS pokazivač
  tiff.writeUInt16LE(2, 8);
  tiff.writeUInt16LE(0x0112, 10); tiff.writeUInt16LE(3, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt16LE(6, 18);
  tiff.writeUInt16LE(0x8825, 22); tiff.writeUInt16LE(4, 24); tiff.writeUInt32LE(1, 26); tiff.writeUInt32LE(38, 30);
  tiff.writeUInt32LE(0, 34);
  // GPS IFD: LatitudeRef = N, Latitude = 10/1 20/1 0/1 (izmišljene koordinate)
  tiff.writeUInt16LE(2, 38);
  tiff.writeUInt16LE(0x0001, 40); tiff.writeUInt16LE(2, 42); tiff.writeUInt32LE(2, 44); tiff.write('N\0', 48, 'latin1');
  tiff.writeUInt16LE(0x0002, 52); tiff.writeUInt16LE(5, 54); tiff.writeUInt32LE(3, 56); tiff.writeUInt32LE(68, 60);
  tiff.writeUInt32LE(0, 64);
  [[10, 1], [20, 1], [0, 1]].forEach(([n, d], i) => { tiff.writeUInt32LE(n, 68 + i * 8); tiff.writeUInt32LE(d, 72 + i * 8); });
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}
function withExif(jpeg) {
  // umetni APP1 poslije APP0 (JFIF) segmenta
  let pos = 2;
  if (jpeg[2] === 0xff && jpeg[3] === 0xe0) pos = 4 + jpeg.readUInt16BE(4);
  return Buffer.concat([jpeg.subarray(0, pos), exifSegment(), jpeg.subarray(pos)]);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); errors.push(e.message); failures++; });
  const consoleLines = [];
  page.on('console', (m) => consoleLines.push(m.text()));
  await page.clock.install({ time: new Date(2027, 0, 4, 23, 50) });
  const seen = async (t, ms = 4000) => { try { await page.waitForSelector(`text=${t}`, { timeout: ms }); return true; } catch { return false; } };
  const click = (t) => page.getByRole('button', { name: t, exact: true }).first().click();
  const modalClick = (t) => page.locator('.modal button', { hasText: t }).click();
  const startVisible = async () => { try { await page.waitForSelector('[data-a="start"]', { timeout: 3000 }); return true; } catch { return false; } };
  const nav = (t) => page.locator('#nav button', { hasText: t }).click();
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png` }); };
  const noOverflow = async (where) => {
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    check(w <= 360, `${where}: stane na 360 px (širina ${w})`);
  };

  // Generisane slike (u browseru, canvas)
  await page.goto(BASE);
  await page.clock.resume();
  await page.waitForSelector('text=Danas');
  const makeJpeg = (w, h) => page.evaluate(async ({ w, h }) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.fillStyle = '#ff0000'; x.fillRect(0, 0, w / 2, h);
    x.fillStyle = '#0000ff'; x.fillRect(w / 2, 0, w / 2, h);
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
    return Array.from(new Uint8Array(await b.arrayBuffer()));
  }, { w, h });
  const plainJpeg = Buffer.from(await makeJpeg(400, 200));
  const exifJpeg = withExif(plainJpeg);
  const bigJpeg = Buffer.from(await makeJpeg(2400, 1200));
  const sane = await page.evaluate(async (bytes) => {
    const bmp = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), { imageOrientation: 'from-image' });
    return [bmp.width, bmp.height];
  }, Array.from(exifJpeg));
  check(sane[0] === 200 && sane[1] === 400, `test slika ima EXIF orijentaciju 6 (Chrome je čita kao ${sane.join('x')})`);
  check(exifJpeg.includes(Buffer.from('Exif\0\0', 'latin1')), 'test slika ima EXIF i GPS podatke');

  // ---------- 1. Preko ponoći ----------
  await page.locator('[data-a="anytime"]').click();
  await page.fill('#sugar-anytime', '4,4');
  await click('Sačuvaj');
  await seen('4,4 mmol/L');
  await click('Zatvori');
  check(!(await startVisible()) && await seen('Zadnji šećer je bio ispod 5.'), '23:50, šećer 4,4: novi trening čeka');
  await page.clock.fastForward(12 * 60000); // 00:02 sljedećeg dana
  await page.reload(); await page.clock.resume();
  check(await seen('bio je prije današnjeg dana'), '00:02: prethodni dan, samo čekanje');
  check((await page.locator('#sugar-recheck').count()) === 0, '00:02: ne traži dodatno mjerenje na Danas');
  check(!(await startVisible()), '00:02: još nije prošlo 15 min (i preko ponoći)');
  await page.clock.fastForward(4 * 60000); // 00:06
  await page.waitForTimeout(500);
  check(await startVisible(), '00:06: prošlo 15 min, može početi (obavezno mjerenje je na početku)');

  // ---------- 2. Težina po seriji ----------
  await nav('Podešavanja');
  await page.locator('[data-a="toggle-light"]').click();
  await nav('Danas');
  await click('Počni trening A');
  await page.fill('#sugar-pre', '8');
  await click('Sačuvaj');
  await click('Dalje na vježbe');
  for (let i = 0; i < 4; i++) await page.locator('[data-a="step"][data-f="reps"][data-d="1"]').click();
  await click('Serija gotova');
  await page.locator('[data-a="change-weight"]').click();
  await modalClick('18 kg');
  check(await seen('14 kg × 12'), 'poslije promjene težine prva serija ostaje 14 kg × 12');
  check(await seen('18 kg'), 'nova težina 18 kg za sljedeću seriju');
  if (await page.isVisible('#rest-banner')) await click('Preskoči');
  for (let i = 0; i < 4; i++) await page.locator('[data-a="step"][data-f="reps"][data-d="1"]').click();
  await click('Serija gotova');
  check(await seen('18 kg × 12'), 'druga serija 18 kg × 12');
  const sets = await page.evaluate(async () => {
    const { db } = await import('./js/db.js');
    const s = (await db.all('sessions')).find((x) => !x.closed);
    return s.entries[0].sets.map((x) => x.weight);
  });
  check(JSON.stringify(sets) === '[14,18]', `težina sačuvana uz svaku seriju (${sets})`);

  // ---------- 3. Dugme "Nazad" usred treninga ----------
  await click('Čista');
  await page.waitForSelector('h1:has-text("Veslanje jednom rukom")');
  await click('Serija gotova');
  await page.locator('[data-a="skip-ex"]').click();
  await page.goBack();
  check((await page.locator('.modal').count()) === 0, 'Nazad zatvara otvoren prozor');
  check(await page.isVisible('h1:has-text("Veslanje jednom rukom")'), 'Nazad na prozoru: vježba nije preskočena');
  await page.goBack();
  check(await seen('Nastavi trening'), 'Nazad usred treninga: Danas s "Nastavi trening", aplikacija ostaje otvorena');
  await click('Nastavi trening');
  check(await seen('Serija 2 od 2'), 'nastavak: ista vježba, sačuvana serija');
  const kept = await page.evaluate(async () => {
    const { db } = await import('./js/db.js');
    const s = (await db.all('sessions')).find((x) => !x.closed);
    return [s.entries[0].sets.length, s.entries[1].sets.length, s.entries[1].skipped];
  });
  check(JSON.stringify(kept) === '[2,1,false]', `ništa nije izgubljeno (${kept})`);
  await page.locator('[data-a="end-workout"]').click();
  await modalClick('Završi');
  await click('Preskoči, na sažetak');
  check(!(await seen('Sljedeći put teže', 1500)), 'čučanj na 14 i 18 kg: nema prijedloga veće težine');
  await click('Gotovo');

  // Nazad kroz ekrane
  await nav('Vježbe');
  await page.getByRole('button', { name: 'Čučanj s bučicom' }).click();
  await page.waitForSelector('h1:has-text("Čučanj s bučicom")');
  await page.goBack();
  check(await seen('Trening A') && await page.isVisible('h1:has-text("Vježbe")'), 'Nazad: s vježbe na listu vježbi');
  await page.goBack();
  check(await page.isVisible('h1:has-text("Danas")'), 'Nazad: s liste na Danas');
  await page.waitForTimeout(200);
  const hl = await page.evaluate(() => history.state && history.state.base);
  check(hl === true, 'na početnom ekranu: sljedeće Nazad zatvara aplikaciju');
  await nav('Napredak');
  const guarded = await page.evaluate(() => !!(history.state && history.state.guard));
  check(guarded, 'poslije novog ekrana Nazad opet vraća unutar aplikacije');
  await page.goBack();
  check(await page.isVisible('h1:has-text("Danas")'), 'Nazad: s Napretka na Danas');

  // Istorija: ispravka težine po seriji
  await nav('Napredak');
  await click('Istorija');
  await page.locator('li:has-text("Trening A") [data-r="editSession"]').first().click();
  check((await page.locator('select[data-edit-w]').count()) >= 2, 'ispravka: težina za svaku seriju posebno');

  // ---------- 4. Slike: postavljanje šifre ----------
  await nav('Slike');
  await noOverflow('Slike');
  const navFits = await page.evaluate(() => [...document.querySelectorAll('#nav button')].every((b) => b.scrollWidth <= b.clientWidth + 1));
  check(navFits, 'donji meni: 5 dugmadi, nijedan natpis nije odsječen na 360 px');
  check(await seen('Ako zaboraviš šifru, slike se ne mogu vratiti.'), 'upozorenje prije postavljanja šifre');
  await shot('p2-setup');
  await page.fill('#pw1', 'kratka');
  await page.fill('#pw2', 'kratka');
  await click('Postavi šifru');
  check(await seen('najmanje 8 znakova'), 'šifra kraća od 8 znakova se odbija');
  await page.fill('#pw1', 'Trening-2027');
  await page.fill('#pw2', 'Trening-2028');
  await click('Postavi šifru');
  check(await seen('Šifre se ne poklapaju.'), 'šifra se mora upisati dva puta isto');
  await page.fill('#pw1', 'Trening-2027');
  await page.fill('#pw2', 'Trening-2027');
  await click('Postavi šifru');
  check(await seen('Šifra je postavljena.', 20000), 'šifra postavljena');
  const vault = await page.evaluate(async () => { const { db } = await import('./js/db.js'); const v = await db.get('vault', 'main'); return { it: v.iterations, salt: v.salt.length, iv: v.iv.length, keys: Object.keys(v) }; });
  check(vault.it === 600000 && vault.salt === 16 && vault.iv === 12, 'PBKDF2 600.000 iteracija, so i IV');
  check(!JSON.stringify(vault.keys).includes('password'), 'šifra se nigdje ne čuva');

  // Slikaj (s EXIF orijentacijom i GPS)
  await page.locator('[data-p="label"][data-l="front"]').click();
  // Kamera je otvorena: aplikacija ide u pozadinu, ali odjeljak ne smije izgubiti sliku
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('label.file-pick:has-text("Slikaj")').click()]);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await chooser.setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: exifJpeg });
  check(await seen('Slika je sačuvana.', 10000), 'povratak iz kamere: slika sačuvana, odjeljak nije zaključan');
  check(await seen('Provjeri je li slika ostala i u galeriji.'), 'poslije slikanja: podsjetnik za galeriju');
  await page.locator('[data-p="label"][data-l="front"]').click();
  await page.setInputFiles('input[data-photo-input="gallery"]', { name: 'velika.jpg', mimeType: 'image/jpeg', buffer: bigJpeg });
  await page.waitForSelector('#pending-card', { timeout: 10000 });
  await page.locator('[data-p="pending-save"]').click();
  check(await seen('Slika je sačuvana.', 10000), 'slika iz galerije sačuvana');
  check(!(await page.isVisible('text=Provjeri je li slika ostala i u galeriji.')), 'iz galerije: bez podsjetnika za galeriju');
  await page.waitForTimeout(500);
  check((await page.locator('img[data-thumb][src^="blob:"]').count()) === 2, 'umanjeni prikazi se vide');
  await shot('p2-galerija');

  // Ništa nešifrovano u IndexedDB
  const scan = await page.evaluate(async () => {
    const req = indexedDB.open('my-training');
    const d = await new Promise((r) => { req.onsuccess = () => r(req.result); });
    const found = [];
    let binaries = 0;
    const isImg = (u) => (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) || (u[0] === 0x89 && u[1] === 0x50);
    const hasText = (u, t) => { const s = new TextDecoder('latin1').decode(u); return s.includes(t); };
    const walk = (v, path) => {
      if (v instanceof Blob) { found.push(`${path}: Blob`); return; }
      if (v instanceof ArrayBuffer) v = new Uint8Array(v);
      if (ArrayBuffer.isView(v)) {
        binaries++;
        const u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
        if (isImg(u) || hasText(u, 'JFIF') || hasText(u, 'Exif')) found.push(path);
        return;
      }
      if (typeof v === 'string' && /^data:image|^blob:/.test(v)) { found.push(path); return; }
      if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    };
    for (const name of d.objectStoreNames) {
      const all = await new Promise((r) => { const q = d.transaction(name).objectStore(name).getAll(); q.onsuccess = () => r(q.result); });
      all.forEach((x, i) => walk(x, `${name}[${i}]`));
    }
    d.close();
    return { found, binaries };
  });
  check(scan.binaries >= 4 && scan.found.length === 0, `u IndexedDB nema nešifrovane slike ni umanjenog prikaza (binarnih polja: ${scan.binaries}, nađeno: ${scan.found.join(', ') || 'ništa'})`);

  // Dešifruj i provjeri: orijentacija, veličina, bez metapodataka
  const checkImgs = await page.evaluate(async (pw) => {
    const { db } = await import('./js/db.js');
    const v = await import('./js/vault.js');
    const key = await v.unlockVault(await db.get('vault', 'main'), pw);
    const photos = (await db.all('photos')).sort((a, b) => a.ts - b.ts);
    const out = [];
    for (const p of photos) {
      const bytes = await v.decryptBytes(key, p.iv, p.data);
      const thumb = await v.decryptBytes(key, p.tIv, p.thumb);
      const s = new TextDecoder('latin1').decode(bytes);
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }), { imageOrientation: 'none' });
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
      const top = x.getImageData(Math.floor(bmp.width / 2), 5, 1, 1).data;
      const bottom = x.getImageData(Math.floor(bmp.width / 2), bmp.height - 5, 1, 1).data;
      out.push({ w: bmp.width, h: bmp.height, exif: s.includes('Exif'), app1: bytes.some((b, i) => b === 0xff && bytes[i + 1] === 0xe1), top: [top[0], top[2]], bottom: [bottom[0], bottom[2]], tsize: thumb.length });
    }
    return out;
  }, 'Trening-2027');
  const [p1, p2] = checkImgs;
  check(p1.w === 200 && p1.h === 400, `slika s telefona okrenuta ispravno (${p1.w}x${p1.h}, uspravno)`);
  check(p1.top[0] > 200 && p1.top[1] < 60 && p1.bottom[1] > 200 && p1.bottom[0] < 60, 'orijentacija: crveno gore, plavo dolje (zarotirano za 90°)');
  check(!p1.exif && !p1.app1, 'sačuvana slika nema EXIF ni GPS podatke');
  check(Math.max(p2.w, p2.h) === 1600, `velika slika smanjena na 1600 px (${p2.w}x${p2.h})`);
  check(p1.tsize > 0 && p1.tsize < 40000, 'umanjeni prikaz postoji i šifrovan je');

  // Poređenje
  await click('Uporedi slike');
  await page.waitForSelector('#cmp-range');
  await page.waitForTimeout(500);
  check((await page.locator('#cmp img[src^="blob:"]').count()) === 2, 'poređenje: dvije slike, klizač');
  check(await seen('0 sedmica'), 'poređenje: datumi i broj sedmica');
  await page.locator('#cmp-range').fill('20');
  const clip = await page.evaluate(() => document.getElementById('cmp-top').style.clipPath);
  check(clip.includes('80%'), 'klizač pomjera granicu između slika');
  await noOverflow('Poređenje');
  await shot('p2-poredjenje');
  await page.goBack();
  check(await seen('Dodaj sliku'), 'Nazad: s poređenja na galeriju');

  // Zaključavanje u pozadini
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  });
  await page.waitForTimeout(300);
  check(await seen('Odjeljak je zaključan.'), 'aplikacija u pozadini: odjeljak se zaključa');
  check((await page.locator('img[src^="blob:"]').count()) === 0, 'poslije zaključavanja: nijedne slike na ekranu');

  // Pogrešna i tačna šifra
  await page.fill('#pw-unlock', 'pogresna-sifra');
  await click('Otključaj');
  check(await seen('Pogrešna šifra.', 15000), 'pogrešna šifra: ne otvara');
  await page.fill('#pw-unlock', 'Trening-2027');
  await click('Otključaj');
  check(await seen('Dodaj sliku', 15000), 'tačna šifra: otvara');

  // Izlazak iz odjeljka zaključava
  await nav('Danas');
  await nav('Slike');
  check(await seen('Odjeljak je zaključan.'), 'izlazak iz odjeljka: zaključano');
  await page.fill('#pw-unlock', 'Trening-2027');
  await click('Otključaj');
  await seen('Dodaj sliku', 15000);

  // Promjena šifre
  await click('Promijeni šifru');
  await page.fill('#pw-old', 'nije-ova-sifra');
  await page.fill('#pw1', 'NovaSifra-99');
  await page.fill('#pw2', 'NovaSifra-99');
  await page.locator('[data-p="changePw"]').click();
  check(await seen('Stara šifra nije tačna.', 15000), 'promjena šifre traži tačnu staru šifru');
  await page.fill('#pw-old', 'Trening-2027');
  await page.fill('#pw1', 'NovaSifra-99');
  await page.fill('#pw2', 'NovaSifra-99');
  await page.locator('[data-p="changePw"]').click();
  check(await seen('Šifra je promijenjena.', 15000), 'šifra promijenjena');
  const before = await page.evaluate(async () => {
    const { db } = await import('./js/db.js');
    const ph = (await db.all('photos')).sort((a, b) => a.ts - b.ts);
    return ph.map((p) => Array.from(p.data.slice(0, 32)).join(',') + p.data.length);
  });
  await click('Zaključaj');
  await page.fill('#pw-unlock', 'Trening-2027');
  await click('Otključaj');
  check(await seen('Pogrešna šifra.', 15000), 'stara šifra više ne radi');
  await page.fill('#pw-unlock', 'NovaSifra-99');
  await click('Otključaj');
  check(await seen('Dodaj sliku', 15000), 'nova šifra radi');
  await page.waitForTimeout(500);
  check((await page.locator('img[data-thumb][src^="blob:"]').count()) === 2, 'slike se vide s novom šifrom (nisu ponovo šifrovane)');

  // Decrypted sadržaj prije izvoza
  const hashes = () => page.evaluate(async (pw) => {
    const { db } = await import('./js/db.js');
    const v = await import('./js/vault.js');
    const key = await v.unlockVault(await db.get('vault', 'main'), pw);
    const ph = (await db.all('photos')).sort((a, b) => a.ts - b.ts);
    const out = [];
    for (const p of ph) {
      const b = await v.decryptBytes(key, p.iv, p.data);
      const hsh = new Uint8Array(await crypto.subtle.digest('SHA-256', b));
      out.push(`${p.label}|${p.ts}|${Array.from(hsh).map((x) => x.toString(16)).join('')}`);
    }
    return out;
  }, 'NovaSifra-99');
  const h1 = await hashes();

  // Izvoz slika
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Izvezi slike (šifrovano)')]);
  const photoFile = await dl.path();
  const raw = fs.readFileSync(photoFile, 'utf8');
  const exported = JSON.parse(raw);
  check(exported.app === 'my-training-photos' && exported.photos.length === 2, 'backup slika: poseban fajl s 2 slike');
  const anyPlain = exported.photos.some((p) => { const b = Buffer.from(p.data, 'base64'); return b[0] === 0xff && b[1] === 0xd8; });
  check(!anyPlain && !raw.includes('NovaSifra'), 'backup slika je šifrovan i nema šifru');

  // Obični backup ostaje mali i bez slika
  await nav('Podešavanja');
  const [dl2] = await Promise.all([page.waitForEvent('download'), click('Izvezi sve (JSON)')]);
  const normalFile = await dl2.path();
  const normal = JSON.parse(fs.readFileSync(normalFile, 'utf8'));
  check(!('photos' in normal.data) && !('vault' in normal.data) && fs.statSync(normalFile).size < 50000, `obični backup je mali i bez slika (${fs.statSync(normalFile).size} B)`);

  // Uvoz običnog backupa ne briše slike
  await page.setInputFiles('#import-file', normalFile);
  await modalClick('Da, zamijeni');
  await seen('Podaci su uvezeni.');
  await modalClick('U redu');
  // Stari backup (verzija 1.0.1, bez slika)
  const oldBackup = { app: 'my-training', format: 1, exportedAt: 1, data: { sessions: [], measurements: [], body: [], progress: [], settings: [{ key: 'light', value: true }] } };
  await nav('Podešavanja');
  await page.setInputFiles('#import-file', { name: 'stari.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(oldBackup)) });
  await modalClick('Da, zamijeni');
  await seen('Podaci su uvezeni.');
  await modalClick('U redu');
  const afterImport = await page.evaluate(async () => { const { db } = await import('./js/db.js'); return [(await db.all('photos')).length, !!(await db.get('vault', 'main'))]; });
  check(afterImport[0] === 2 && afterImport[1], 'uvoz običnog i starog backupa ne briše slike ni šifru');

  // Obriši sve: dvostruka potvrda
  await nav('Slike');
  await page.fill('#pw-unlock', 'NovaSifra-99');
  await click('Otključaj');
  await seen('Dodaj sliku', 15000);
  await page.locator('[data-p="wipe"]').click();
  check(await seen('Slike se ne mogu vratiti'), 'brisanje: jasno upozorenje');
  await modalClick('Odustani');
  check((await page.evaluate(async () => (await (await import('./js/db.js')).db.all('photos')).length)) === 2, 'Odustani: ništa nije obrisano');
  await page.locator('[data-p="wipe"]').click();
  await modalClick('Nastavi');
  check(await seen('Zadnja potvrda'), 'brisanje: druga potvrda');
  await modalClick('Da, obriši sve');
  check(await seen('Sve slike i šifra su obrisani.'), 'sve obrisano');
  const empty = await page.evaluate(async () => { const { db } = await import('./js/db.js'); return [(await db.all('photos')).length, !!(await db.get('vault', 'main'))]; });
  check(empty[0] === 0 && !empty[1], 'u bazi nema slika ni šifre');

  // Uvoz slika vraća iste slike
  await page.setInputFiles('#photo-import', photoFile);
  await page.fill('#pw-import', 'NovaSifra-99');
  await click('Provjeri i uvezi');
  check(await seen('Uvezeno slika: 2.', 20000), 'uvoz backupa slika');
  await seen('Dodaj sliku', 15000);
  const h2 = await hashes();
  check(JSON.stringify(h1) === JSON.stringify(h2), 'izvoz, brisanje pa uvoz vraća iste slike');

  // Nema mjesta: greška, postojeće slike ostaju
  await page.evaluate(() => {
    const orig = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (v, k) {
      if (this.name === 'photos') throw new DOMException('Quota exceeded', 'QuotaExceededError');
      return orig.call(this, v, k);
    };
  });
  await page.setInputFiles('input[data-photo-input="gallery"]', { name: 'x.jpg', mimeType: 'image/jpeg', buffer: plainJpeg });
  await page.waitForSelector('#pending-card', { timeout: 10000 });
  await page.locator('[data-p="pending-save"]').click();
  check(await seen('Nema dovoljno mjesta na telefonu.', 10000), 'nema mjesta: jasna greška');
  const stillThere = await page.evaluate(async () => (await (await import('./js/db.js')).db.all('photos')).length);
  check(stillThere === 2, 'nema mjesta: postojeće slike su sačuvane');
  check(await seen('Slike zauzimaju'), 'prikazano koliko prostora slike zauzimaju');

  // Ponuda poređenja poslije 30 dana
  const tNow = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(tNow + 31 * 86400000);
  await page.reload(); await page.clock.resume();
  await nav('Slike');
  await page.fill('#pw-unlock', 'NovaSifra-99');
  await click('Otključaj');
  check(await seen('Prošlo je 30 dana', 15000), 'poslije 30 dana: ponuda poređenja prve i zadnje slike');

  // Ništa od slika u konzoli
  check(!consoleLines.some((l) => /data:image|blob:|NovaSifra|Trening-2027/.test(l)), 'u konzoli nema slika ni šifre');

  await browser.close();
  console.log(failures ? `\n${failures} PROVJERA NIJE PROŠLO` : '\nSVE PROVJERE PROŠLE');
  process.exit(failures ? 1 : 0);
})();
