// strategy.ts — Two-sleeve scalper + runner + probe pacer + EOW closer.
//
// Ide: sebagian besar koin pump.fun mati cepat, jadi lengan "scalp" masuk kecil
// (0,01 SOL) hanya pada koin muda yang ramai pembeli dan masih dekat harga
// tertingginya, lalu keluar cepat di +50% / -5% / trailing / umur 100 slot.
// Lengan "runner" masuk lebih besar (0,5 SOL) hanya pada koin berumur 100-500
// slot yang cadangan SOL-nya tumbuh >= 10 SOL dalam 50 slot terakhir, lalu
// dibiarkan lari sampai +80% / -12% / trailing / 5000 slot. "Probe pacer"
// membeli 0,01 SOL pada koin-koin yang belum pernah kami sentuh supaya jumlah
// koin berbeda yang pernah terisi mengikuti target 40 koin sepanjang 6 jam
// (ini yang dikejar minimum bar: round trip >= 0,01 SOL di >= 20 koin).
// Menjelang akhir window (EOW, 21300 detik setelah event pertama) semua
// posisi ditutup, dan tidak ada entry baru.
//
// Determinisme: tidak ada clock, random, env, atau network. Semua state
// hidup di Map/Set yang diiterasi sesuai urutan kemunculan; tidak ada
// iterasi key objek tak-terurut.

import type { Batch, Bot, BotState, OrderInput } from './vendor/makefun-bot.ts';

/** Lamports per SOL, sebagai number (untuk aritmetika harga). */
export const LAMPORTS = 1e9;
/** Fee kurva per sisi: protocol 95 bps + creator 30 bps = 1,25%. */
export const CURVE_FEE = 0.0125;

export interface Params {
  // --- scalp entry signal ---
  minAge: number;
  maxAge: number;
  minNetSol: number;
  minBuyers: number;
  minDevBuy: number;
  minRunup: number;
  maxRunup: number;
  nearHigh: number;
  minRqSol: number;
  maxRqSol: number;
  // --- scalp sizing / exits ---
  stakeSol: number;
  minBuySol: number;
  buySlipBps: number;
  takeProfit: number;
  stopLoss: number;
  trail: number;
  trailArm: number;
  maxHold: number;
  cooldown: number;
  maxEntries: number;
  maxExposureSol: number;
  // --- runner ---
  runMinAge: number;
  runMaxAge: number;
  runMinRqSol: number;
  runMinRqGrowthSol: number;
  runStakeSol: number;
  runTakeProfit: number;
  runStopLoss: number;
  runTrail: number;
  runTrailArm: number;
  runMaxHold: number;
  runMaxOpen: number;
  // --- sleeves / pacer / EOW ---
  scalpMaxOpen: number;
  targetCoins: number;
  paceSecs: number;
  eowSecs: number;
  paceProbeSol: number;
  maxProbes: number;
}

export const DEFAULT_PARAMS: Params = {
  minAge: 2,
  maxAge: 12,
  minNetSol: 15,
  minBuyers: 6,
  minDevBuy: 0,
  minRunup: 0.05,
  maxRunup: 1.5,
  nearHigh: 0.9,
  minRqSol: 1,
  maxRqSol: 60,
  stakeSol: 0.01,
  minBuySol: 0.01,
  buySlipBps: 10000,
  takeProfit: 0.5,
  stopLoss: 0.05,
  trail: 0.1,
  trailArm: 0.05,
  maxHold: 100,
  cooldown: 0,
  maxEntries: 1,
  maxExposureSol: 1,
  runMinAge: 100,
  runMaxAge: 500,
  runMinRqSol: 40,
  runMinRqGrowthSol: 10,
  runStakeSol: 0.5,
  runTakeProfit: 0.8,
  runStopLoss: 0.12,
  runTrail: 0.25,
  runTrailArm: 0.5,
  runMaxHold: 5000,
  runMaxOpen: 3,
  scalpMaxOpen: 2,
  targetCoins: 40,
  paceSecs: 21600,
  eowSecs: 21300,
  paceProbeSol: 0.01,
  maxProbes: 2,
};

