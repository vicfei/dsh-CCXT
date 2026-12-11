# Changelog

## 0.1.0 (2026-12-11)

First substantive release — the native cordis plugin.

- **M0.5**: live four-stage guard gauntlet on the README first screen; `--live`
  flag actually wired into argparse (the documented unlock path was previously
  unparseable); `socks5h://` proxy note for CN networks.
- **M1**: guard hardened — empty whitelist now blocks all (fail-closed as
  documented, previously allowed everything), negative/NaN/inf/missing
  price-amount bypasses all rejected; 19-case python adversarial suite (all
  green); full-range OHLCV with honest coverage stats; 5-exchange public
  matrix; CI (python 3.11/3.12 + node 20/22); ccxt pinned 4.5.92.
- **M2**: native TypeScript cordis plugin — `ccxt_market` (curated read
  catalog with provenance), `ccxt_research` (deterministic cross-exchange
  digest: spread bps, funding-if-available, reference full-range stats),
  `ccxt_trade_guarded` (triple unlock + notional cap + whitelist; the tool is
  invisible unless a human exports `CCXT_ENABLE_TRADE_TOOL=1`). 6-case TS
  guard suite mirrors the python adversarial set. Python bridge retained as
  the standalone CLI.

Not investment advice. Live trading guarded off by default.
