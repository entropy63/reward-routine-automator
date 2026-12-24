# Reward Routine Automator

A Manifest V3 Chrome extension that runs the daily Microsoft Bing Rewards routine. Single user, one machine, one signed-in account.

Each build has a codename and its own release branch. This page only links to the latest release of each.

| # | Codename | Latest release | Release | Branch | Note |
|---|---|---|---|---|---|
| 1 | Cupcake | 2.1.16 | [the-meow-v2.1.16](https://github.com/entropy63/reward-routine-automator/releases/tag/the-meow-v2.1.16) | [`release/cupcake`](https://github.com/entropy63/reward-routine-automator/tree/release/cupcake) | 2.1.18 source, not released |
| 2 | Donut | 3.2.0 | [the-zoomies-v6.9.4](https://github.com/entropy63/reward-routine-automator/releases/tag/the-zoomies-v6.9.4) | [`release/donut`](https://github.com/entropy63/reward-routine-automator/tree/release/donut) | 3.2.1 source, not released |
| 3 | Eclair | 4.0.0 | [the-purr-v4.0.0](https://github.com/entropy63/reward-routine-automator/releases/tag/the-purr-v4.0.0) | [`release/eclair`](https://github.com/entropy63/reward-routine-automator/tree/release/eclair) | 4.1.1 source, not released |
| 4 | Froyo | 5.0.1 | [the-meow-v5.0.1](https://github.com/entropy63/reward-routine-automator/releases/tag/the-meow-v5.0.1) | [`release/froyo`](https://github.com/entropy63/reward-routine-automator/tree/release/froyo) | 5.1.1 source, not released |
| 5 | Gingerbread | 6.12.0 (pre-release) | [gingerbread-v6.12.0](https://github.com/entropy63/reward-routine-automator/releases/tag/gingerbread-v6.12.0) | [`release/gingerbread`](https://github.com/entropy63/reward-routine-automator/tree/release/gingerbread) | latest stable: [6.11.0](https://github.com/entropy63/reward-routine-automator/releases/tag/gingerbread-v6.11.0) |
| 6 | Honeycomb | 7.0.0 | [honeycomb-v7.0.0](https://github.com/entropy63/reward-routine-automator/releases/tag/honeycomb-v7.0.0) | [`release/honeycomb`](https://github.com/entropy63/reward-routine-automator/tree/release/honeycomb) |  |
| 7 | Oreo | 8.0.0 (pre-release) | [oreo-v8.0.0](https://github.com/entropy63/reward-routine-automator/releases/tag/oreo-v8.0.0) | [`release/oreo`](https://github.com/entropy63/reward-routine-automator/tree/release/oreo) | 8.1.2 on the branch, not released |

## Older release names

These names were used before the codenames. Their branches hold the source commit their tags point to.

| Old name | Latest release | Branch | Became |
|---|---|---|---|
| the meow | [the-meow-v5.0.1](https://github.com/entropy63/reward-routine-automator/releases/tag/the-meow-v5.0.1) | [`release/the-meow`](https://github.com/entropy63/reward-routine-automator/tree/release/the-meow) | Froyo (5.x); the 2.x releases are Cupcake (guess) |
| the cat | [the-cat-v3.0.1](https://github.com/entropy63/reward-routine-automator/releases/tag/the-cat-v3.0.1) | [`release/the-cat`](https://github.com/entropy63/reward-routine-automator/tree/release/the-cat) | Donut or Cupcake (not confirmed) |
| the pounce | [the-pounce-v3.0.2](https://github.com/entropy63/reward-routine-automator/releases/tag/the-pounce-v3.0.2) | [`release/the-pounce`](https://github.com/entropy63/reward-routine-automator/tree/release/the-pounce) | Donut |
| the purr | [the-purr-v4.0.0](https://github.com/entropy63/reward-routine-automator/releases/tag/the-purr-v4.0.0) | [`release/the-purr`](https://github.com/entropy63/reward-routine-automator/tree/release/the-purr) | Eclair |
| the zoomies | [the-zoomies-v6.9.4](https://github.com/entropy63/reward-routine-automator/releases/tag/the-zoomies-v6.9.4) | [`release/the-zoomies`](https://github.com/entropy63/reward-routine-automator/tree/release/the-zoomies) | Gingerbread |

All releases: [https://github.com/entropy63/reward-routine-automator/releases](https://github.com/entropy63/reward-routine-automator/releases). Every branch README lists all its old releases.

**Install:** download the zip from a release, unzip, open `chrome://extensions`, turn on Developer mode, **Load unpacked**, pick the folder with `manifest.json`.

**Updating Gingerbread and Oreo:** their updater reads the GitHub releases list, so the releases stay where they are.
