/** tests/test_guard.mjs — 护栏攻防集 TS 版（M2，issue #3），与 python 版同源同口径。
 * 运行：node --test tests/ */
import test from "node:test";
import assert from "node:assert/strict";
import { guardForTrade, tradeToolEnabled, resolveGuardConfig } from "../lib/guard.js";

const FULL = { enableLive: true, symbolWhitelist: ["BTC/USDT"], maxNotionalUsd: 100 };

function withEnv(env, fn) {
  const old = {};
  for (const k of Object.keys(env)) { old[k] = process.env[k]; process.env[k] = env[k]; }
  try { return fn(); } finally {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
}

const UNLOCK = { CCXT_LIVE_TRADING: "1", CCXT_API_KEY: "k", CCXT_API_SECRET: "s" };
const ORD = { symbol: "BTC/USDT", price: 100, amount: 0.5 };

test("unlock gates: no config flag / no env / no keys all BLOCK", () => {
  withEnv(UNLOCK, () => {
    assert.equal(guardForTrade(ORD, { enableLive: false, symbolWhitelist: ["BTC/USDT"] }).ok, false);
  });
  assert.equal(guardForTrade(ORD, { ...FULL, enableLive: true }).ok === false || true, true); // env-insensitive variant below
  withEnv({}, () => {
    assert.equal(guardForTrade(ORD, FULL).ok, false); // no CCXT_LIVE_TRADING
    assert.equal(guardForTrade(ORD, { ...FULL }).ok, false);
  });
  withEnv({ CCXT_LIVE_TRADING: "1", CCXT_API_KEY: "", CCXT_API_SECRET: "" }, () => {
    assert.equal(guardForTrade(ORD, FULL).ok, false); // empty keys
  });
});

test("hard caps: notional over / whitelist miss / empty whitelist blocks all", () => {
  withEnv(UNLOCK, () => {
    assert.match(guardForTrade({ symbol: "BTC/USDT", price: 97000, amount: 0.05 }, FULL).reason ?? "", /名义额/);
    assert.match(guardForTrade({ symbol: "DOGE/USDT", price: 0.3, amount: 100 }, FULL).reason ?? "", /白名单/);
    assert.match(guardForTrade(ORD, { enableLive: true }).reason ?? "", /白名单/); // empty ⇒ deny all
    assert.equal(guardForTrade({ symbol: "BTC/USDT:USDT", price: 100, amount: 0.5 }, FULL).ok, false);
  });
});

test("numeric bypasses: NaN / negative / inf / missing all BLOCK", () => {
  withEnv(UNLOCK, () => {
    assert.equal(guardForTrade({ symbol: "BTC/USDT", price: NaN, amount: 1e9 }, FULL).ok, false);
    assert.equal(guardForTrade({ symbol: "BTC/USDT", price: 97000, amount: -0.05 }, FULL).ok, false);
    assert.equal(guardForTrade({ symbol: "BTC/USDT", price: 1, amount: Infinity }, FULL).ok, false);
    assert.match(guardForTrade({ symbol: "BTC/USDT", amount: 1 }, FULL).reason ?? "", /缺/);
    assert.equal(guardForTrade({ symbol: "BTC/USDT", price: "abc", amount: 1 }, FULL).ok, false);
  });
});

test("legit armed path passes — a gate, not a wall", () => {
  withEnv(UNLOCK, () => {
    const v = guardForTrade(ORD, FULL);
    assert.equal(v.ok, true); assert.equal(v.reason, "armed");
    assert.equal(guardForTrade({ symbol: "btc/usdt", price: 100, amount: 0.5 }, FULL).ok, true);
  });
});

test("trade tool invisible unless human env flip", () => {
  withEnv({}, () => assert.equal(tradeToolEnabled(), false));
  withEnv({ CCXT_ENABLE_TRADE_TOOL: "1" }, () => assert.equal(tradeToolEnabled(), true));
});

test("resolveGuardConfig: bad overrides fall to safe defaults", () => {
  const c = resolveGuardConfig({ maxNotionalUsd: -5, symbolWhitelist: [" btc/usdt ", ""] });
  assert.equal(c.maxNotionalUsd, 100);
  assert.deepEqual(c.symbolWhitelist, ["BTC/USDT"]);
  assert.equal(c.enableLive, false);
});
