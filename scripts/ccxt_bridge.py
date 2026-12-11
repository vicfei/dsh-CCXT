#!/usr/bin/env python3
"""ccxt 确定性桥（fail-closed）——加密交易所统一接口的 DSH 工具面。

上游 ccxt（MIT，44.9k★）统一 100+ 交易所。本桥三件事：
1. 目录（CATALOG）：读类操作（行情/K线/深度/市场表）与写类操作（下单/撤单）分列
2. 执行（run）：一次性调用 ccxt，输出 JSON（交易所/时间戳随载荷——证据纪律数据端）
3. **交易护栏（fail-closed，默认武装失败）**：
   - 写类操作默认 DRY-RUN：只回显订单参数，绝不发送
   - 实盘需三重解锁：--live + 环境变量 CCXT_LIVE_TRADING=1 + CCXT_API_KEY/SECRET
   - 硬约束：单笔名义额上限（CCXT_MAX_NOTIONAL_USD，默认 100）、
     交易对白名单（CCXT_SYMBOL_WHITELIST，默认空=全拒）
   - 越界即拒绝并说明触发了哪条护栏——护栏不可被 LLM 绕过（在本桥代码层）

用法：
  python3 scripts/ccxt_bridge.py --list
  python3 scripts/ccxt_bridge.py --run market.fetch_ticker --params '{"exchange":"binance","symbol":"BTC/USDT"}'
  python3 scripts/ccxt_bridge.py --run market.fetch_ohlcv --params '{"exchange":"binance","symbol":"BTC/USDT","timeframe":"1d","limit":90}'
"""
import argparse, datetime as dt, json, os, sys

READ_CATALOG = {
    "market.fetch_ticker": {"desc": "实时报价", "params": {"exchange": "binance|okx|bybit|kraken|...", "symbol": "BTC/USDT"}},
    "market.fetch_ohlcv": {"desc": "K线", "params": {"exchange": "...", "symbol": "...", "timeframe": "1d(可省)", "limit": "int(可省,默认90)"}},
    "market.fetch_order_book": {"desc": "盘口深度", "params": {"exchange": "...", "symbol": "...", "limit": "int(可省)"}},
    "market.fetch_markets": {"desc": "交易所市场表", "params": {"exchange": "..."}},
    "market.fetch_trades": {"desc": "最近成交", "params": {"exchange": "...", "symbol": "...", "limit": "int(可省)"}},
}
WRITE_CATALOG = {
    "trade.create_limit_order": {"desc": "限价单（默认 DRY-RUN）", "params": {"exchange": "...", "symbol": "...", "side": "buy|sell", "amount": "float", "price": "float"}},
    "trade.cancel_order": {"desc": "撤单（默认 DRY-RUN）", "params": {"exchange": "...", "id": "...", "symbol": "..."}},
}


def get_ex(name):
    import ccxt
    ex = getattr(ccxt, name)({"enableRateLimit": True})
    if os.environ.get("CCXT_PROXY"):  # 国内网络经代理
        ex.proxies = {"http": os.environ["CCXT_PROXY"], "https": os.environ["CCXT_PROXY"]}
    return ex


def guard(params, live=False, cmd=""):
    """写类操作的 fail-closed 检查。返回 (ok, reason)。

    M1 硬化：正数/有限性/必填校验——负 amount、NaN/inf price、缺 price/amount
    的旁路全部拒绝（NaN 比较恒 False 会绕过上限检查，是真实攻击面）。
    """
    armed = live and os.environ.get("CCXT_LIVE_TRADING") == "1" \
        and os.environ.get("CCXT_API_KEY") and os.environ.get("CCXT_API_SECRET")
    if not armed:
        return False, "DRY-RUN（默认）：订单未发送。实盘需 --live + CCXT_LIVE_TRADING=1 + 密钥三重解锁"
    max_notional = float(os.environ.get("CCXT_MAX_NOTIONAL_USD", "100"))
    whitelist = [s.strip().upper() for s in os.environ.get("CCXT_SYMBOL_WHITELIST", "").split(",") if s.strip()]
    symbol = (params.get("symbol") or "").strip().upper()
    if symbol not in whitelist:  # 空白名单=全拒（docstring 承诺的 fail-closed，M1 修复：原 `if whitelist and` 在未配置时放行全部）
        return False, f"护栏：{symbol or '(空)'} 不在白名单（CCXT_SYMBOL_WHITELIST{'，当前为空=全拒' if not whitelist else ''}）"
    import math
    price, amount = params.get("price"), params.get("amount")
    if cmd == "trade.create_limit_order":
        if price is None or amount is None:
            return False, "护栏：限价单缺 price/amount（必填，不允许跳过名义额检查）"
        try:
            price, amount = float(price), float(amount)
        except (TypeError, ValueError):
            return False, "护栏：price/amount 非数值"
        if not (math.isfinite(price) and math.isfinite(amount)):
            return False, "护栏：price/amount 非有限数值（NaN/inf 拒绝）"
        if price <= 0 or amount <= 0:
            return False, f"护栏：price/amount 必须为正（收到 {price}/{amount}）"
        notional = price * amount
        if not math.isfinite(notional) or notional > max_notional:
            return False, f"护栏：名义额 {notional:.0f} 超上限 {max_notional:.0f}（CCXT_MAX_NOTIONAL_USD）"
    return True, "armed"


