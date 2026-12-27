# my-training

Lična aplikacija za trening kod kuće s bučicama (PWA). Radi u browseru na telefonu, offline poslije prvog otvaranja. Svi podaci ostaju samo na uređaju (IndexedDB).

- Čist HTML, CSS i JavaScript, bez biblioteka i bez build koraka.
- Granice, vježbe, težine i video linkovi su u `js/config.js`.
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
```

Prelaz sa starije verzije (uzima je iz git istorije i sam pokreće server):

```bash
node tests/migration-check.cjs
```

Testovi koriste samo generisane slike (obojene površine).

## Nova verzija

Kod svake izmjene povećaj `VERSION` u `sw.js` i `APP_VERSION` u `js/config.js`.
