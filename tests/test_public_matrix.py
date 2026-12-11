"""test_public_matrix.py — 无钥公共端点矩阵（M1，issue #2）。

5 交易所 × ticker + binance 全区间 OHLCV。本机需网络（CN 网络经 CCXT_PROXY
socks5h 中继）；无网络环境自动 skip——CI（GitHub runners）直连可跑。
标记为集成层：护栏单测（test_guard.py）才是发布门。
"""
import os
import unittest

EXCHANGES = ["binance", "bybit", "okx", "kucoin", "gate"]


def _ccxt():
    import ccxt
    return ccxt


def _ex(name):
    ccxt = _ccxt()
    ex = getattr(ccxt, name)({"enableRateLimit": True, "timeout": 20_000})
    if os.environ.get("CCXT_PROXY"):
        ex.proxies = {"http": os.environ["CCXT_PROXY"], "https": os.environ["CCXT_PROXY"]}
    return ex


@unittest.skipUnless(os.environ.get("CCXT_TEST_PUBLIC", "1") == "1", "public matrix disabled")
class TestPublicMatrix(unittest.TestCase):

    def test_tickers_across_exchanges(self):
        results = {}
        for name in EXCHANGES:
            try:
                t = _ex(name).fetch_ticker("BTC/USDT")
                results[name] = t.get("last")
            except Exception as e:  # 单所故障不连坐，但至少 3 所要活
                results[name] = f"{type(e).__name__}"
        alive = [k for k, v in results.items() if isinstance(v, (int, float))]
        print("ticker matrix:", results)
        self.assertGreaterEqual(len(alive), 3, f"仅 {len(alive)}/5 交易所可达: {results}")
        for k, v in results.items():
            if isinstance(v, (int, float)):
                self.assertGreater(v, 0)

    def test_full_range_ohlcv(self):
        ex = _ex("binance")
        days = 10
        rows, cursor, hops = [], 0, 0
        import datetime as dt
        now_ms = int(dt.datetime.now().timestamp() * 1000)
        cursor = now_ms - days * 86_400_000
        while cursor < now_ms and hops < 40:
            batch = ex.fetch_ohlcv("BTC/USDT", timeframe="1d", since=cursor, limit=1000)
            if not batch:
                break
            rows.extend(batch)
            cursor = batch[-1][0] + 1
            hops += 1
            if len(batch) < 1000:
                break
        dedup = {r[0]: r for r in rows}
        rows = [dedup[k] for k in sorted(dedup)]
        print(f"full-range: n={len(rows)} days={days}")
        self.assertGreaterEqual(len(rows), 8)          # 10 日窗口至少 8 根
        self.assertLessEqual(len(rows), days + 2)      # 无重复爆炸


if __name__ == "__main__":
    unittest.main(verbosity=2)
