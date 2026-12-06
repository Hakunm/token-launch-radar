# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Hakunm/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Hakunm/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Browser-refitted, double held-out validated **Token Launch Radar** (`huber-eb-doublecv-v5`) for the sealed DefiLlama snapshot (**758/758 protocols reconciled**: 416 live-token separated, 147 structural/CEX/bridge/LST/wrapper excluded with giant quarantine, **195 clean pre-token protocols ranked** with **40/40 watchlist coverage**, **137 early `<$50M` discoveries**, and **7 automatic sibling-token hygiene flags**). Powered by one shared Node + browser engine (`dashboard/model.js`, 100% uncut in `dossier.json`) that re-fits Huber-EB and LOOCV live in the browser (`Browser Refit Parity: Δ=0.0000`, `79.5%` empirical 80% CI):

- **Conditional Launch Valuation**: Huber-IRLS power-law TVL curve (`β = 0.428`) + double-CV-gated multi-chain footprint (`-0.242`) + Empirical-Bayes category adjustment (`n ≥ 2, τ = 12`) + Huber-weighted nearest live comps. Cuts **LOOCV** median valuation error from `4.44×` to **`3.14×`** (`MAE 1.4765` vs `1.6880` across 88 clean live comps, `79.5%` empirical 80% conformal coverage) and **Temporal Walk-Forward** (`≥2025-01-29`, `n=27`) error from `5.24×` to **`3.21×`** (`MAE 1.7400` vs `2.0440`), beating all 5 FNV-1a placebos.
- **Empirical Peer Tokenization Odds**: L2-regularized logistic fit (`n=433` clean protocols) combining Category EB, listing age, bounded 7d momentum (`asinh(g7/8)`), log TVL, and Chain Ecosystem EB — achieving **10-fold CV `AUC = 0.789` / `Brier = 0.1857`** and **Temporal Walk-Forward `AUC = 0.725` / `Brier = 0.1867`** (vs `0.2478` / `0.3324` base). Implied Launch Value = `Conditional MCap × Peer Tokenization Rate`, paired with 100-draw deterministic **Bootstrap 80% Rank Ranges**.
- **Pro-Rata Farm Economics & Verdicts**: First-principles capital-share EV, chain-calibrated gas, protocol fees, net opportunity cost, active time budget, Net `$/hr`, Breakeven Airdrop %, market-relative `-15%` 7d TVL flight gate (vs `-8.23%` snapshot median), and 6 concrete costed steps per protocol (`60 FARM`, `11 WAIT · OUTFLOW`, `7 CHECK SIBLING`).

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=6ft1xy4k&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
