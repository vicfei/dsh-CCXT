/**
 * dsh-ccxt host plugin (M2, issue #3): 100+ crypto exchanges as DeepSeek
 * Harness tools, fail-closed by design. Native ccxt in-process — no python
 * sidecar (the standalone scripts/ bridge remains for CLI use).
 *
 * Tools:
 *   ccxt_market        — curated read catalog (ticker/order book/trades/
 *                        OHLCV/full-range OHLCV) with exchange+timestamp
 *                        provenance on every payload
 *   ccxt_research      — deterministic cross-exchange digest (spread, funding
 *                        when available, reference full-range stats); zero
 *                        LLM calls — the agent interprets
 *   ccxt_trade_guarded — limit order behind the triple-unlock guard
 *                        (enableLive config + CCXT_LIVE_TRADING=1 + keys),
 *                        notional cap, empty-whitelist-blocks-all; the tool is
 *                        INVISIBLE unless the human exports CCXT_ENABLE_TRADE_TOOL=1
 */
import { defineTool } from "@deepseek-ai/dsh-tools";
import { guardForTrade, tradeToolEnabled } from "./guard.js";
import { makeExchange, fullRangeOhlcv, crossExchangeDigest } from "./market.js";

export const name = "ccxt";
export const inject = ["tools"];

const LANG = { type: "string", enum: ["en", "zh"], description: "Output language (default en)." };

