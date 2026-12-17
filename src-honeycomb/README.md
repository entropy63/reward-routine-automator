# Reward Routine Automator — Honeycomb 7.0.0

Honeycomb is a ground-up rebuild of the Reward Routine Automator. It runs the
daily Bing Rewards routine for the one account signed in to this browser
profile: it reads today's stats, claims pending points, opens the daily set
and the keep-earning activities, does the image search and runs only as many
web searches as the day still needs.

It replaces the five parallel builds (Cupcake to Gingerbread) with one
codebase. The older folders are left untouched.

## Install

1. `cd src-honeycomb`
2. `npm ci`
3. `npm run build`
4. Open `chrome://extensions` (or `brave://extensions`), turn on Developer
   mode, choose **Load unpacked** and pick `src-honeycomb/dist`.
5. Sign in to bing.com in that profile, then press **Run the routine** in the
   popup.

`npm run zip` builds the release zip next to the folder.

## What changed from Gingerbread

**Smaller permissions.** Only `storage`, `scripting`, `alarms` and
`notifications`, plus `https://*.bing.com/*`. Gingerbread also asked for
`tabs`, `downloads` and six other sites. Wikipedia and Google Trends are
optional query sources; Chrome asks for those sites only when you turn the
source on.

**Searches that survive a covered window.** Typing is paced by the service
worker, one key at a time with human jitter, instead of by timers inside the
page. Chrome throttles hidden pages, and the routine's window is usually
covered, so page-side timers used to stall; the worker's are not throttled.
The first search of each batch goes through Bing's results address, the rest
are typed into the results page's own box, and a search whose box is missing
falls back to the address. Stop takes effect between two keys. Automatic mode
also learns how many points one search earns on your account and sizes the
next batch from it. Background rounds end with a cheap read of the search
points, so they stop once the cap is reached, and stay quiet during quiet
hours (23:00 to 07:00 by default).

**Page reads that survive a covered window.** The stats read, claim, tile
opening and image upload are polled by the worker too. The page selectors and
press logic are Gingerbread's, and a test compares Honeycomb's output with
Gingerbread 6.11.0's on every saved Rewards page.

**Not detectable by websites.** No page is listed in
`web_accessible_resources` and there is no content script in the page's main
world, so a site cannot probe for the extension. Only the extension's own
pages can send it commands.

**Its own window.** By default a run works in a separate, unfocused window
and closes it at the end, so your tabs are never touched and nothing is left
behind. Closing that window stops the run. You can switch to working in the
current window in Settings.

**Survives Chrome pausing it.** The run is saved after every step and every
search. If Chrome suspends the service worker mid-run, the next wake picks up
where it stopped (at most one search can repeat).

**Only what the day needs.** Automatic search mode reads today's search
points, runs just the missing searches, re-checks, and stops when the cap is
reached or the points stop moving. Steps already done today are skipped. A
final check retries steps that are provably unfinished, at most twice.

**Tabs stay put.** The routine's tabs are muted and protected from Memory
Saver, a leftover routine window is closed when the worker restarts, and
closing the routine window stops the run.

**One engine, one Stop.** One run at a time, with one Stop button that every
step and every page script obeys.

**No framework.** Plain TypeScript bundled by esbuild, with a honey and brown
look, a comb of hexagons that fill as each step progresses, light and dark
themes, and keyboard focus and screen-reader support throughout.

### Kept

Stats read, claim, daily set, keep earning, image search (the picture is
drawn locally, no image sites), automatic and fixed searches, run on browser
start with a cancellable notification, daily scheduled run, evening nudge,
the prowl (small background search rounds, skipped once the search cap is
reached), points history chart, points goal, activity log, backup and
restore of settings, Random facts as an optional query source, the toolbar
badge, Alt+Shift+R to run and Alt+Shift+X to stop, light and dark themes.

### Removed on purpose

Overwatch coins and redeem, coupons, order history and stock news; the
Rewards API probe (and with it the `downloads` permission); the PowerShell
updater; the eight themes, 28 backdrops, the mouse-escape troll and the
dashboard layout editor; the picsum, thecatapi and uselessfacts sites.

## Layout

| Folder | What it holds |
|---|---|
| `public/` | manifest, popup and dashboard HTML, CSS, icons |
| `src/background/` | service worker: run engine, the six steps, work window, stats, queries, notifications |
| `src/core/` | pure logic: verdicts, plan, schedule, history, queries (unit tested) |
| `src/page/` | functions injected into Rewards and Bing pages; self-contained by design |
| `src/shared/` | settings schema and normalizer, storage shapes, message types |
| `src/ui/` | popup and dashboard, plain DOM code |
| `tests/` | `node --test` unit tests |
| `browser-checks/` | headless Chrome checks against fake Bing pages |

## Checks

- `npm run verify` runs the typecheck, the unit tests and the build.
- The page-reader tests run against saved Rewards pages. Point
  `HONEYCOMB_CAPTURES` at a folder holding `dash.html`, `dashboard.html`,
  `html2.html`, `account2-dashboard.html` and `account2-earn.html`
  (the local `.claude/html-references` folder). Without it they are skipped.
- `browser-checks/` need Chrome and `playwright-core` (`CHROME_PATH` overrides
  `/usr/bin/google-chrome`; `HONEYCOMB_OUT` sets where screenshots go). Run
  `npm run build` first, then any of:
  - `smoke.mjs`: popup, dashboard, run and stop, settings persist, websites blocked.
  - `features.mjs`: address-bar fallback, badge, closing the window stops the run, backup.
  - `resume.mjs`: kills the worker mid-run and checks it resumes.
  - `e2e.mjs <captures folder>`: the full routine against saved pages.
  - `rel-rewards.mjs`: a live-like fake Rewards page, normal, hidden and stopped.
  - `e2e-search.mjs 3` and `e2e-search.mjs 1`: the automatic loop at 3 and 1 points a search.
  - `search-hidden.mjs`: typing in a throttled, hidden page at a human pace.
  - `search-stop.mjs`, `search-prowl.mjs`: Stop between keys; background rounds.
  - `ui-screens.mjs`, `ui-icons.mjs`: screenshots (made-up data) and icon rendering.

## Not yet verified

Honeycomb has not yet run against live Bing. The page readers are Gingerbread's
live-tuned ones and match its output on the saved pages, but the first real
run should be watched.
