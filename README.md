# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Hakunm/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Hakunm/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Browser-refitted, double held-out validated **Token Launch Radar** (`huber-eb-doublecv-v6`) for the sealed DefiLlama snapshot (**758/758 protocols reconciled**: 416 live-token rows merged to 194 unique live entities, 147 structural/CEX/bridge/LST/wrapper excluded with giant quarantine, **195 clean pre-token protocols ranked** with **40/40 watchlist coverage**, **137 early `<$50M` discoveries**, **18 off-watchlist `≥$50M` finds**, and **7 automatic sibling-token hygiene flags**). Powered by one shared Node + browser engine (`dashboard/model.js`, 100% uncut in `dossier.json`) that re-fits Huber-EB and LOOCV live in the browser (`Browser Refit Parity: Δ=0.0000`, `78.4%` empirical 80% CI):

- **Conditional Launch Valuation**: Huber-IRLS (`δ = 1.0`) power-law TVL curve (`β = 0.4128`) on symbol-aggregated clean live comps (`n = 88`) + double-CV-gated multi-chain footprint (`-0.2946`) + Empirical-Bayes category adjustment (`n ≥ 2, τ = 14`) + Huber-weighted nearest live comps. Cuts **LOOCV** median valuation error from `4.44×` to **`3.06×`** (`MAE 1.4618` vs `1.6880`, Spearman `ρ = 0.361`, `78.4%` empirical 80% conformal coverage) and **Temporal Walk-Forward** (`≥2025-01-29`, `n = 27`) error from `5.24×` to **`3.11×`** (`MAE 1.7063` vs `2.0440`), beating base and all 5 FNV-1a placebos (`best 1.4890`).
- **Entity-Resolved Peer Tokenization Odds**: L2-regularized logistic fit (`n = 389` unique clean entities: 194 live + 195 pre-token, strictly Leave-One-Out in-fold priors) combining Category EB, listing age + `>1.5y` maturity hinge, bounded 7d momentum (`asinh(g7/8)`), log TVL, Chain Ecosystem EB, and Chain Ecosystem Depth — achieving **10-fold CV `AUC = 0.846` / `Brier = 0.1602`** and **Temporal Walk-Forward (`≥2025-10-10`, `n = 116`) `AUC = 0.811` / `Brier = 0.1438`** (vs `0.2512` / `0.3222` base and `0.1663` placebo). Implied Launch Value = `Conditional MCap × Peer Tokenization Rate`, paired with 100-draw deterministic **Bootstrap 80% Rank Ranges**.
- **Pro-Rata Farm Economics & Verdicts**: First-principles capital-share EV (`$1k / $2.5k / $5k / $10k`), chain-calibrated gas, protocol fees, net opportunity cost, active time budget, Net `$/hr`, Breakeven Airdrop %, market-relative `-15%` 7d TVL flight gate (vs `-8.23%` snapshot median), and 6 penny- and minute-reconciled steps per protocol (`44 FARM`, `11 WAIT · OUTFLOW`, `7 CHECK SIBLING`).

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=6ft1xy4k&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
