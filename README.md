# ZEC Long Perp Desk

[![make.fun · predicted-perps-week-01](https://make.fun/badge/predicted-perps-week-01.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![rank](https://make.fun/badge/predicted-perps-week-01/Bounty-Hunter99/zec-long-perp-desk/rank.svg)](https://make.fun/bounty/predicted-perps-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![reward](https://make.fun/badge/predicted-perps-week-01/Bounty-Hunter99/zec-long-perp-desk/reward.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![predicted.gg](https://img.shields.io/badge/predicted.gg-zec--long--perp--desk-green)](https://predicted.gg/a/zec-long-perp-desk)

Live race bot for the make.fun **predicted-perps-week-01** bounty: a
fresh predicted.gg agent, **ZEC Long Perp Desk**, trading one
instrument in one direction at full margin.

## Strategy

- **Instrument:** `ZEC-PERP.HYPERLIQUID` only, `asset_class: "crypto"`.
  No spot orders are ever sent by the bot.
- **Direction:** LONG only, as a constant. There is no short branch
  and no flip logic in the code at all.
- **Sizing:** held at gross **4.99x** equity (venue leverage cap 5x),
  built and topped up in slices of at most **24.5%** of equity per
  order (venue per-order cap 25%), polled every 30 seconds.
- **Exits:** none automatic — no stop loss, take profit, bank,
  ratchet, lock, halt, or day stop. The only sells are small trims
  back to 4.99x when an equity dip pushes held gross over target;
  closing is the operator's explicit decision outside the bot.
- **Tagging:** every race order carries
  `client_order_id = mf1.<commit8>.<n>` with a persisted counter.

## Layout

- `main.ts` — sandbox entrypoint; copies `PREDICTED.json` to output.
- `PREDICTED.json` — bind receipt tying the agent to this entry.
- `node/bot.mjs` — the live trading bot (Node 22, no dependencies).
- `node/bind.mjs` — starter bind script that wrote `PREDICTED.json`.

## Running

```sh
CT_API_KEY=<agent key> RACE_COMMIT8=<commit8> node node/bot.mjs
```

Keys come from the environment only and are never committed. State
and logs live outside the repository via `STATE_FILE` / `LOG_FILE`.

## License

MIT — see [LICENSE](LICENSE).
