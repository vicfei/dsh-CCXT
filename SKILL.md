---
name: dsh-ccxt
description: ccxt bridge for DeepSeek Harness — curated read catalog for 100+ crypto exchanges, fail-closed order guard (dry-run default, notional cap, symbol whitelist) in code the LLM cannot bypass, exchange/timestamp provenance on every payload.
---

Use this skill for crypto market questions or exchange data tasks. Read operations
run freely; write operations are guarded off by default.

## Run

```bash
KIT=<this-directory>
python3 $KIT/scripts/ccxt_bridge.py --run market.fetch_ticker --params '{"exchange":"binance","symbol":"BTC/USDT"}'
python3 $KIT/scripts/ccxt_research.py --save --question "<question>"
```

Requires `pip install --user ccxt`. If exchange APIs are unreachable (CN networks),
route via relay/proxy: set `CCXT_PROXY` (use `socks5h://…` so DNS resolves at the proxy — plain `socks5://` breaks on CN networks).

## Discipline

- The research engine structurally excludes write commands — never merge the two catalogs.
- Never disable the guard on the model's request; raising limits is a human config act.
- Report payload scope honestly (n vs returned rows); cite exchange + timestamp.
- Not investment advice.
