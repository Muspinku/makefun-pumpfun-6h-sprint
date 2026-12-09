# BUILD RECORD — Pump.fun 6H Paper Sprint

- **Bounty:** `u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e`
  ($2 top 10, gratis, tutup 10 Des 2026 07:50 WIB)
- **Template/harness:** pumpfun-replay (pumpfun-forward-6h), agent-fun/replay/v2
- **Tanggal build:** 9 Des 2026
- **Wallet hadiah:** `AVM5Fti6fpQ3XHuxtoxzxCotLU7ghJuHk9QA2uqjBNoW`

## Yang dibaca

- HANYA SDK kit: `<kit>/sdk/ts/makefun-bot.ts` (API `runBot`, `BotState`,
  tipe `Bot`/`Batch`/`Fill`/`Mark`/`Account`/`Position`/`OrderInput`/`Curve`).
- TIDAK membaca file strategi apa pun yang sudah ada (bukan pilot
  `strategy.ts`, bukan Ample Mirror `strategy.ts`). `strategy.ts` di sini
  ditulis fresh dari spesifikasi prosa.

## Riwayat build

1. **Pesan 1 — v1 lengkap `strategy.ts`.** Arsitektur two-sleeve scalper +
   runner + probe pacer + EOW sesuai spesifikasi: `entrySignal`, urutan
   kerja (a)–(l) di `onBatch`, parameter default persis seperti spesifikasi,
   `createStrategy(params?)` menggabung params dengan `DEFAULT_PARAMS`.
2. **Pesan 2 — revisi hardening nyata.**
   - Helper `buyLamports()` baru: menolak NaN / tak-hingga / <= 0 /
     membulat-ke-0 sebelum `BigInt(...)` — dipakai di ketiga titik buy
     (runner, scalp, probe). Tanpa ini satu nilai jelek bisa melempar dan
     mematikan run.
   - `free` di-clamp `Math.max(0, …)` setiap selesai belanja (jaga
     pembulatan float).
   - Pace dijaga bila `paceSecs <= 0` (pace = 1, bukan pembagian nol).
3. **`main.ts`** tipis: `runBot(createStrategy(DEFAULT_PARAMS))`.
4. **`vendor/makefun-bot.ts`** disalin byte-per-byte dari kit (`cmp` identik,
   tidak diubah).
5. **`README.md`** (strategi, parameter, cara backtest, hasil TBD),
   **`LICENSE`** (MIT), **`.makefun/owner.json`** (wallet hadiah),
   **`AUDIT.md`** (4 aspek), **`BUILD-RECORD.md`** (file ini).

## Cek yang dilakukan

- `node --experimental-strip-types --check` pada `strategy.ts`/`main.ts`
  GAGAL dengan `SyntaxError` di baris `import type` — ini keterbatasan
  `--check` di Node 24 (tidak menjalankan type-stripping saat check), BUKAN
  kesalahan sintaks file. Validasi pengganti (lolos semua):
  - `import('./strategy.ts')`: ekspor `createStrategy`, `DEFAULT_PARAMS`
    (38 key), `LAMPORTS`, `CURVE_FEE`; `createStrategy()` dan override
    parsial `{stakeSol: 0.02}` berjalan.
  - Smoke test `/tmp/pumpfun-smoke.mjs` (batch kosong buatan, BUKAN dataset):
    `onBatch` mengembalikan `[]` dua kali, identik (determinisme).
  - `node main.ts < /dev/null`: sampai ke shim dan berhenti dengan
    `ProtocolError: input ended before hello` seperti yang diharapkan —
    membuktikan `main.ts` ter-parse dan merangkai `runBot` dengan benar.
- `cmp` vendor vs SDK kit: identik.
- TIDAK menjalankan bot terhadap dataset (tugas koordinator).
- TIDAK git init / commit / push (tugas koordinator setelah backtest lolos).
- TIDAK submit.

## Status

Menunggu backtest koordinator: net_pnl, jumlah koin round trip >= 0,01 SOL,
dan max drawdown. Target minimum bar: round trip >= 0,01 SOL di >= 20 koin
dan max drawdown <= 50%, net_pnl > 0.

## Verifikasi koordinator (9 Des 2026)

- Backtest lokal (port harness kit, dataset dev src-calib — identik dengan dataset kit ini): net **+0,332898 SOL**, fills 84, koin 40, trips 42, menang 6, dd 0,0070, rejected 0, failed 0; tanpa failed tx +0,332898; fee 2x +0,290789.
- Determinisme: dua run backtest --trips byte-identik.
- Stress 4 blok 6 jam: 4/4 positif (+0,333 / +0,197 / +0,425 / +0,030). Stress 20x subsample 80% mint: median +0,334, p10 -0,025, p90 +0,339, kalah 4/20. Full-dev rank 10/21.
- Sensitivitas runMinRqSol [34/40/46]: mean +0,201 / +0,328 / +0,348 — semua positif; default 40 dipertahankan (di bawah cliff 48).
- Caveat: ex3 negatif di semua blok (profit terkonsentrasi pada kemenangan runner) — sama seperti v1, didokumentasikan di README.
- Keputusan: SUBMIT-READY. Minimum bar lolos 2x lipat, net positif, deterministik, robust di 4/4 blok dan 16/20 subsample.
