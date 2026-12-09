# AUDIT — Pump.fun 6H Paper Sprint

Audit sendiri sebelum diserahkan ke koordinator untuk backtest. Bot belum
dijalankan terhadap dataset (itu tugas koordinator); audit ini memeriksa kode
dan kesesuaiannya dengan aturan lomba.

## 1. Aturan lomba

- [x] Entry gratis, maks 5 submit — bot ini tidak men-submit apa pun; submit
  dilakukan koordinator.
- [x] Modal 10 SOL; eksposur total dibatasi `maxExposureSol = 1` SOL dan tiap
  buy dibatasi `state.maxBuyLamports(mint)` (1% real reserve) — tidak pernah
  melebihi cap.
- [x] Maks 5 posisi terbuka: `slotsLeft` dihitung dari
  `committedPositionCount()` dan dikurangi tiap entry dalam batch yang sama.
- [x] Maks 16 order per batch: `full()` menghentikan pengiriman order saat
  `orders.length >= caps.max_orders_per_batch`.
- [x] Tanpa short / leverage: hanya order `buy` dan `sell` posisi yang dimiliki.
- [x] Tanpa `client_id` diawali `_` — client_id tidak diisi sama sekali,
  shim yang mengisi (`o1`, `o2`, ...).
- [x] Determinisme: tidak ada `Date`, `Math.random`, `process.env`, atau
  network di `strategy.ts`/`main.ts`. Semua iterasi mengikuti urutan
  kemunculan `Map`/`Set`; satu-satunya sort adalah pemindaian mundur array
  trade yang sudah urut slot.
- [x] Stdlib only, tanpa dependensi; `node /bot/main.ts` (Node 22, type
  stripping) — hanya `import type` + `import` dari shim vendor.

## 2. Kualitas kode

- [x] `createStrategy` menggabungkan params parsial dengan `DEFAULT_PARAMS`
  sehingga tidak ada `NaN` dari field yang hilang.
- [x] Semua pembagian dijaga dari nol: `vt > 0` sebelum `vq / vt`,
  `denom > 0 && vq > 0` sebelum valuasi, `cost > 0` sebelum rasio TP/SL/
  trailing, `bps > 0` sebelum menghitung `minRq`, `paceSecs > 0` sebelum
  menghitung pace.
- [x] Konversi SOL→lamports dijaga helper `buyLamports()`: menolak NaN,
  tak-hingga, <= 0, dan hasil yang membulat ke 0 (BigInt pada nilai seperti
  itu akan melempar dan mematikan run).
- [x] Kas bebas (`free`) tidak pernah dibiarkan negatif (clamp `Math.max(0, …)`).
- [x] Urutan kerja per batch: fills → events → prune → exits → probe sells →
  runner entries → scalp entries → probe pacer → return. Exit selalu
  didahulukan atas entry baru.
- [x] Posisi yang hilang tanpa pending dibersihkan dari `held`/`probes`, dan
  hitungan `entries`/`runEntries` dikembalikan bila buy-nya ternyata tidak
  terisi (rejected), supaya slot entry tidak bocor.
- Kelemahan yang masih ada: `traded` (Set mint yang pernah trade) hanya
  bertambah selama run — wajar untuk window 6 jam, tapi iterasi prune tiap
  batch memindai seluruh Set. Diterima: jumlah mint dalam 6 jam masih
  terjangkau dan tidak ada alokasi per batch yang besar.

## 3. Kualitas visual / UX

Tidak relevan — bot tanpa UI. Yang setara di sini adalah keterbacaan logika:
`strategy.ts` diberi komentar per blok (a)–(l) sesuai urutan kerja, nama
parameter sama persis dengan spesifikasi supaya tools backtest bisa
meng-override.

## 4. Bukti submit

- [x] `README.md` menjelaskan strategi, parameter, cara backtest, dan hasil
  backtest (angka masih TBD — diisi koordinator setelah backtest, tidak
  dikarang).
- [x] `LICENSE` (MIT) dan `.makefun/owner.json` berisi wallet hadiah yang benar.
- [x] `vendor/makefun-bot.ts` disalin byte-per-byte dari kit (`cmp` identik).
- [x] Backtest koordinator (9 Des 2026, port lokal harness kit, dataset dev src-calib): net_pnl **+0,332898 SOL**, fills 84, koin 40, round trip 42, menang 6, drawdown 0,0070, rejected 0, failed 0; tanpa failed tx +0,332898; pada fee 2x +0,290789. Determinisme: dua run --trips byte-identik. Stress 4 blok 6 jam: 4/4 positif (+0,333/+0,197/+0,425/+0,030). Stress 20x subsample 80%: median +0,334, kalah 4/20. Sensitivitas runMinRqSol [34/40/46] semua positif. Minimum bar lolos 2x lipat (40 koin vs 20, dd 0,7% vs 50%). Catatan: ex3 negatif di semua blok (profit terkonsentrasi pada kemenangan runner) — profil payoff yang sama seperti v1, didokumentasikan di README, bukan disembunyikan.
- [ ] Submit (maks 5x) — dilakukan koordinator/parent, BUKAN oleh builder.

## Keputusan audit

Lolos untuk backtest koordinator. Tidak ada submit yang dilakukan dari sisi
builder.
