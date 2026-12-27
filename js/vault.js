// Šifrovanje slika na uređaju (Web Crypto).
// Slike se šifruju nasumičnim ključem (AES-GCM 256). Taj ključ je zaključan
// šifrom korisnika: PBKDF2-SHA256 (600.000 iteracija, nasumična so) pa AES-GCM.
// Šifra se nigdje ne čuva. Svako šifrovanje ima novi nasumični IV.

export const PBKDF2_ITERATIONS = 600000;
export const MIN_PASSWORD = 8;
const enc = new TextEncoder();

function rand(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

async function deriveKek(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
}

async function wrapWithPassword(dataKey, password) {
  const salt = rand(16);
  const iv = rand(12);
  const kek = await deriveKek(password, salt, PBKDF2_ITERATIONS);
  const wrapped = new Uint8Array(await crypto.subtle.wrapKey('raw', dataKey, kek, { name: 'AES-GCM', iv }));
  return { kdf: 'PBKDF2-SHA256', iterations: PBKDF2_ITERATIONS, salt, iv, wrapped };
}

export function checkNewPassword(pw, pw2) {
  if (!pw || pw.length < MIN_PASSWORD) return `Šifra mora imati najmanje ${MIN_PASSWORD} znakova.`;
  if (pw !== pw2) return 'Šifre se ne poklapaju.';
  return null;
}

// Novi trezor: vraća zapis za bazu i otključan ključ (samo u memoriji).
export async function createVault(password) {
  const dataKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const w = await wrapWithPassword(dataKey, password);
  return { record: { key: 'main', createdAt: Date.now(), ...w }, dataKey };
}

// Pogrešna šifra baca grešku WRONG_PASSWORD.
export async function unlockVault(record, password) {
  const kek = await deriveKek(password, record.salt, record.iterations);
  try {
    return await crypto.subtle.unwrapKey(
      'raw', record.wrapped, kek, { name: 'AES-GCM', iv: record.iv },
      { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'],
    );
  } catch {
    throw new Error('WRONG_PASSWORD');
  }
}

// Promjena šifre: isti ključ slika, nova so i IV. Slike se ne šifruju ponovo.
export async function changePassword(record, oldPassword, newPassword) {
  const dataKey = await unlockVault(record, oldPassword);
  const w = await wrapWithPassword(dataKey, newPassword);
  return { record: { ...record, ...w, changedAt: Date.now() }, dataKey };
}

export async function encryptBytes(key, bytes) {
  const iv = rand(12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  return { iv, data };
}

export async function decryptBytes(key, iv, data) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data));
}

// ---------- Obrada slike ----------
// Okreće sliku prema EXIF oznaci, smanjuje je i ponovo kodira kao JPEG.
// Novi JPEG nema metapodatke (EXIF, GPS). Original se nigdje ne upisuje.
async function toJpeg(bmp, maxSide, quality) {
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('ENCODE'))), 'image/jpeg', quality));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  canvas.width = 0;
  canvas.height = 0;
  return { bytes, w, h };
}

export async function processImage(file, { maxSide = 1600, thumbSide = 360 } = {}) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const full = await toJpeg(bmp, maxSide, 0.86);
    const thumb = await toJpeg(bmp, thumbSide, 0.8);
    return { full: full.bytes, thumb: thumb.bytes, w: full.w, h: full.h };
  } finally {
    bmp.close();
  }
}

// ---------- Backup slika (ostaje šifrovan) ----------
function b64(u8) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
  return btoa(s);
}
function unb64(str) {
  const s = atob(str);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

export function buildPhotoBackup(vaultRecord, photos, now = Date.now()) {
  return JSON.stringify({
    app: 'my-training-photos',
    format: 1,
    exportedAt: now,
    vault: {
      kdf: vaultRecord.kdf, iterations: vaultRecord.iterations, createdAt: vaultRecord.createdAt,
      salt: b64(vaultRecord.salt), iv: b64(vaultRecord.iv), wrapped: b64(vaultRecord.wrapped),
    },
    photos: photos.map((p) => ({
      id: p.id, ts: p.ts, label: p.label, w: p.w, h: p.h,
      iv: b64(p.iv), data: b64(p.data), tIv: b64(p.tIv), thumb: b64(p.thumb),
    })),
  });
}

export function parsePhotoBackup(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error('Fajl nije ispravan.'); }
  if (!o || o.app !== 'my-training-photos' || !o.vault || !Array.isArray(o.photos)) {
    throw new Error('Ovo nije backup slika ove aplikacije.');
  }
  const v = o.vault;
  const record = {
    key: 'main', kdf: v.kdf, iterations: v.iterations, createdAt: v.createdAt,
    salt: unb64(v.salt), iv: unb64(v.iv), wrapped: unb64(v.wrapped),
  };
  const photos = o.photos.map((p) => ({
    id: p.id, ts: p.ts, label: p.label, w: p.w, h: p.h,
    iv: unb64(p.iv), data: unb64(p.data), tIv: unb64(p.tIv), thumb: unb64(p.thumb),
  }));
  return { record, photos };
}
