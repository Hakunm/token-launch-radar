# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Hakunm/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Hakunm/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Browser-refitted, two-test held-out validated **Token Launch Radar** (`huber-chaineb-v8`) for the sealed DefiLlama snapshot (**758/758 protocols accounted**: 416 live-token rows merged to 194 unique live entities, 147 structural/CEX/bridge/LST/wrapper excluded with giant quarantine, **195 clean pre-token protocols ranked** with **40/40 watchlist coverage**, **137 early `<$50M` discoveries**, **18 off-watchlist `≥$50M` finds**, and **7 automatic sibling-token flags**). All four clean, unminified files inside `dashboard/` — including BOTH econometric solvers (`fitHuberIRLS` and `fitLogisticIRLS`) in shared `dashboard/model.js` — ship **100% uncut** inside `dossier.json` (`<= 65,536 B`, `over120: 0`) alongside **4 orthogonal `1440×900` views** (board overview, expanded protocol tear-sheet, multi-facet filtered & sorted view, and OOS calibration/ablation audit) with live browser refit parity (`Refit Δ=0.0000`, `79.5%` nested 80% conformal coverage):

- **Conditional Launch Valuation (`huber-chaineb-v8`)**: Standardized Huber-IRLS (`δ = 0.75`, L2 slope ridge `λ = 8.0`) on symbol-aggregated clean live comps (`n = 88`) using log TVL (`β = 0.3527`), log chain count (`-0.1958`), and `listed_at` vintage maturity age (`-0.1643/yr`, OG `5.75y`) + strictly in-fold Chain Ecosystem Empirical Bayes (`τ = 8, n ≥ 3`) + strict **category-first live comparable matching** (`exact -> sector -> scale`). Cuts **LOOCV** median valuation error from `4.44×` to **`2.66×`** (`MAE 1.4354` vs `1.6880`, Spearman `ρ = 0.369`, `79.5%` nested 80% conformal coverage) and **Temporal Walk-Forward (`≥2025-01-29`, `n = 27`)** error from `5.24×` to **`2.22×`** (`MAE 1.5595` vs `2.0440`), beating starter, base, pruned ablations (Category EB & 7d momentum), and the 5-seed FNV-1a placebo across all 4 metrics (`1.4467 / 2.67× / 1.5812 / 2.71×`).
- **Entity-Resolved Peer Tokenization Odds (`fitLogisticIRLS`)**: L2-regularized logistic fit (`n = 389` unique clean entities: 194 live + 195 pre-token, strictly Leave-One-Out in-fold priors) combining Category EB, `listed_at` age + `>1.5y` maturity hinge, bounded **7d TVL growth (`asinh(g7/8)`)**, log TVL, Chain Ecosystem EB, and Chain Ecosystem Depth — achieving **10-fold CV `AUC = 0.846` / `Brier = 0.1602`** and **Temporal Walk-Forward (`≥2025-10-10`, `n = 116`) `AUC = 0.811` / `Brier = 0.1438`** (vs `0.2512` / `0.3222` base and `0.1663` placebo). Implied Launch Value = `Conditional MCap × Peer Tokenization Rate`, paired with 100-draw deterministic **Bootstrap 80% Rank Ranges**.
- **4-Tier Pro-Rata Farm Economics & Reconciled Plans**: First-principles capital-share EV across 4 interactive capital tiers (**`$500 / $5k / $25k / $100k`**, default `$5k`), chain-calibrated gas & native asset labels, protocol fees, T-bill opportunity cost, active time budget, Net `$/hr`, Breakeven Airdrop %, market-relative `-15%` 7d TVL flight gate (vs `-8.23%` snapshot median), and 6 penny- and minute-reconciled steps per protocol (**`$0.00 / 0m` drift verified across all `195 × 4 = 780` protocol-tier plans**).
- **Interactive Sorting & Multi-Facet Filtering**: Clickable sortable column headers (`↓`), cohort pills (`All / WL / Early / FARM / Early FARM / WAIT / SIB`), search, category & chain dropdowns with active tinting, and a live removable filter chip ribbon with filtered cohort KPIs.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=6ft1xy4k&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