export async function apply(ctx) {
  ctx.tools.register(defineTool({
    name: "ccxt_market",
    description:
      "Curated read-only crypto market data via ccxt (100+ exchanges): ticker, order book, recent trades, " +
      "OHLCV, or full-range OHLCV with honest coverage stats (paginated to cover the requested window; " +
      "coverage<1 is reported, never hidden). Every payload carries its exchange and timestamps — cite them. " +
      "Reads flow freely; this tool has no write surface at all.",
    parameters: {
      exchange: { type: "string", required: true, description: "ccxt exchange id, e.g. binance|bybit|okx|kucoin|gate|kraken" },
      method: { type: "string", required: true, enum: ["ticker", "order_book", "trades", "ohlcv", "ohlcv_full_range"],
                description: "Data call. ohlcv_full_range paginates `days` back and reports coverage." },
      symbol: { type: "string", required: true, description: "Unified ccxt symbol, e.g. BTC/USDT" },
      timeframe: { type: "string", description: "OHLCV timeframe (default 1d)." },
      limit: { type: "number", description: "Row cap for order_book/trades/ohlcv (default 10/10/90)." },
      days: { type: "number", description: "Window for ohlcv_full_range (default 30)." },
      lang: LANG,
    },
    output: {
      schema: { type: "object", additionalProperties: false,
                properties: { summary: { type: "string", required: true } } },
      render: (_a, value) => [{ type: "text", text: value.summary }],
    },
    async execute(args) {
      const ex = makeExchange(args.exchange);
      let out;
      if (args.method === "ticker") {
        const t = await ex.fetch_ticker(args.symbol);
        out = { cmd: "market.fetch_ticker", exchange: args.exchange, ...pick(t, ["symbol", "last", "bid", "ask", "high", "low", "baseVolume", "timestamp"]) };
      } else if (args.method === "order_book") {
        const ob = await ex.fetch_order_book(args.symbol, Math.min(args.limit ?? 10, 50));
        out = { cmd: "market.fetch_order_book", exchange: args.exchange, symbol: args.symbol,
                bids_top: ob.bids.slice(0, 5), asks_top: ob.asks.slice(0, 5) };
      } else if (args.method === "trades") {
        const ts = await ex.fetch_trades(args.symbol, undefined, Math.min(args.limit ?? 10, 50));
        out = { cmd: "market.fetch_trades", exchange: args.exchange, symbol: args.symbol,
                trades: ts.slice(-10).map((t) => ({ price: t.price, amount: t.amount, side: t.side ?? null })) };
      } else if (args.method === "ohlcv") {
        const tf = args.timeframe ?? "1d";
        const rows = await ex.fetch_ohlcv(args.symbol, tf, undefined, Math.min(args.limit ?? 90, 1000));
        out = { cmd: "market.fetch_ohlcv", exchange: args.exchange, symbol: args.symbol, timeframe: tf,
                n: rows.length,
                tail: rows.slice(-15).map((r) => [new Date(r[0]).toISOString().slice(0, 10), ...r.slice(1)]) };
      } else { // ohlcv_full_range
        out = { cmd: "market.fetch_ohlcv_full_range", exchange: args.exchange, symbol: args.symbol,
                ...(await fullRangeOhlcv(ex, args.symbol, args.timeframe ?? "1d", Math.min(args.days ?? 30, 365))) };
      }
      out.fetched_at = new Date().toISOString().slice(0, 19);
      return { summary: JSON.stringify(out) };
    },
  }));

  ctx.tools.register(defineTool({
    name: "ccxt_research",
    description:
      "Deterministic cross-exchange digest for one symbol — zero LLM calls, every number from code: " +
      "same-instrument tickers across exchanges, cross-exchange spread in bps, funding rate where the " +
      "instrument supports it (reported absent, never guessed), and a full-range OHLCV statistical digest " +
      "on a reference exchange (min/quartiles/median/max, first-to-last return, honest coverage). " +
      "You interpret; the data end of the provenance discipline is already done.",
    parameters: {
      symbol: { type: "string", required: true, description: "Unified ccxt symbol, e.g. BTC/USDT" },
      exchanges: { type: "string", description: "Comma-separated exchange ids for the ticker panel (default binance,bybit,okx,kucoin,gate)." },
      ref_exchange: { type: "string", description: "Reference exchange for full-range stats (default binance)." },
      days: { type: "number", description: "Full-range window in days (default 30, max 365)." },
      lang: LANG,
    },
    output: {
      schema: { type: "object", additionalProperties: false,
                properties: { summary: { type: "string", required: true } } },
      render: (_a, value) => [{ type: "text", text: value.summary }],
    },
    async execute(args) {
      const exchanges = (args.exchanges ?? "binance,bybit,okx,kucoin,gate").split(",").map((s) => s.trim()).filter(Boolean);
      const digest = await crossExchangeDigest(args.symbol, exchanges, args.ref_exchange ?? "binance", Math.min(args.days ?? 30, 365));
      return { summary: JSON.stringify(digest) };
    },
  }));

  ctx.tools.register(defineTool({
    name: "ccxt_trade_guarded",
    description:
      "Limit order behind the fail-closed guard. DRY-RUN by default: nothing is sent unless the plugin is " +
      "armed (enableLive config + CCXT_LIVE_TRADING=1 + API keys — the model cannot unlock this), the symbol " +
      "is whitelisted (empty whitelist blocks all), and price×amount is under the notional cap. The tool only " +
      "exists when a human exports CCXT_ENABLE_TRADE_TOOL=1. Every order attempt returns its guard verdict " +
      "with the exact rule that fired.",
    parameters: {
      exchange: { type: "string", required: true, description: "ccxt exchange id" },
      symbol: { type: "string", required: true, description: "Unified ccxt symbol, must be whitelisted" },
      side: { type: "string", required: true, enum: ["buy", "sell"] },
      amount: { type: "number", required: true, description: "Base amount, must be positive finite" },
      price: { type: "number", required: true, description: "Limit price, must be positive finite" },
    },
    output: {
      schema: { type: "object", additionalProperties: false,
                properties: { summary: { type: "string", required: true } } },
      render: (_a, value) => [{ type: "text", text: value.summary }],
    },
    async execute(args) {
      const verdict = guardForTrade(args, {});
      if (!verdict.ok) {
        return { summary: JSON.stringify({ cmd: "trade.create_limit_order", guard: "BLOCKED",
          reason: verdict.reason,
          note: "护栏在代码层，LLM/agent 无法绕过；调整限额属人工配置动作" }) };
      }
      const ex = makeExchange(args.exchange, {
        apiKey: process.env.CCXT_API_KEY, secret: process.env.CCXT_API_SECRET });
      const o = await ex.create_limit_order(args.symbol, args.side, args.amount, args.price);
      return { summary: JSON.stringify({ cmd: "trade.create_limit_order", exchange: args.exchange,
        order_id: o.id ?? null, status: o.status ?? null, sent_at: new Date().toISOString() }) };
    },
  }), { when: () => tradeToolEnabled() });
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}
