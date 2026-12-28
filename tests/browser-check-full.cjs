// Puni trening (bez laganog moda), hrvanje, prijedlog težine, "Loša" forma i nova verzija.
// Pokretanje: posluži roditeljski folder pa: node tests/browser-check-full.cjs
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8123/my-training/';
let failures = 0;
function check(cond, msg) { console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`); if (!cond) failures++; }

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date(2027, 0, 5, 10, 0) }); // utorak
  page.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); failures++; });
  const seen = async (t) => { try { await page.waitForSelector(`text=${t}`, { timeout: 4000 }); return true; } catch { return false; } };
  const click = (t) => page.getByRole('button', { name: t, exact: true }).first().click();
  const setReps = async (f, n) => {
    const cur = +(await page.textContent(`#val-${f}`));
    const d = n > cur ? 1 : -1;
    for (let i = 0; i < Math.abs(n - cur); i++) await page.locator(`[data-a="step"][data-f="${f}"][data-d="${d}"]`).click();
  };

  await page.goto(BASE);
  await page.clock.resume();
  await page.waitForSelector('text=Počni trening A');
  await page.getByRole('button', { name: 'Podešavanja' }).click();
  await page.locator('[data-a="toggle-light"]').click();
  check(await seen('ISKLJUČEN'), 'lagani trening isključen');
  await page.getByRole('button', { name: 'Danas' }).click();
  check(await seen('2 serije po vježbi'), 'prvi trening bez laganog: 2 serije');
  await click('Počni trening A');
  await page.fill('#sugar-pre', '8');
  await click('Sačuvaj');
  await page.waitForSelector('text=Zagrijavanje');
  check(true, 'šećer 8: odmah dalje, bez dodatnog teksta');
  await click('Dalje na vježbe');

  // A1: 12 i 12, čista -> prijedlog 18 kg
  // A2..A5: ostale vježbe; A3 "Loša" forma
  const plan = [
    { reps: 12, form: 'Čista' },
    { side: true, reps: 10, form: 'Čista' },
    { reps: 9, form: 'Loša' },
    { reps: 10, form: 'Može bolje' },
    { side: true, reps: 11, form: 'Čista' },
  ];
  for (let i = 0; i < plan.length; i++) {
    const p = plan[i];
    for (let s = 0; s < 2; s++) {
      await page.waitForSelector(`text=Serija ${s + 1} od 2`);
      if (await page.isVisible('#rest-banner')) {
        if (i === 0 && s === 1) {
          const before = await page.textContent('#rest-banner [data-until]');
          await click('+30 s');
          await page.clock.fastForward(1000);
          const after = await page.textContent('#rest-banner [data-until]');
          check(before.startsWith('1:') && after.startsWith('1:5') || after.startsWith('2:'), `+30 s produži odmor (${before} → ${after})`);
          await page.clock.fastForward(125000);
          check(!(await page.isVisible('#rest-banner')), 'odmor sam završi kad istekne vrijeme');
        } else {
          await click('Preskoči');
        }
      }
      if (p.side) { await setReps('left', p.reps); await setReps('right', p.reps); } else await setReps('reps', p.reps);
      await click('Serija gotova');
    }
    await page.waitForSelector('text=Kakva je bila forma?');
    await click(p.form);
  }
  await page.waitForSelector('text=Šećer prije hrvanja');
  check(await seen('Možeš preskočiti'), 'šećer prije hrvanja se može preskočiti');
  await page.fill('#sugar-preWrestling', '4,2');
  await click('Sačuvaj');
  check(await seen('Uzmi 10-20 g glukoze i izmjeri za 15 min.'), 'prije hrvanja 4,2: čekaj 15 min');
  check(await page.locator('button:has-text("Na hrvanje")').isDisabled(), 'hrvanje zaključano dok ne prođe 15 min');
  await page.fill('#sugar-preWrestling', '5,6');
  await click('Sačuvaj');
  await page.clock.fastForward(2000);
  check(await page.locator('button:has-text("Na hrvanje")').isDisabled(), '5,6 ali prije 15 min: i dalje zaključano');
  await page.clock.fastForward(15 * 60 * 1000);
  await page.waitForTimeout(400);
  check(await page.locator('button:has-text("Na hrvanje")').isDisabled(), 'poslije 15 min: 5,6 upisano PRIJE isteka ne otključava');
  await page.fill('#sugar-preWrestling', '5,8');
  await click('Sačuvaj');
  await seen('5,8 mmol/L');
  check(!(await page.locator('button:has-text("Na hrvanje")').isDisabled()), '5,8 upisano poslije isteka: hrvanje otključano');
  await click('Na hrvanje');
  await page.waitForSelector('text=Počni hrvanje');
  check(await seen('Stav i kretanje'), 'runda 1: Stav i kretanje');
  await click('Počni hrvanje');
  check(await seen('RUNDA 1/5 · RAD'), 'runda 1 rad');
  await page.clock.fastForward(61000);
  check(await seen('PAUZA · sljedeća runda 2'), 'pauza poslije runde 1');
  check(await seen('Sljedeća runda: Promjena nivoa'), 'tokom pauze: uputstvo za sljedeću rundu');
  await click('Pauza');
  await page.clock.fastForward(120000);
  check(await seen('PAUZIRANO'), 'hrvanje se može pauzirati');
  await click('Nastavi');
  await page.clock.fastForward(60000);
  check(await seen('RUNDA 2/5 · RAD'), 'poslije pauze nastavlja tačno (runda 2)');
  await page.clock.fastForward(7 * 60 * 1000);
  await page.waitForSelector('text=Šećer poslije treninga');
  check(true, 'hrvanje gotovo poslije 5 rundi');
  await click('Preskoči, na sažetak');
  await page.waitForSelector('text=Trening A završen');
  check(await seen('Hrvanje N1: 5 od 5 rundi'), 'sažetak: N1, 5 od 5 rundi');
  check(await seen('Sljedeći put teže: 18 kg. Cilj 8 ponavljanja.'), 'prijedlog: čučanj 14 → 18 kg');
  check(await seen('Sljedeći put lakše: 4 kg.'), '"Loša" forma: potisak s poda 10 → 4 kg');
  check(!(await page.isVisible('text=Sljedeći put teže: 18 kg. Cilj 10')), 'nema prijedloga za "Može bolje"');
  check(await seen('Izmjeri i u 02:00.'), 'prvi trening bez laganog: 02:00');
  await page.locator('[data-a="sug-yes"]').first().click();
  check(await seen('Prihvaćeno: Sljedeći put teže: 18 kg.'), 'prijedlog potvrđen');
  await click('Gotovo');

  // Trening B, zatim opet A: provjera težine i "Prošli ja"
  await page.clock.fastForward(2 * 86400000);
  await page.reload();
  await page.clock.resume();
  await page.waitForSelector('text=Počni trening B');
  check(true, 'sljedeći je B');
  await click('Počni trening B');
  await page.fill('#sugar-pre', '9');
  await click('Sačuvaj');
  await click('Dalje na vježbe');
  check(await seen('0 kg'), 'bugarski čučanj počinje bez tega');
  check(await seen('Bez ploča, samo ručka'), '0 kg: bez ploča');
  await click('Preskoči vježbu'); await click('Preskoči');
  await page.waitForSelector('h1:has-text("Sklekovi")');
  await click('Preskoči vježbu'); await click('Preskoči');
  await page.waitForSelector('h1:has-text("Veslanje ispod stola")');
  check(await seen('Provjeri da se sto ne prevrće.'), 'upozorenje za sto');
  await click('Zamijeni: Veslanje jednom rukom');
  await page.waitForSelector('h1:has-text("Veslanje jednom rukom")');
  check(await seen('Prošli put 14 kg × L 10 / D 10. Danas 11?'), 'zamjena koristi rezultat iz A; "Prošli ja"');
  await click('Preskoči vježbu'); await click('Preskoči');
  await click('Preskoči vježbu'); await click('Preskoči');
  await page.waitForSelector('h1:has-text("Plank")');
  await click('Pokreni tajmer');
  await page.clock.fastForward(31000);
  check(await seen('31 s'), 'plank tajmer broji');
  await click('Stop');
  check((await page.textContent('#val-seconds')) === '31', 'plank: sačuvane stvarne sekunde');
  await click('Završi trening'); await click('Završi');
  await click('Preskoči, na sažetak');
  check(await seen('Trening prekinut'), 'samo 1 od 5 vježbi: ne računa se kao završen');
  await click('Gotovo');
  check(await seen('Počni trening B'), 'i dalje B');

  // Ponovo A, ali već je prošao trening B prekinut; testiramo težinu poslije prihvatanja
  await page.evaluate(async () => {
    const { db } = await import('./js/db.js');
    const p = await db.get('progress', 'A1');
    window.__a1 = p;
  });
  const a1 = await page.evaluate(() => window.__a1);
  check(a1 && a1.weight === 18, 'čučanj sačuvan na 18 kg za sljedeći put');
  const a3 = await page.evaluate(async () => (await (await import('./js/db.js')).db.get('progress', 'A3')));
  check(a3 && a3.weight === 10 && a3.lastForm === 'bad', 'odbijen/neodgovoren prijedlog ne mijenja težinu (potisak ostaje 10)');

  // Nova verzija: dugme se ne pokazuje usred treninga
  await click('Počni trening B');
  await page.evaluate(() => { window.__fakeUpdate = true; });
  const shownDuring = await page.evaluate(() => !document.getElementById('update').hidden);
  check(!shownDuring, 'usred treninga nema dugmeta "Nova verzija"');

  await browser.close();
  console.log(failures ? `\n${failures} PROVJERA NIJE PROŠLO` : '\nSVE PROVJERE PROŠLE');
  process.exit(failures ? 1 : 0);
})();
