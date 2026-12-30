// ZEC Long Perp Desk — live race bot for predicted-perps-week-01.
//
// One instrument, one direction, full margin: ZEC-PERP.HYPERLIQUID
// LONG only, held at gross 4.99x equity (the venue leverage cap is
// 5x). There is no short branch and no flip logic in this file at
// all — direction is a constant, not a signal. Orders are sliced at
// most 24.5% of equity each (venue per-order cap is 25%), so the
// position builds in about twenty slices and then tops itself back
// up whenever price drift moves held gross away from target.
//
// No automatic exit of any kind: no stop loss, no take profit, no
// bank, no ratchet, no lock, no halt, no day stop, no auto-reopen.
// The only sells this bot ever sends are small trims that bring an
// over-target position (gross above 4.99x after an equity dip) back
// to target; it never sells the position down to flat. Closing or
// taking profit is the operator's explicit decision, made outside
// this bot.
//
// Perpetuals only: every race order is ZEC-PERP.HYPERLIQUID with
// asset_class "crypto". No spot order is ever sent by this bot (the
// one resting BTC-USD bind order lives in PREDICTED.json and never
// fills). Every race order is tagged client_order_id =
// mf1.<commit8>.<n>; the counter is persisted to STATE_FILE before
// each order is sent, so a restart can never reuse an order id.
//
// Environment (never commit keys):
//   CT_API_KEY          predicted.gg agent API key (required)
//   RACE_COMMIT8        first 8 hex chars of the submitted commit
//   PREDICTED_API_URL   API base, default https://api.predicted.gg
//   STATE_FILE          persisted state path
//   LOG_FILE            JSON-lines log path
//   POLL_SEC            seconds between cycles, default 30

import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const SYMBOL = 'ZEC-PERP.HYPERLIQUID';
const DIRECTION = 1; // LONG only, forever. No short code exists here.
const GROSS_TARGET = 4.99;
const SLICE_FRAC = 0.245;
const MIN_TRADE_USD = 250;
// Race window ends 2027-01-02T23:48:00Z; keep cycling a little past
// it so the final position state is logged, then stop.
const RACE_END = Date.parse('2027-01-02T23:48:00Z');

const baseUrl = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const apiKey = process.env.CT_API_KEY || process.env.PREDICTED_API_KEY || '';
const commit8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
const stateFile = process.env.STATE_FILE || './zec-long-perp-state.json';
const logFile = process.env.LOG_FILE || './zec-long-perp-log.jsonl';
const pollSec = Math.max(30, Number(process.env.POLL_SEC || '30'));

if (!apiKey) throw new Error('CT_API_KEY is required');
if (!/^[0-9a-f]{8}$/.test(commit8)) throw new Error('RACE_COMMIT8 must be 8 hex chars');

function loadState() {
  if (existsSync(stateFile)) {
    try { return JSON.parse(readFileSync(stateFile, 'utf8')); } catch { /* fall through */ }
  }
  return { seq: 0, ordersPlaced: 0, startEquity: null, day: null, dayStartEquity: null };
}

const state = loadState();

function saveState() {
  writeFileSync(stateFile, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
}

function log(event, fields = {}) {
  const row = { at: new Date().toISOString(), event, ...fields };
  try { appendFileSync(logFile, JSON.stringify(row) + '\n'); } catch { /* best-effort */ }
  console.log(JSON.stringify(row));
}

async function api(path, init = {}) {
  const res = await fetch(baseUrl + path, {
    ...init,
    signal: AbortSignal.timeout(25000),
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* keep null */ }
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return data;
}

// Kraken public OHLC last close, used only as a mark fallback when
// the account holds no position yet (so no mark_price is reported).
async function fetchMarkFallback() {
  const url = 'https://api.kraken.com/0/public/OHLC?pair=ZECUSD&interval=15';
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`kraken HTTP ${res.status}`);
  const data = await res.json();
  if (data.error && data.error.length) throw new Error(`kraken ${data.error.join(',')}`);
  const rows = Object.values(data.result || {}).find((v) => Array.isArray(v));
  if (!rows || !rows.length) throw new Error('kraken candles unavailable');
  const price = Number(rows[rows.length - 1][4]);
  if (!(price > 0)) throw new Error('kraken price unavailable');
  return price;
}

async function placeOrder(side, notionalUsd, mark) {
  const qty = Math.floor((notionalUsd / mark) * 100) / 100;
  if (!(qty > 0)) return null;
  state.seq += 1;
  state.ordersPlaced += 1;
  saveState();
  const clientOrderId = `mf1.${commit8}.${state.seq}`;
  try {
    const data = await api('/v1/orders', {
      method: 'POST',
      body: JSON.stringify({
        client_order_id: clientOrderId,
        symbol: SYMBOL,
        asset_class: 'crypto',
        side,
        type: 'market',
        time_in_force: 'day',
        qty: String(qty),
      }),
    });
    const order = data.order || data;
    log('order', {
      client_order_id: clientOrderId,
      side,
      notional: notionalUsd.toFixed(2),
      status: order.status || 'accepted',
      filled_qty: order.filled_qty ?? 0,
    });
    return order;
  } catch (err) {
    log('order_error', { client_order_id: clientOrderId, side, message: String(err.message).slice(0, 300) });
    return null;
  }
}

async function cycle() {
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const [account, posList] = await Promise.all([
    api('/v1/account'),
    api('/v1/positions'),
  ]);
  const equity = Number(account.equity ?? account.cash ?? 0);
  if (!(equity > 0)) throw new Error('equity unavailable');
  const positions = posList.items || posList.positions || posList.data || [];
  const pos = (Array.isArray(positions) ? positions : []).find((p) => p.symbol === SYMBOL);
  const qty = Number(pos?.qty ?? 0);
  let mark = Number(pos?.mark_price ?? pos?.mark ?? 0);
  if (!(mark > 0)) mark = await fetchMarkFallback();

  if (state.startEquity === null) state.startEquity = equity;
  if (state.day !== today) {
    if (state.day !== null && state.dayStartEquity > 0) {
      log('day_closed', { day: state.day, day_return: equity / state.dayStartEquity - 1, equity });
    }
    state.day = today;
    state.dayStartEquity = equity;
    log('day_opened', { day: today, day_start_equity: equity });
  }
  saveState();

  const targetNotional = DIRECTION * GROSS_TARGET * equity;
  const currentNotional = qty * mark;
  const delta = targetNotional - currentNotional;
  log('cycle', {
    day: today,
    equity,
    qty,
    mark,
    gross_held_frac: Math.abs(currentNotional) / equity,
    gross_target_frac: GROSS_TARGET,
    day_return: state.dayStartEquity > 0 ? equity / state.dayStartEquity - 1 : 0,
    direction: DIRECTION,
  });

  if (Math.abs(delta) < MIN_TRADE_USD) return;
  // delta > 0: buy slices building the long toward full margin.
  // delta < 0: only a trim back to 4.99x when equity dipped; the
  // target is still a full-margin long, never flat, never short.
  const side = delta > 0 ? 'buy' : 'sell';
  const slice = Math.min(Math.abs(delta), SLICE_FRAC * equity);
  await placeOrder(side, slice, mark);
}

log('bot_start', { symbol: SYMBOL, direction: DIRECTION, gross_target: GROSS_TARGET, poll_sec: pollSec });
for (;;) {
  try {
    await cycle();
  } catch (err) {
    log('cycle_error', { message: String(err.message).slice(0, 300) });
  }
  if (Date.now() > RACE_END + 30 * 60 * 1000) break;
  await new Promise((r) => setTimeout(r, pollSec * 1000));
}
log('bot_end', {});
