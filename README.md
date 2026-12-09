[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/Muspinku/makefun-pumpfun-6h-sprint/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/Muspinku/makefun-pumpfun-6h-sprint/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)

# Pump.fun 6H Paper Sprint — Two-Sleeve Scalper + Runner + Probe Pacer

Bot trading paper untuk bounty `u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e`
(pumpfun-replay / pumpfun-forward-6h, harness agent-fun/replay/v2). Modal 10 SOL,
maks 5 posisi terbuka, tiap buy maks 1% dari real reserve. Dinilai `net_pnl` (SOL).

## Strategi

Tiga mesin dalam satu bot, semua order diputuskan per batch (slot):

1. **Scalp (maks 2 terbuka, 0,01 SOL).** Masuk hanya pada koin berumur 2–12 slot
   yang arus beli bersihnya >= 15 SOL dari >= 6 pembeli berbeda, harga naik
   5%–150% dari harga create, masih >= 90% dari harga tertinggi sejauh ini,
   dan cadangan SOL real 1–60 SOL. Keluar di +50%, -5%, trailing 10% (aktif
   setelah +5%), atau umur 100 slot. Sekali keluar, tidak masuk lagi ke koin
   yang sama (cooldown 0 = sekali jalan).
2. **Runner (maks 3 terbuka, 0,5 SOL).** Masuk hanya pada koin berumur 100–500
   slot yang cadangan SOL realnya >= 40 SOL dan tumbuh >= 10 SOL dalam 50 slot
   terakhir. Keluar di +80%, -12%, trailing 25% (aktif setelah +50%), atau
   umur 5000 slot. Maks 1 runner per koin.
3. **Probe pacer (maks 2 probe berjalan, 0,01 SOL).** Membeli koin yang belum
   pernah kami sentuh supaya jumlah koin berbeda yang pernah terisi mengikuti
   target 40 koin secara merata sepanjang 6 jam. Probe dijual kembali oleh
   mesin probe-sell (bukan oleh mesin exit lengan). Ini yang mengejar minimum
   bar: round trip >= 0,01 SOL di >= 20 koin.

**EOW:** 21300 detik setelah event pertama, semua posisi ditutup dan tidak ada
entry baru. Semua exit memakai Mark-to-Bid: hasil jual AMM dikurangi fee kurva
1,25% dan biaya tx. Total eksposur dibatasi 1 SOL.

## Parameter

Semua parameter hidup di `DEFAULT_PARAMS` dalam `strategy.ts` dan bisa
di-override lewat `createStrategy({...})` untuk backtest. Nilai default:

| Grup | Nilai |
|---|---|
| Scalp signal | minAge 2, maxAge 12, minNetSol 15, minBuyers 6, minDevBuy 0, minRunup 0,05, maxRunup 1,5, nearHigh 0,9, minRqSol 1, maxRqSol 60 |
| Scalp sizing/exit | stakeSol 0,01, minBuySol 0,01, buySlipBps 10000, takeProfit 0,5, stopLoss 0,05, trail 0,1, trailArm 0,05, maxHold 100, cooldown 0, maxEntries 1, maxExposureSol 1 |
| Runner | runMinAge 100, runMaxAge 500, runMinRqSol 40, runMinRqGrowthSol 10, runStakeSol 0,5, runTakeProfit 0,8, runStopLoss 0,12, runTrail 0,25, runTrailArm 0,5, runMaxHold 5000, runMaxOpen 3 |
| Sleeve/pacer/EOW | scalpMaxOpen 2, targetCoins 40, paceSecs 21600, eowSecs 21300, paceProbeSol 0,01, maxProbes 2 |

## File

- `main.ts` — entrypoint tipis (`node /bot/main.ts` oleh grader).
- `strategy.ts` — seluruh logika strategi (fresh, dari spesifikasi prosa).
- `vendor/makefun-bot.ts` — shim SDK dari kit, disalin byte-per-byte, tidak diubah.
- `.makefun/owner.json` — wallet hadiah.

## Backtest lokal

Bot ini TIDAK dijalankan terhadap dataset di sini — backtest dilakukan oleh
koordinator dengan harness kit. Cara umum (dari kit): jalankan replay harness
terhadap dataset dev dengan `node main.ts` sebagai bot, lalu baca ringkasan
`net_pnl`, jumlah koin round trip, dan max drawdown dari output harness.

## Hasil backtest

Diukur koordinator 9 Des 2026 dengan port lokal harness kit (tools/sim.ts) pada dataset dev `src-calib` (identik dengan dataset kit ini, sha256 b661ceee…):

- net_pnl: **+0,332898 SOL** (fills 84, koin 40, round trip 42, menang 6, drawdown 0,0070, rejected 0, failed 0)
- Koin dengan round trip >= 0,01 SOL: **40 koin** (minimum bar 20 koin — lolos 2x lipat)
- Max drawdown: **0,0070 (0,7%)** (batas 50%)
- Tanpa failed tx: +0,332898 SOL; pada fee 2x: +0,290789 SOL (tetap positif)
- Determinisme: dua run backtest --trips byte-identik (action log sama persis)
- Stress (4 blok 6 jam): **4/4 positif** (+0,333 / +0,197 / +0,425 / +0,030)
- Stress (20x subsample 80% mint): median +0,334, p10 -0,025, p90 +0,339, kalah 4/20
- Sensitivitas runMinRqSol [34/40/46]: mean +0,201 / +0,328 / +0,348 — semua positif; default 40 dipakai (di bawah cliff 48, sesuai audit v1)
- Catatan jujur: atribusi 3 koin terbaik (ex3) negatif di semua blok (-0,032 / -0,226 / -0,372 / -0,333) — profit terkonsentrasi pada kemenangan besar runner, bukan satu koin beruntung (pemenang ada di tiap blok 6 jam). Ini profil payoff yang sama seperti build v1 yang sudah submit sebelumnya.

## Determinisme

Tidak ada `Date`, `Math.random`, `process.env`, atau network di `strategy.ts`
maupun `main.ts`. Urutan iterasi mengikuti urutan kemunculan di `Map`/`Set`.
Dua eksekusi atas input yang sama menghasilkan log action yang identik.

## Lisensi

MIT — lihat `LICENSE`.
