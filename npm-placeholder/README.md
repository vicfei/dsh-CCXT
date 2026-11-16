# dsh-CCXT

> 100+ crypto exchanges as DeepSeek Harness tools — **fail-closed by design**:
> market data flows freely through a curated read catalog; orders stay locked
> behind triple-arming, notional caps and a symbol whitelist, enforced in bridge
> code the LLM cannot bypass.
>
> Built on [ccxt](https://github.com/ccxt/ccxt) (44.9k★, MIT); independent
> community bridge, not affiliated.

**Status: name reserved — first release in development.**

Engine and docs: https://github.com/vicfei/dsh-CCXT

- Read catalog: ticker / OHLCV / order book / markets / trades, any exchange
- Guarded writes: dry-run default; live needs `--live` + env + keys
- Research engine with provenance (exchange + timestamp on every payload)
- Not investment advice.

---

**发布记录**：2026-11-17 owner 手动 `npm publish` 成功，latest=0.0.1，官方+镜像双验证。0.0.0-stage 为 npm staged-publishing 工件。
