# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Hakunm/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Hakunm/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Empirically fitted **Token Launch Radar** for the sealed DefiLlama snapshot (758 protocols reconciled: 416 live-token excluded, 144 structural/wrapper/bridge/LST/CEX excluded, **198 pre-token protocols ranked** with **40/40 watchlist coverage** and automatic sibling-token hygiene flagging). Fits a Huber-IRLS power-law TVL size curve (`β = 0.410`) + Empirical-Bayes category shrinkage (`n ≥ 2, τ = 12`) + CV-gated multi-chain footprint (`LOOCV log-MAE = 1.460`, cutting median valuation error from `4.44×` to `3.24×` vs. the linear starter), held-out 80% conformal prediction intervals, 10-fold CV placebo-gated peer tokenization odds (`AUC = 0.752`), concrete chain- and dilution-calibrated 6-step farm execution plans, and a zero-network editorial terminal dashboard (`62.9 KB` full uncut dossier source).

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=6ft1xy4k&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
