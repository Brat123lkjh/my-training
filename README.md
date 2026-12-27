# my-training

Lična aplikacija za trening kod kuće s bučicama (PWA). Radi u browseru na telefonu, offline poslije prvog otvaranja. Svi podaci ostaju samo na uređaju (IndexedDB).

- Čist HTML, CSS i JavaScript, bez biblioteka i bez build koraka.
- Granice, vježbe, težine, video linkovi (YouTube Shorts), hrvački nivoi i mapa su u `js/config.js`.
- Boje teme su na vrhu `css/app.css`. Tekst ima kontrast najmanje 4,5:1.
- Logika je u `js/logic.js`, ekrani u `js/app.js`.
- Slike napretka su u `js/vault.js`: šifruju se na uređaju (Web Crypto, AES-GCM). Ključ slika je zaključan šifrom korisnika (PBKDF2-SHA256, 600.000 iteracija). Šifra se ne čuva. Slike ne idu na internet ni u obični backup, nego u poseban šifrovan fajl.

## Testovi

```bash
npm test
```

Provjera u browseru (treba Playwright): posluži roditeljski folder, npr. `python3 -m http.server 8123`, pa:

```bash
node tests/browser-check.cjs
node tests/browser-check-full.cjs
node tests/browser-check-block.cjs
node tests/browser-check-phase2.cjs
node tests/browser-check-round2.cjs
```

`SHOTS=/neki/folder` uz `browser-check-round2.cjs` snima slike ekrana.

Prelaz sa starije verzije (uzima je iz git istorije i sam pokreće server). Zadano je 1.1.0, a `OLD_REF=682e8c2` provjerava 1.0.1:

```bash
node tests/migration-check.cjs
```

Testovi koriste samo generisane slike (obojene površine).

## Nova verzija

Kod svake izmjene povećaj `VERSION` u `sw.js` i `APP_VERSION` u `js/config.js`.