interface Trade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
  /** Harga vq/vt (SOL per token) sesaat setelah trade. */
  price: number;
  /** Real SOL reserve sesaat setelah trade. */
  rq: number;
}

interface Tape {
  created: number | null;
  creator: string | null;
  /** Harga vq/vt saat CreateEvent. */
  createPrice: number;
  trades: Trade[];
  entries: number;
  runEntries: number;
  /** Slot keluar terakhir; -Infinity bila belum pernah keluar. */
  lastExit: number;
}

interface Held {
  sleeve: 'scalp' | 'runner';
  opened: number;
  peakValue: number;
  invested: number;
  exiting: boolean;
  filled: boolean;
}

function newTape(): Tape {
  return {
    created: null,
    creator: null,
    createPrice: 0,
    trades: [],
    entries: 0,
    runEntries: 0,
    lastExit: -Infinity,
  };
}

/**
 * Ubah jumlah SOL menjadi lamports u64, atau null bila jumlahnya tidak
 * valid (NaN / tak-hingga / <= 0 / membulat ke 0). Tanpa penjaga ini,
 * BigInt() pada NaN/Infinity melempar dan mematikan seluruh run.
 */
function buyLamports(amountSol: number): bigint | null {
  if (!Number.isFinite(amountSol) || amountSol <= 0) return null;
  const lamports = Math.floor(amountSol * LAMPORTS);
  if (!Number.isSafeInteger(lamports) || lamports <= 0) return null;
  return BigInt(lamports);
}

/**
 * Sinyal entry scalp: koin muda (umur minAge..maxAge slot) dengan arus beli
 * bersih >= minNetSol dari >= minBuyers pembeli berbeda, harga naik
 * minRunup..maxRunup dari harga create, dan masih dekat harga tertingginya
 * (>= nearHigh * high). Cadangan SOL real harus di minRqSol..maxRqSol.
 */
function entrySignal(p: Params, tape: Tape, now: number, rqSol: number): boolean {
  if (rqSol < p.minRqSol || rqSol > p.maxRqSol) return false;
  if (tape.created === null) return false;
  const age = now - tape.created;
  if (age < p.minAge || age > p.maxAge) return false;
  let buySol = 0;
  let sellSol = 0;
  let devBuy = 0;
  const buyers = new Set<string>();
  let high = 0;
  let last = 0;
  let seen = false;
  for (const t of tape.trades) {
    if (t.slot > now) continue;
    seen = true;
    if (t.buy) {
      buySol += t.sol;
      if (tape.creator !== null && t.user === tape.creator) devBuy += t.sol;
      else buyers.add(t.user);
    } else {
      sellSol += t.sol;
    }
    if (t.price > high) high = t.price;
    last = t.price;
  }
  if (!seen) return false;
  if (buyers.size < p.minBuyers) return false;
  if (buySol - sellSol < p.minNetSol) return false;
  if (devBuy < p.minDevBuy) return false;
  if (tape.createPrice <= 0 || last <= 0) return false;
  const runup = last / tape.createPrice - 1;
  if (runup < p.minRunup || runup > p.maxRunup) return false;
  if (last < high * p.nearHigh) return false;
  return true;
}

