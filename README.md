# my-training

Lična aplikacija za trening kod kuće s bučicama (PWA). Radi u browseru na telefonu, offline poslije prvog otvaranja. Svi podaci ostaju samo na uređaju (IndexedDB).

- Čist HTML, CSS i JavaScript, bez biblioteka i bez build koraka.
- Granice, vježbe, težine i video linkovi su u `js/config.js`.
- Logika je u `js/logic.js`, ekrani u `js/app.js`.

## Testovi

```bash
npm test
```

Provjera u browseru (treba Playwright): posluži roditeljski folder, npr. `python3 -m http.server 8123`, pa:

```bash
node tests/browser-check.cjs
node tests/browser-check-full.cjs
node tests/browser-check-block.cjs
```

## Nova verzija

Kod svake izmjene povećaj `VERSION` u `sw.js` i `APP_VERSION` u `js/config.js`.
