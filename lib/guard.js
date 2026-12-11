/**
 * lib/guard.js — the fail-closed trading guard, single source of truth for the
 * TS plugin surface (issue #3). Mirrors scripts/ccxt_bridge.py::guard() and is
 * held to the same adversarial test set (tests/test_guard.mjs):
 *
 *   1. Triple unlock: config.enableLive === true  AND  env CCXT_LIVE_TRADING=1
 *      AND non-empty CCXT_API_KEY/SECRET. Any missing piece ⇒ DRY-RUN block.
 *   2. Symbol whitelist: empty ⇒ block ALL (fail-closed, not allow-all).
 *   3. Notional cap (price × amount ≤ maxNotionalUsd, default 100).
 *   4. Numeric sanity: finite / positive / mandatory for limit orders —
 *      NaN comparisons are always false, so NaN prices bypass naive caps.
 *
 * The guard lives in code the model cannot edit; raising limits is a human
 * configuration act.
 */

export function resolveGuardConfig(overrides = {}) {
  return {
    enableLive: overrides.enableLive === true,
    maxNotionalUsd: Number.isFinite(+overrides.maxNotionalUsd) && +overrides.maxNotionalUsd > 0
      ? +overrides.maxNotionalUsd : 100,
    symbolWhitelist: Array.isArray(overrides.symbolWhitelist)
      ? overrides.symbolWhitelist.map((s) => String(s).trim().toUpperCase()).filter(Boolean)
      : [],
  };
}

export function guardForTrade(params, config) {
  const cfg = resolveGuardConfig(config);
  const env = process.env;
  const armed = cfg.enableLive === true
    && env.CCXT_LIVE_TRADING === "1"
    && !!env.CCXT_API_KEY && !!env.CCXT_API_SECRET;
  if (!armed) {
    return { ok: false,
      reason: "DRY-RUN（默认）：订单未发送。实盘需插件配置 enableLive + CCXT_LIVE_TRADING=1 + 密钥三重解锁" };
  }
  const symbol = String(params.symbol ?? "").trim().toUpperCase();
  if (!cfg.symbolWhitelist.includes(symbol)) {
    return { ok: false,
      reason: `护栏：${symbol || "(空)"} 不在白名单（symbolWhitelist${cfg.symbolWhitelist.length ? "" : "，当前为空=全拒"}）` };
  }
  if (params.price === undefined || params.price === null
      || params.amount === undefined || params.amount === null) {
    return { ok: false, reason: "护栏：限价单缺 price/amount（必填，不允许跳过名义额检查）" };
  }
  const price = Number(params.price), amount = Number(params.amount);
  if (!Number.isFinite(price) || !Number.isFinite(amount)) {
    return { ok: false, reason: "护栏：price/amount 非有限数值（NaN/inf 拒绝）" };
  }
  if (price <= 0 || amount <= 0) {
    return { ok: false, reason: `护栏：price/amount 必须为正（收到 ${price}/${amount}）` };
  }
  const notional = price * amount;
  if (!Number.isFinite(notional) || notional > cfg.maxNotionalUsd) {
    return { ok: false,
      reason: `护栏：名义额 ${notional.toFixed(0)} 超上限 ${cfg.maxNotionalUsd.toFixed(0)}（maxNotionalUsd）` };
  }
  return { ok: true, reason: "armed" };
}

/** Trade tool visibility: invisible in the toolset unless the human flips the env. */
export function tradeToolEnabled() {
  return process.env.CCXT_ENABLE_TRADE_TOOL === "1";
}