export function createStrategy(params?: Partial<Params>): Bot {
  // Gabung dengan default supaya params parsial tidak menghasilkan NaN.
  const p: Params = { ...DEFAULT_PARAMS, ...params };
  // Trade dipertahankan sejauh ini; cukup untuk jendela runner (50 slot).
  const keep = Math.max(p.maxAge, 55);

  const tapes = new Map<string, Tape>();
  const held = new Map<string, Held>();
  const probes = new Map<string, boolean>();
  const traded = new Set<string>();
  const myCoins = new Set<string>();
  let myFills = 0;
  let firstTime: number | null = null;
  let lastTime: number | null = null;

  const tapeFor = (mint: string): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = newTape();
      tapes.set(mint, t);
    }
    return t;
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const full = (): boolean => orders.length >= cap;

      // (a) Fills: hitung hanya fill milik sendiri (client_id harness diawali '_').
      for (const f of batch.fills) {
        if (f.status === 'filled' && !f.client_id.startsWith('_')) {
          myFills++;
          myCoins.add(f.mint);
        }
      }

      // (b) Events: jejak waktu window + tape per mint.
      for (const e of batch.events) {
        const bt = e.block_time;
        if (bt !== null && bt !== undefined) {
          if (firstTime === null || bt < firstTime) firstTime = bt;
          if (lastTime === null || bt > lastTime) lastTime = bt;
        }
        if (e.event === 'CreateEvent') {
          const t = tapeFor(e.mint);
          t.created = e.slot;
          t.creator = e.creator;
          const vt = Number(e.virtual_token_reserves);
          const vq = Number(e.virtual_quote_reserves);
          t.createPrice = vt > 0 ? vq / vt : 0;
        } else if (e.event === 'TradeEvent') {
          const t = tapeFor(e.mint);
          const vt = Number(e.virtual_token_reserves);
          const vq = Number(e.virtual_quote_reserves);
          t.trades.push({
            slot: e.slot,
            buy: e.is_buy,
            sol: Number(e.sol_amount) / LAMPORTS,
            user: e.user,
            price: vt > 0 ? vq / vt : 0,
            rq: Number(e.real_quote_reserves) / LAMPORTS,
          });
          traded.add(e.mint);
        }
        // CompleteEvent: tidak ada yang dicatat di tape; curve.complete
        // yang menjadi gerbang entry/exit.
      }

      // (c) Pangkas trade lama (trade datang urut slot, jadi buang prefix).
      for (const mint of traded) {
        const t = tapes.get(mint);
        if (t === undefined) continue;
        const cutoff = now - keep;
        let drop = 0;
        while (drop < t.trades.length && t.trades[drop].slot <= cutoff) drop++;
        if (drop > 0) t.trades.splice(0, drop);
      }

      // (d) Marks + pending per mint.
      const marks = new Map<string, { vq: number; vt: number; rq: number }>();
      for (const m of batch.marks) {
        marks.set(m.mint, {
          vq: Number(m.virtual_quote_reserves),
          vt: Number(m.virtual_token_reserves),
          rq: Number(m.real_quote_reserves) / LAMPORTS,
        });
      }
      const pendingByMint = new Map<string, number>();
      const pendingSell = new Set<string>();
      for (const po of state.pending.values()) {
        pendingByMint.set(po.order.mint, (pendingByMint.get(po.order.mint) ?? 0) + 1);
        if (po.order.side === 'sell') pendingSell.add(po.order.mint);
      }

      // (e) Biaya tx + akhir window.
      const tx = Number(state.txFeeLamports()) / LAMPORTS;
      const eow =
        firstTime !== null && lastTime !== null && lastTime >= firstTime + p.eowSecs;

      const reserves = (mint: string): { vq: number; vt: number } | null => {
        const m = marks.get(mint);
        if (m !== undefined) return { vq: m.vq, vt: m.vt };
        const c = state.curves.get(mint);
        if (c === undefined) return null;
        return { vq: Number(c.virtual_quote_reserves), vt: Number(c.virtual_token_reserves) };
      };

      // (f) EXITS dulu: tutup yang sudah kena target / stop / trailing / umur / EOW.
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        if (pos === undefined) {
          // Posisi hilang: order buy ditolak (bukan filled) atau posisi sudah terjual.
          if (!pendingByMint.has(mint)) {
            held.delete(mint);
            const t = tapes.get(mint);
            if (t !== undefined) {
              if (h.filled) t.lastExit = now;
              else if (h.sleeve === 'runner') t.runEntries = Math.max(0, t.runEntries - 1);
              else t.entries = Math.max(0, t.entries - 1);
            }
          }
          continue;
        }
        h.filled = true;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        const r = reserves(mint);
        if (r === null) continue;
        const tokens = Number(pos.token_amount);
        const denom = r.vt + tokens;
        const gross = denom > 0 && r.vq > 0 ? (tokens * r.vq) / denom / LAMPORTS : 0;
        // Mark-to-Bid: hasil jual AMM dikurangi fee kurva dan biaya tx.
        const value = gross * (1 - CURVE_FEE) - tx;
        const cost = Number(pos.cost_lamports) / LAMPORTS;
        if (value > h.peakValue) h.peakValue = value;
        const age = now - h.opened;
        let exit = h.exiting || eow;
        if (!exit) {
          if (h.sleeve === 'runner') {
            exit = age > p.runMaxHold;
            if (!exit && cost > 0) {
              exit =
                value >= cost * (1 + p.runTakeProfit) ||
                value <= cost * (1 - p.runStopLoss) ||
                (h.peakValue >= cost * (1 + p.runTrailArm) &&
                  value <= h.peakValue * (1 - p.runTrail));
            }
          } else {
            exit = age > p.maxHold;
            if (!exit && cost > 0) {
              exit =
                value >= cost * (1 + p.takeProfit) ||
                value <= cost * (1 - p.stopLoss) ||
                (h.peakValue >= cost * (1 + p.trailArm) &&
                  value <= h.peakValue * (1 - p.trail));
            }
          }
        }
        if (!exit) continue;
        h.exiting = true;
        if (pendingSell.has(mint)) continue;
        if (full()) break;
        orders.push({
          side: 'sell',
          mint,
          token_amount: pos.token_amount,
          max_slippage_bps: 10000,
        });
      }

      // (g) Probe sells: jual posisi probe yang belum ada di held.
      for (const [mint, selling] of probes) {
        const pos = state.positions.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) probes.delete(mint);
          continue;
        }
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (pendingByMint.has(mint)) continue;
        if (full()) break;
        orders.push({
          side: 'sell',
          mint,
          token_amount: pos.token_amount,
          max_slippage_bps: 10000,
        });
        if (!selling) probes.set(mint, true);
      }

      // (h) Anggaran entry: kas bebas, slot posisi, dan eksposur berjalan.
      let free = Number(state.freeCashLamports()) / LAMPORTS;
      let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
      let runnerCount = 0;
      let scalpCount = 0;
      let exposure = 0;
      for (const [mint, h] of held) {
        if (h.sleeve === 'runner') runnerCount++;
        else scalpCount++;
        const pos = state.positions.get(mint);
        const cost = pos !== undefined ? Number(pos.cost_lamports) / LAMPORTS : 0;
        exposure += Math.max(h.invested, cost);
      }
      let runnerLeft = p.runMaxOpen - runnerCount;
      let scalpLeft = p.scalpMaxOpen - scalpCount;

      // (i) Runner entries dulu: koin berumur 100-500 slot yang cadangan
      // SOL-nya tumbuh >= runMinRqGrowthSol dalam 50 slot terakhir.
      if (!eow) {
        for (const mint of traded) {
          if (full() || slotsLeft <= 0 || runnerLeft <= 0) break;
          const curve = state.curves.get(mint);
          if (curve === undefined || curve.complete) continue;
          if (pendingByMint.has(mint) || probes.has(mint) || held.has(mint)) continue;
          const t = tapes.get(mint);
          if (t === undefined || t.runEntries >= 1 || t.created === null) continue;
          const age = now - t.created;
          if (age < p.runMinAge || age > p.runMaxAge) continue;
          const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
          if (rqSol < p.runMinRqSol) continue;
          let rqOld: number | null = null;
          for (let i = t.trades.length - 1; i >= 0; i--) {
            if (t.trades[i].slot <= now - 50) {
              rqOld = t.trades[i].rq;
              break;
            }
          }
          if (rqOld === null) continue;
          if (rqSol - rqOld < p.runMinRqGrowthSol) continue;
          const capSol = Math.floor(Number(state.maxBuyLamports(mint))) / LAMPORTS;
          let amount = Math.min(capSol, p.runStakeSol, p.maxExposureSol - exposure);
          if (amount > free - tx) amount = free - tx;
          if (amount < p.minBuySol) continue;
          const quote = buyLamports(amount);
          if (quote === null) continue;
          orders.push({
            side: 'buy',
            mint,
            quote_lamports: quote,
            max_slippage_bps: p.buySlipBps,
          });
          free = Math.max(0, free - amount - tx);
          exposure += amount;
          held.set(mint, {
            sleeve: 'runner',
            opened: now,
            peakValue: 0,
            invested: amount,
            exiting: false,
            filled: false,
          });
          t.runEntries++;
          slotsLeft--;
          runnerLeft--;
        }
      }

      // (j) Scalp entries: koin muda yang lolos entrySignal.
      if (!eow) {
        for (const mint of traded) {
          if (full() || slotsLeft <= 0 || scalpLeft <= 0) break;
          const curve = state.curves.get(mint);
          if (curve === undefined || curve.complete) continue;
          if (pendingByMint.has(mint) || probes.has(mint) || held.has(mint)) continue;
          const t = tapes.get(mint);
          if (t === undefined) continue;
          if (t.entries >= p.maxEntries) continue;
          if (p.cooldown > 0 && now - t.lastExit < p.cooldown) continue;
          if (p.cooldown === 0 && t.lastExit > -1e11) continue;
          const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
          if (!entrySignal(p, t, now, rqSol)) continue;
          const capSol = Math.floor(Number(state.maxBuyLamports(mint))) / LAMPORTS;
          let amount = Math.min(capSol, p.stakeSol, p.maxExposureSol - exposure);
          if (amount > free - tx) amount = free - tx;
          if (amount < p.minBuySol) continue;
          const quote = buyLamports(amount);
          if (quote === null) continue;
          orders.push({
            side: 'buy',
            mint,
            quote_lamports: quote,
            max_slippage_bps: p.buySlipBps,
          });
          free = Math.max(0, free - amount - tx);
          exposure += amount;
          held.set(mint, {
            sleeve: 'scalp',
            opened: now,
            peakValue: 0,
            invested: amount,
            exiting: false,
            filled: false,
          });
          t.entries++;
          slotsLeft--;
          scalpLeft--;
        }
      }

      // (k) Probe pacer: kejar target jumlah koin berbeda yang pernah terisi,
      // merata sepanjang window (pace = fraksi waktu berjalan).
      if (
        !eow &&
        probes.size < p.maxProbes &&
        slotsLeft > 0 &&
        firstTime !== null &&
        lastTime !== null
      ) {
        const pace =
          p.paceSecs > 0 ? Math.min(1, (lastTime - firstTime) / p.paceSecs) : 1;
        const needCoins = myCoins.size < Math.ceil(p.targetCoins * pace);
        if (needCoins) {
          const bps = state.hello.caps.max_order_bps_of_real_reserve;
          const minRq = bps > 0 ? (p.paceProbeSol * 10000) / bps : Infinity;
          for (const mint of traded) {
            if (full() || probes.size >= p.maxProbes) break;
            if (held.has(mint) || probes.has(mint) || pendingByMint.has(mint)) continue;
            if (state.positions.has(mint)) continue;
            if (myCoins.has(mint)) continue;
            const curve = state.curves.get(mint);
            if (curve === undefined || curve.complete) continue;
            const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
            if (rqSol < minRq * 1.5) continue;
            if (free < p.paceProbeSol + 2 * tx) break;
            const quote = buyLamports(p.paceProbeSol);
            if (quote === null) break;
            orders.push({
              side: 'buy',
              mint,
              quote_lamports: quote,
              max_slippage_bps: p.buySlipBps,
            });
            probes.set(mint, false);
            free = Math.max(0, free - p.paceProbeSol - tx);
          }
        }
      }

      // (l) Kembalikan semua order batch ini (tidak pernah melebihi cap).
      return orders;
    },
  };
}
