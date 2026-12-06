# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Hakunm/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Hakunm/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Empirically fitted **Token Launch Radar** for the sealed DefiLlama snapshot (758 protocols reconciled: 416 live-token excluded, 145 structural/wrapper/bridge/LST/CEX excluded, **197 pre-token protocols ranked** with **40/40 watchlist coverage** and **7 automatic sibling-token hygiene flags**). Powered by one shared Node + browser econometric engine (`dashboard/model.js`, 100% uncut in the dossier): Huber-IRLS power-law TVL size curve (`β = 0.428`) + Empirical-Bayes category shrinkage (`n ≥ 2, τ = 12`) + CV-gated multi-chain footprint (`LOOCV log-MAE = 1.4765`, cutting median valuation error from `4.44×` to `3.14×` vs. the linear starter across 88 clean live comps), held-out 80% conformal prediction intervals, 10-fold CV placebo-gated peer tokenization odds (`AUC = 0.750`, `Brier = 0.2017`), concrete chain- and dilution-calibrated 6-step farm execution plans, and a zero-network editorial terminal dashboard.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=6ft1xy4k&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
