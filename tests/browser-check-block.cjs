// Zabrana novog treninga zbog šećera, alarm i vibracija.
// Pokretanje: posluži roditeljski folder pa: node tests/browser-check-block.cjs
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8123/my-training/';
let failures = 0;
function check(cond, msg) { console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`); if (!cond) failures++; }
const LOW_TEXT = 'Danas bez treninga zbog niskog šećera. Vidimo se sljedeći put.';
const ALARM = 'Ako gasiš ekran, postavi alarm na telefonu.';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  await ctx.addInitScript(() => {
    window.__vib = [];
    Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, value(p) { window.__vib.push(p); return true; } });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); failures++; });
  await page.clock.install({ time: new Date(2027, 0, 5, 10, 0) });
  const seen = async (t, ms = 4000) => { try { await page.waitForSelector(`text=${t}`, { timeout: ms }); return true; } catch { return false; } };
  const click = (t) => page.getByRole('button', { name: t, exact: true }).first().click();
  // čeka do 3 s da se dugme pojavi; za "nema dugmeta" provjera traje 3 s
  const startVisible = async () => { try { await page.waitForSelector('[data-a="start"]', { timeout: 3000 }); return true; } catch { return false; } };
  const vibCount = () => page.evaluate(() => window.__vib.length);
  const open = async () => { await page.goto(BASE); await page.clock.resume(); await page.waitForSelector('text=Danas'); };

  await open();

  // --- Slučaj 1: 3,2 -> prekid -> Završi -> Gotovo -> opet Počni
  await click('Počni trening A');
  await page.fill('#sugar-pre', '3,2');
  await click('Sačuvaj');
  await page.waitForSelector('h1:has-text("Trening prekinut")');
  check(await seen(ALARM), 'uz čekanje piše: postavi alarm');
  await click('Završi');
  await click('Gotovo');
  check(await seen(LOW_TEXT), 'poslije 3,2: "Danas bez treninga zbog niskog šećera..."');
  check(!(await startVisible()), 'nema dugmeta za početak treninga');
  await page.reload(); await page.clock.resume();
  check(await seen(LOW_TEXT) && !(await startVisible()), 'i poslije zatvaranja aplikacije');
  await page.clock.fastForward(3 * 3600000);
  await page.reload(); await page.clock.resume();
  check(await seen(LOW_TEXT), 'i 3 sata kasnije, istog dana');

  // Ispravka greške u Istoriji skida zabranu
  await page.getByRole('button', { name: 'Napredak' }).click();
  await click('Istorija');
  await page.locator('li:has-text("3,2 mmol/L") [data-a="edit-meas"]').click();
  await page.fill('#meas-edit', '7,2');
  await page.locator('[data-m="ok"]').click();
  await page.getByRole('button', { name: 'Danas' }).click();
  check(await startVisible(), 'ispravka 3,2 → 7,2 u Istoriji skida zabranu');

  // --- Slučaj 2: 4,5 -> Odustani -> odmah ponovo
  await click('Počni trening A');
  await page.fill('#sugar-pre', '4,5');
  await click('Sačuvaj');
  check(await seen('Uzmi 10-20 g glukoze i izmjeri za 15 min.'), '4,5: uzmi glukozu');
  check(await seen(ALARM), 'uz čekanje piše: postavi alarm');
  await click('Odustani');
  check(await seen('Zadnji šećer je bio ispod 5.'), 'poslije Odustani: čekanje, nema novog treninga');
  check(!(await startVisible()), 'nema dugmeta za početak');
  await page.reload(); await page.clock.resume();
  check(!(await startVisible()) && await seen('Zadnji šećer je bio ispod 5.'), 'i poslije zatvaranja aplikacije');
  await page.fill('#sugar-recheck', '7,5');
  await click('Sačuvaj');
  check(await seen('Mjerenje upisano prije isteka se čuva, ali ne otključava trening.'), '7,5 prije 15 min: sačuvano, ali i dalje čeka');
  check(!(await startVisible()), 'nema dugmeta prije 15 min');
  const v0 = await vibCount();
  await page.clock.fastForward(15 * 60000);
  await page.waitForTimeout(600);
  check(!(await startVisible()), 'poslije 15 min: 7,5 upisano ranije ne otključava');
  await page.fill('#sugar-recheck', '7,1');
  await click('Sačuvaj');
  check(await startVisible(), 'poslije 15 min i novog mjerenja 7,1: može novi trening');
  check((await vibCount()) > v0, 'kad istekne 15 min: vibracija (i zvuk)');

  // --- Slučaj 3: "Loše mi je" na ekranu Danas
  await click('Loše mi je');
  await page.fill('#sugar-anytime', '4,8');
  await click('Sačuvaj');
  check(await seen(ALARM), 'Loše mi je: piše postavi alarm');
  await click('Zatvori');
  check(!(await startVisible()) && await seen('Zadnji šećer je bio ispod 5.'), 'Loše mi je + 4,8: blokira novi trening');
  await page.fill('#sugar-recheck', '14');
  await click('Sačuvaj');
  await page.clock.fastForward(20 * 60000);
  await page.waitForTimeout(400);
  await page.reload(); await page.clock.resume();
  check(!(await startVisible()), '14,0 poslije niskog ne otključava');
  await page.fill('#sugar-recheck', '6');
  await click('Sačuvaj');
  check(await startVisible(), '6,0 i prošlo 15 min: može');

  // --- Nisko tokom treninga ("Loše mi je" tokom vježbe)
  await click('Počni trening A');
  await page.fill('#sugar-pre', '8');
  await click('Sačuvaj');
  await click('Dalje na vježbe');
  await page.locator('[data-a="unwell-open"]').click();
  await page.fill('#sugar-unwell', '3,6');
  await click('Sačuvaj');
  await page.waitForSelector('h1:has-text("Trening prekinut")');
  await click('Završi'); await click('Gotovo');
  check(await seen(LOW_TEXT) && !(await startVisible()), 'nisko tokom treninga: tog dana nema novog');
  await page.clock.fastForward(24 * 3600000);
  await page.reload(); await page.clock.resume();
  check(await startVisible(), 'sutradan: bez dodatnog mjerenja na Danas, može početi');
  check((await page.locator('#sugar-recheck').count()) === 0, 'sutradan: nema polja za dodatno mjerenje');

  // --- Vibracija na kraju odmora i u hrvanju, alarm u treningu
  await page.getByRole('button', { name: 'Podešavanja' }).click();
  await page.locator('[data-a="toggle-light"]').click();
  await page.getByRole('button', { name: 'Danas' }).click();
  await click('Počni trening A');
  await page.fill('#sugar-pre', '4,4');
  await click('Sačuvaj');
  await seen('4,4 mmol/L');
  await page.fill('#sugar-pre', '6');
  await click('Sačuvaj');
  check(await seen('6 mmol/L'), 'u treningu: novo mjerenje 6 sačuvano');
  let v = await vibCount();
  await page.clock.fastForward(15 * 60000);
  await page.waitForTimeout(600);
  check((await vibCount()) > v, 'u treningu: kraj čekanja od 15 min vibrira');
  check(await page.locator('[data-a="gate-continue"]').isDisabled(), 'u treningu: 6 upisano prije isteka ne otključava');
  await page.fill('#sugar-pre', '6,1');
  await click('Sačuvaj');
  await seen('6,1 mmol/L');
  await click('Dalje');
  await click('Dalje na vježbe');
  await click('Serija gotova');
  v = await vibCount();
  await page.clock.fastForward(91000);
  await page.waitForTimeout(400);
  check((await vibCount()) > v, 'kraj odmora vibrira');
  await click('Serija gotova');
  await click('Čista');
  for (let i = 0; i < 4; i++) { await page.locator('[data-a="skip-ex"]').click(); await page.locator('.modal button', { hasText: 'Preskoči' }).click(); }
  await click('Preskoči mjerenje, na hrvanje');
  v = await vibCount();
  await click('Počni hrvanje');
  check((await vibCount()) > v, 'početak runde vibrira');
  await page.waitForSelector('text=RUNDA 1/5 · RAD');
  v = await vibCount();
  await page.clock.fastForward(61000);
  await page.waitForTimeout(400);
  check((await vibCount()) > v, 'kraj runde vibrira');

  await browser.close();
  console.log(failures ? `\n${failures} PROVJERA NIJE PROŠLO` : '\nSVE PROVJERE PROŠLE');
  process.exit(failures ? 1 : 0);
})();
