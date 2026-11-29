# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/xmjab/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/xmjab/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it audits all 758 protocols in the sealed DefiLlama snapshot of 2026-11-14 and ranks the 198 that pass the genuine pre-token test — they record no token, and are not a wrapped, staked or bridged product of one that trades — by implied launch value, with a concrete farm plan for every row.

The model (peerline-3, in `lib/model.ts`) prices each protocol against its own traded peers instead of one flat multiple: implied value = TVL × the category's median market-cap/TVL among live-token protocols in the same snapshot × a 0.85 launch discount × a damped 7-day growth factor × a track-record factor for years run with no token × a small multi-chain breadth factor. Every implied value ships with a range: the same model re-priced at the peer set's 25th and 75th percentile multiples, so the spread of the evidence is visible, not hidden. Every row also carries a launch-readiness score (0–100: how due a launch looks, from track record, momentum, scale and breadth, with the four components stored per row), the full cost of farming it (capital, gas, minutes a week, hold), a week-by-week farm schedule, and any risk flags its record earns. The dashboard (`dashboard/`, static, no network) opens with aggregate insights (total and median implied value, the readiness split, top momentum, largest early gem), is sortable and filterable with one-click presets (Early gems, Momentum, Established) and a per-category summary strip, opens a detail view per protocol with the factor-by-factor breakdown, readiness meter and component bars, and farm schedule, lets you compare up to three protocols side by side, and shows the live-token peer set the multiples were measured from.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Node 22.18 or later, standard library only. The program writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` into the output directory, deterministically — two runs write the same bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=xj32953h&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
