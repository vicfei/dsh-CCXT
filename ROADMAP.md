# ROADMAP — dsh-CCXT

北极星：五仓家族第五块（加密数据+受护栏交易面），吃 ccxt 44.9k★ 流量，
30 天目标 100–300★。差异化=唯一带 fail-closed 交易护栏的独立 ccxt 桥
（竞品侦察：现有条目均为投资 App 的数据源挂件，无人做护栏）。

## 里程碑

### M0 ✅（2026-11-17）
桥（读类目录+写类护栏 fail-closed：dry-run 默认/--live+env+密钥三重解锁/
名义额上限/白名单）+ 研究引擎（读类结构性排除写类）。真实冒烟经中继 8s：
BTC 15 根可见片段 -16.2% 放量下行；引擎自曝载荷范围不足（"90 日判断不成立，
仅为片段结论"）——诚实纪律抓到桥的设计缺口本身。

### M0.5 ✅（2026-12-11，PR #4）
- [x] 护栏四重拦截实拍 + 真实溯源行情进 README 首屏（GIF 的等效替代：真实终端捕获）
- [x] npm 0.0.1 占位（owner 手动，11 月）；topics 已上；--live 接线 bug 顺带修复

### M1 ✅（2026-12-11，PR #5）
- [x] 全区间摘要统计（days= 分页模式：coverage/head-tail/分位数/首尾收益，实测 30/30 coverage=1.0）
- [x] 跨所价差面板（ccxt_research 合成：5 所 tickers+spread bps+funding 如实缺省）
- [x] 护栏攻防测试集 19 例全绿（解锁门/硬约束/数值旁路 NaN-负数-inf-缺价/提示注入字段）
- [x] 硬化：空白名单=全拒（修 docstring-代码矛盾）、负/NaN/inf/缺 price 全拒
- [ ] 纸面交易模拟器 → 移 M3

### M2 ✅（2026-12-11，PR #6）
- [x] cordis 插件 typed tools 三件套（ccxt_market/ccxt_research/ccxt_trade_guarded）
- [x] 原生 ccxt 进程内（插件无 python sidecar；python 桥保留为独立 CLI）
- [x] trade 工具 when() 门控：CCXT_ENABLE_TRADE_TOOL=1 之前对模型不可见（最外层门）
- [x] TS 版攻防集 6 例全绿 + CI node 20/22 + node-smoke（kucoin）
- [x] npm 0.1.0（发布 owner 手动）

### M2.5 · MCP 面（wrenai 配方复用）
- [ ] 单容器 MCP server，工具=同一护栏三件套——向 DSH 之外的 MCP 客户端开门

### M3 · 生态（第 2 月起）
- [ ] 多所聚合行情卡（DSH Web canvas）；与家族互通（加密数据卡送议院开庭）

## 纪律（不可让步）

- 护栏在代码层，LLM/agent 不可绕过；调参属人工动作；
- 研究引擎结构性无写类；实盘默认关；数据范围如实报告；
- 不做投资建议。