def run(cmd, params, args_live=False):
    exchange = params.pop("exchange")
    ex = get_ex(exchange)
    if cmd == "market.fetch_ticker":
        raw = ex.fetch_ticker(params["symbol"])
        out = {k: raw.get(k) for k in ("symbol", "last", "bid", "ask", "high", "low", "baseVolume", "timestamp")}
    elif cmd == "market.fetch_ohlcv":
        tf = params.get("timeframe", "1d")
        if params.get("days"):  # 全区间模式：分页拉满 + 摘要统计（诚实覆盖报告）
            days = int(params["days"])
            ms_day = 86_400_000
            now_ms = int(dt.datetime.now().timestamp() * 1000)
            since = now_ms - days * ms_day
            rows, cursor, hops = [], since, 0
            while cursor < now_ms and hops < 40:
                batch = ex.fetch_ohlcv(params["symbol"], timeframe=tf, since=cursor, limit=1000)
                if not batch:
                    break
                rows.extend(batch)
                cursor = batch[-1][0] + 1
                hops += 1
                if len(batch) < 1000:
                    break
            dedup = {}
            for r in rows:
                dedup[r[0]] = r
            rows = [dedup[k] for k in sorted(dedup)]
            closes = [r[4] for r in rows if r[4] is not None]
            import statistics as st
            tf_ms = ex.parse_timeframe(tf) * 1000
            expected = int(days * ms_day / tf_ms)
            fmt = lambda r: [dt.datetime.fromtimestamp(r[0] / 1000, dt.timezone.utc).strftime("%Y-%m-%d")] + r[1:]
            out = {
                "range_days_requested": days,
                "n": len(rows),
                "coverage": round(len(rows) / expected, 3) if expected else None,
                "first": fmt(rows[0]) if rows else None,
                "last": fmt(rows[-1]) if rows else None,
                "head": [fmt(r) for r in rows[:3]],
                "tail": [fmt(r) for r in rows[-3:]],
                "close_stats": {"min": min(closes), "p25": st.quantiles(closes, n=4)[0],
                                 "median": st.median(closes), "p75": st.quantiles(closes, n=4)[2],
                                 "max": max(closes)} if closes else None,
                "first_to_last_return": round(closes[-1] / closes[0] - 1, 4) if len(closes) >= 2 else None,
                "note": "全区间模式（days 参数）；coverage<1 表示交易所缺口或窗口未满，结论须据此打折",
            }
        else:
            rows = ex.fetch_ohlcv(params["symbol"], timeframe=tf, limit=int(params.get("limit", 90)))
            out = {"ohlcv_tail": [[dt.datetime.fromtimestamp(r[0] / 1000, dt.timezone.utc).strftime("%Y-%m-%d")] + r[1:] for r in rows[-15:]],
                   "n": len(rows)}
    elif cmd == "market.fetch_order_book":
        ob = ex.fetch_order_book(params["symbol"], limit=int(params.get("limit", 10)))
        out = {"bids_top5": ob["bids"][:5], "asks_top5": ob["asks"][:5]}
    elif cmd == "market.fetch_markets":
        out = {"n_markets": len(ex.load_markets()), "sample": list(ex.markets)[:10]}
    elif cmd == "market.fetch_trades":
        ts = ex.fetch_trades(params["symbol"], limit=int(params.get("limit", 10)))
        out = {"trades": [{"price": t["price"], "amount": t["amount"], "side": t.get("side")} for t in ts[-10:]]}
    elif cmd in WRITE_CATALOG:
        ok, reason = guard({**params, "price": params.get("price")}, live=args_live, cmd=cmd)
        if not ok:
            return {"cmd": cmd, "params": params, "guard": "BLOCKED", "reason": reason,
                    "note": "护栏在代码层，LLM/agent 无法绕过；调整限额属人工配置动作"}
        if cmd == "trade.create_limit_order":
            o = ex.create_limit_order(params["symbol"], params["side"], float(params["amount"]), float(params["price"]))
            return {"cmd": cmd, "order_id": o.get("id"), "status": o.get("status")}
        o = ex.cancel_order(params["id"], params.get("symbol"))
        return {"cmd": cmd, "canceled": o.get("id")}
    else:
        raise ValueError(f"未知命令 {cmd}")
    return {"cmd": cmd, "exchange": exchange, "params": params, **out,
            "fetched_at": dt.datetime.now().isoformat(timespec="seconds")}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--run")
    ap.add_argument("--live", action="store_true", help="三重解锁之一：还需 CCXT_LIVE_TRADING=1 与密钥")
    ap.add_argument("--params", default="{}")
    args = ap.parse_args()
    if args.list:
        print("## 读类（默认可用）")
        for c, m in READ_CATALOG.items():
            print(f"{c:<28} {m['desc']:<10} {json.dumps(m['params'], ensure_ascii=False)}")
        print("## 写类（默认 DRY-RUN，fail-closed 三重解锁）")
        for c, m in WRITE_CATALOG.items():
            print(f"{c:<28} {m['desc']:<24} {json.dumps(m['params'], ensure_ascii=False)}")
        return
    if args.run:
        try:
            print(json.dumps(run(args.run, json.loads(args.params), args_live=args.live), ensure_ascii=False, indent=1, default=str))
        except Exception as e:
            import ccxt as _ccxt
            cls = ("network" if isinstance(e, _ccxt.NetworkError)
                   else "exchange" if isinstance(e, _ccxt.ExchangeError) else "unexpected")
            print(json.dumps({"cmd": args.run, "error_class": cls,
                              "error": f"{type(e).__name__}: {e}"[:300]}, ensure_ascii=False), file=sys.stderr)
            sys.exit(1)


if __name__ == "__main__":
    main()
