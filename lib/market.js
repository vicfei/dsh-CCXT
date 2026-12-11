/**
 * lib/market.js — market-data helpers for the ccxt tools: exchange factory with
 * proxy support, full-range paginated OHLCV with honest coverage stats, and
 * the cross-exchange digest used by ccxt_research. Deterministic only —
 * numbers from code, the agent interprets.
 */
import ccxt from "ccxt";

export function makeExchange(name, overrides = {}) {
  const ex = new ccxt[name]({
    enableRateLimit: true,
    timeout: 25_000,
    ...overrides,
  });
  const proxy = process.env.CCXT_PROXY || process.env.CCXT_HTTP_PROXY;
  if (proxy) ex.proxy = proxy; // https/http proxy URL; socks needs an httpsAgent (roadmap)
  return ex;
}

export function tsToDate(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Full-range OHLCV: paginate `days` back, dedup by timestamp, summarize honestly. */
export async function fullRangeOhlcv(ex, symbol, timeframe = "1d", days = 30) {
  const msDay = 86_400_000;
  const now = Date.now();
  let cursor = now - days * msDay;
  const rows = [];
  for (let hops = 0; cursor < now && hops < 40; hops++) {
    const batch = await ex.fetch_ohlcv(symbol, timeframe, cursor, 1000);
    if (!batch || !batch.length) break;
    rows.push(...batch);
    cursor = batch[batch.length - 1][0] + 1;
    if (batch.length < 1000) break;
  }
  const dedup = new Map(rows.map((r) => [r[0], r]));
  const ordered = [...dedup.values()].sort((a, b) => a[0] - b[0]);
  const closes = ordered.map((r) => r[4]).filter((v) => v != null);
  const tfMs = (ex.parse_timeframe ? ex.parse_timeframe(timeframe) : 86400) * 1000;
  const expected = Math.floor((days * msDay) / tfMs);
  const q = (p) => {
    if (!closes.length) return null;
    const s = [...closes].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
  };
  return {
    range_days_requested: days,
    n: ordered.length,
    coverage: expected ? Number((ordered.length / expected).toFixed(3)) : null,
    first: ordered[0] ? [tsToDate(ordered[0][0]), ...ordered[0].slice(1)] : null,
    last: ordered[ordered.length - 1] ? [tsToDate(ordered[ordered.length - 1][0]), ...ordered[ordered.length - 1].slice(1)] : null,
    close_stats: closes.length ? { min: q(0), p25: q(0.25), median: q(0.5), p75: q(0.75), max: q(1) } : null,
    first_to_last_return: closes.length >= 2 ? Number((closes[closes.length - 1] / closes[0] - 1).toFixed(4)) : null,
    note: "全区间模式；coverage<1 表示交易所缺口或窗口未满，结论须据此打折",
  };
}

/** Cross-exchange digest: tickers + spread + funding-if-available + reference stats. */
export async function crossExchangeDigest(symbol, exchangeNames, refExchange, days) {
  const results = await Promise.allSettled(exchangeNames.map(async (n) => {
    const ex = makeExchange(n);
    const t = await ex.fetch_ticker(symbol);
    return { exchange: n, last: t.last, bid: t.bid, ask: t.ask, timestamp: t.timestamp };
  }));
  const tickers = results.filter((r) => r.status === "fulfilled" && r.value.last != null)
    .map((r) => r.value);
  const failures = results.filter((r) => r.status === "rejected")
    .map((r) => String(r.reason).slice(0, 120));
  const lasts = tickers.map((t) => t.last);
  const spread_bps = lasts.length >= 2
    ? Number(((Math.max(...lasts) / Math.min(...lasts) - 1) * 10_000).toFixed(1)) : null;
  const refEx = makeExchange(refExchange);
  let funding = null;
  try {
    const fr = await refEx.fetch_funding_rate(symbol);
    funding = { exchange: refExchange, fundingRate: fr.fundingRate, nextFundingTimestamp: fr.fundingDatetime ?? null };
  } catch { /* symbol not a swap or exchange unsupported — report absent, never guess */ }
  const range = await fullRangeOhlcv(refEx, symbol, "1d", days);
  return {
    symbol, exchange: "composite",
    tickers, n_alive: tickers.length, n_requested: exchangeNames.length,
    failures: failures.length ? failures : undefined,
    cross_exchange_spread_bps: spread_bps,
    funding,
    reference_range: range,
    fetched_at: new Date().toISOString().slice(0, 19),
    note: "确定性合成（零 LLM）；funding 为 null 表示非永续或该所未支持——如实缺省，不推测",
  };
}
