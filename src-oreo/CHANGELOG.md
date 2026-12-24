# Oreo changelog

8.2.0: automatic work runs in its own window.
- Stats, daily set, Keep earning, image search, searches, claims, coupons, orders, redeem reads and goal sync now open in ONE separate browser window that is created without focus and reused for the whole run. The tab being worked on is the active tab in that window, so Rewards pages render for real instead of waiting in a hidden tab. The window is wide (1100px) so Bing serves its desktop layout, and it opens low, at the bottom-right of your window, with about half of it below your window's edge (below the screen when your window is maximised), so it covers as little as it can.
- It never takes focus and never raises itself, so the toolbar popup is not closed by it. Pages you ask to see (Dashboard, Bing Rewards, a redeem page, the confirmed Redeem) still open in your own window.
- The window closes when the work ends, only if Oreo made it and only Oreo's tabs are in it. A tab you drag into it, or a kept pinned tab, makes Oreo leave the window alone. Stop and Pause still leave tabs open as before.
- Closing the window yourself during a run stops the run, like Stop. If a window cannot be made, Oreo falls back to background tabs in your window as in 8.1.2.
- The 8.1.2 timer fix for hidden pages stays, for when the window is minimised or covered.
- Not yet tested on live Bing.

8.1.2: Rewards pages load in background tabs.
- Search points, streaks, the daily set, Keep earning and claims are found again. Since 8.0.1 the Rewards pages open in background tabs, where Chrome runs no animation frames, and the page waits for one before it shows its content. Oreo now gives a hidden Rewards page that step from a timer. Tabs still open in the background, so the popup stays open.

8.1.1: bug hunt. Checked with tests and local copies of the pages, not on live Bing.
- Redeem: several causes of missing gift cards and card values are fixed. Old short lists are read again, a page that loads slowly no longer replaces a fuller list, sold-out cards stay in the list, opening an item waits for a running read, and prices are read after they settle (Arabic pages too).
- Points: balances under 100 are read, a missed read keeps the last balance, and 1,234 claimed points no longer show as 1.
- Goal estimate: a streak finished today is not counted twice, and days without a read count in the daily average.
- Schedule: a time inside quiet hours now runs when they end, and switching the schedule on no longer starts the routine at once.
- Background searches (Prowl) fire as set; their timer used to restart over and over.
- Closing the browser during a read no longer blocks every later run.
- The day is marked done only after a full routine that Bing answered. A browser-start run that finds other work going retries in 5 minutes.
- End of routine: other sites' dashboard.html pages and open redeem pages are left alone.
- Backup works again after an interrupted routine.
- Refresh updates the redeem amounts too. Yesterday's search points are not shown as today's.
- Settings: quiet-hours times save as typed, a quick AM/PM press keeps the typed hour, a popup height under 240 becomes 240, a change that cannot be saved says so, the old Run row is gone, and one tab always stays visible.
- Messages: orders sync, dashboard refresh, a refused redeem, and Run searches pressed while the last one is stopping now say why nothing started.

8.1.0: Settings in expandable categories.
- The long scroll of 14 cards is now eight sections, each with an icon, a name, a one-line summary of what is on, and a chevron: Appearance, Automatic runs, Searches, Tasks and tabs, Goals and rewards, Popup and controls, Backup and diagnostics, Advanced.
- Every setting is still there with the same stored name and default; settings that only matter while a switch is on (Scheduled time, Prowl interval, Searches per batch, Quiet window, Restock check) sit right under it, indented, and dim while it is off.
- All sections start closed; what you open is remembered on this device.
- Headers work with mouse and keyboard (Enter/Space), announce expanded or collapsed, show a focus ring, and slide only when Animations is on (not in Low power mode or with reduced motion).
- Escape the mouse: the "Popup and controls" header never dodges, so its switch stays reachable.

8.0.3: Settings visual fixes.
- Segmented buttons (Mode, Close opened tabs, streaks) and the Backup buttons use the popup font again; "Per step" no longer wraps.
- Scheduled time no longer runs off the right edge (AM/PM was cut off on Windows' wider font); the label keeps its width, the fields are a little narrower, and the control wraps under the label if it still does not fit.
- Sliders (Brightness, Glass blur) have a dark-safe track with an accent fill instead of a white end.
- Accent colours sit in two even rows of four.
- Less empty space under each card title; the note under "Sync goal with Bing" uses hint size and spacing; 12px of space above "Export diagnostics" and above the drag lists (Tabs, Steps, Query sources).

8.0.2:
- The Settings gear is now a real gear (toothed outline, centre hole) in the popup dock and the dashboard.
- Popup: Settings no longer has a Back arrow; it shows the Oreo logo and name like the other tabs, and you leave it with the dock tabs. Run options keeps its Back button. Dock tabs stay clickable with Escape the mouse on.

8.0.1: fixes from first use.
- Tabs: nothing the extension does for you takes focus any more. Stats, claim, daily
  set, keep earning, searches, goal sync, and the finish page all open in background
  tabs, so the popup stays open. Only pages you ask for (Dashboard, Bing Rewards, a
  redeem page, the confirmed Redeem) open in front. Needs: nothing to change.
- Bing Rewards button in the popup top bar and the dashboard top bar.
- Dashboard: no fixed minimum width. It reflows (12 columns, then 2, then 1) with no
  sideways scrollbar down to 360px; Edit layout is for the wide grid only.
- Popup: the area above the dock fades out instead of ending in a hard edge.
- Streaks: one gradient runs across the whole 7-day track.
- Today: Search points and Goal tiles are the same height.
- Run button: paused = amber Play that resumes; its hover pop-up offers Stop run.
  Running = red Stop; its pop-up offers Pause.
- Redeem: a page that shows one value in a background tab is reloaded once and read
  again; the list read waits longer for lazy cards.
- Spacing: Run controls, catalog search row and value rows on the 4/8px scale.
- Glass: new "Solid tiles" switch (on by default). Switch it off and Glass blur runs
  from fully clear (0) to frosted (30); text keeps a soft halo to stay readable.

8.0.0: Oreo = the Gingerbread 6.12.0 engine under a new look. A separate extension
(own folder `src-oreo/`, own id, own zip `Reward Routine Automator — Oreo V8.0.0.zip`,
own updater). Gingerbread stays as it was.
- New look: navy base, violet-to-cyan accents (default theme "Oreo"; the 8 old
  themes and all backdrops still work), solid tiles, solid bar backings, clearer
  faint text, one keyboard focus ring.
- New popup shell: a status chip in the top bar, a "..." menu (Run options,
  Run options, Customize widgets, Refresh stats, developer tools), and a centre
  Run/Stop button in the dock with a progress ring. While a run is going, hover the
  button for a small Pause pop-up; it hides when you move away. Alt+Shift+P pauses
  and resumes.
- New Today: balance + 14-day bars, search-points ring, goal gauge, streak rows,
  live run tile and run log; the points tile has the Updated/Refresh control and a
  "Set a goal" shortcut.
- Reworked Redeem, Activity, Run options and Settings screens; the dashboard gets a
  top bar with the same status chip, solid tiles and the same streak rows.
- Move your data from Gingerbread: Settings > Export backup there, Restore in
  Oreo (Oreo reads Gingerbread backups). Turn Gingerbread's automation off so two
  builds do not run the routine twice. Shortcuts are set per extension at
  chrome://extensions/shortcuts.
- Engine unchanged from Gingerbread 6.12.0. Not yet tested on live Bing.

(Entries below are Gingerbread's history, kept as the engine's record.)

# Gingerbread changelog

Moved verbatim from the comments in `manifest.config.ts` (6.12.0). Newest first. Entries keep their original wording; the lines were `// ` comments.

6.12.0: ported the useful logic of Honeycomb 7.0.0 into Gingerbread; the look stays.
Not yet tested on live Bing.
- More reliable searches: typing is paced by the background worker (so a covered
  or hidden window cannot stall it); if Bing has no search box, the results URL
  is the fallback. Searches are still typed, never URL-first.
- Smarter automatic mode: learns how many points one search pays on your account
  and sizes batches by it.
- Tougher runs: an interrupted routine resumes its unfinished steps, a closed
  routine window is noticed, and a muted/stale run is cleaned up.
- Goal estimate: earning rules source by source, streak history, days and runs
  to go. Settings for goal, streaks and bonuses.
- Redeem browser: browse the Rewards catalog in the dashboard, see what you can
  afford, and save a card as your goal. Optional "Sync goal with Bing" (off).
- Keyboard shortcuts (Alt+Shift+R run, Alt+Shift+X stop): opt-in, off by default.
- Smooth motion: progress bars and bars animate with transforms, as in Honeycomb.

6.9.10: reward/routine icon and clean completion heading.

6.9.9: bounded search recovery, final credited-progress retries, and normal
selected browser tabs throughout. Existing permissions are unchanged.

6.9.8: updating stops being manual. A PowerShell updater ships INSIDE the
extension folder (updater/, copied into dist by a small Vite plugin), and
targets its own parent directory — the folder Chrome loads unpacked is the
folder it was unzipped into, so there is nothing to configure. Run it, and
it finds the newest Gingerbread release, downloads it, copies it over the
old files and deletes the previous version's hashed bundles. A reload click
still remains, and always will: the files land on disk but Chrome holds the
extension in memory and never re-reads the folder, and no API lets anything
press Reload. So the popup's banner area and the routine's finish screen
grow a Restart control that appears only when the folder's manifest.json
version stops matching the loaded one (ADR-024).

6.9.7: the finish clears Bing, and the first search skips the box. The
routine's end now sweeps every bing.com / rewards.microsoft.com tab it can
find instead of only the tabs it captured — the boards and pinned tabs
survive — and the first search of a regular batch loads Bing's results URL
directly rather than typing into the search box. That is the closest an
extension can come to an omnibox search: Chrome exposes no API for the
omnibox and none for the default search engine, so no browser setting is
read or changed (ADR-023).

6.7.18: the grid's polish pass (all user requests, 2026-09-10): the
order row shows its date ONCE (the dim chip beside the Copy button is
gone — "why does the date show twice?"), the defaults return to the old
size tiers (the Run controls rejoin the Order history at the 656px
height — four 160px tracks — "set the default to be the old settings"),
the catalog can't shrink below two tracks (a coin card never fit one —
"the tiles inside it do not show fully"), the sold-out coin card
resolves its amount through the sku PATH (the option hrefs are stored
absolute while the variants' come relative out of the RSC payload; the
raw string match missed and the card fell back to the raw product title
— "why does it show the title, which is Overwatch Coin Digital
Code?"), a drop lands by the CURSOR's grid address instead of the panel
under it (free movement anywhere on the board, empty space included —
the browser's sparse auto-placement is simulated to answer it), a GHOST
cell highlights the exact seat a hovering drag would take, size and
reseat changes ANIMATE (framer-motion layout springs, honoring the
animations setting), the content re-seats itself on the panel's own
width via container queries (the coin cards compact to one column and
slim down, the streak cards go 2×2, the stat tiles flow — "no hidden
items because of the change in width"), the height ceiling rises to
eight tracks ("you can increase the width and height of the grid if
needed"), and a Default layout button beside Edit layout restores the
shipped board (the stored key is dropped, not overwritten).

6.8.0: the dashboard layout is REBUILT from scratch on
react-grid-layout (user request, 2026-09-11: "I do not like the current
layout. And layout handling I want you to start again from scratch") —
the ~500 lines of hand-rolled grid machinery (flowSeats, dropSpot, the
grip pointer math, the ghost overlay, the 6.7.x masonry/columns/tier
systems) are gone, replaced by the engine plus three small pure modules.
PER-TILE DESIGNED SIZES are the heart of the "optimized, not crushed"
ask: every tile declares the sizes it was designed for in a registry
(e.g. orders 2×1 mini · 4×3 regular · 6×4 roomy; catalog 2×1 one-row
lines · 4×2 · 6×2 cards), and the resize grip SNAPS to those — nothing
between steps is reachable, and each step carries its own content
variant (its own JSX, not a squeezed card). Drag by the tile's header,
resize by the Windows-style corner grip, vertical compaction keeps the
board packed, and the board persists as dashLayout {v:2} — the user's
saved arrangement (6.6 masonry and 6.7 grid docs) migrates through the
old flow first. Tiles are one shared React shell + nine components; the
Default layout button drops the stored key so the registry's board
returns.

6.9.0: the scheduled daily run + a user-settable prowl window (user
requests, 2026-09-12): "add an option that will allowe it to run
automaticly on a schedule… the user spicifies the time… disbled by
defualt" — a chrome.alarms `when` alarm fires the startup routine once a
day at the user's HH:MM, surviving evictions and restarts (its own
toggle, default OFF; the master startup switch does not gate it). The
15s confirm is bypassed for scheduled rounds — a time the user set IS
the intent, and an unattended window would auto-cancel every round —
while once-per-day still applies and now says so in the Activity row
when it skips ("the schedule did not run the routine" was that silent
skip plus the confirm eating the first tries). The time edits on a
12-hour face (hour : minute NumberFields + an AM/PM segmented toggle)
but is stored 24-hour "HH:MM". The prowl's interval window is
user-settable too (min/max minutes, 15–45 default, junk-sanitized in
pure prowlWindowMs). Live coverage: scripts/probe-scheduled.js makes
the real alarm fire and watches the routine run (the diag only ever
armed/cleared it), alongside the existing probe-prowl.js.

6.9.1: the search-cap read can no longer answer a promo tile (user
report, 2026-09-13: "the extention read 2 out of 7 insted of 15 out of
15" on a second account). That account's dashboard carries NO
Today's-points card — a current design, not the old one the document-wide
fallback was for — so the read hunted the whole page body and matched the
"Win big when you Bing search… seven days" promo's 2/7 progress ring
(label "Progress for the: Search for 7 days" passes the search and
max>=4 gates). The fallback is gone: no card, or a closed flyout, reads
null — and the real pair ("15/15") comes from the Earn page's flyout,
which the merge already prefers when the dashboard has nothing. Verified
against live captures with scripts/probe-stats-capture.js (new: runs the
real reader over a saved HTML capture).

6.9.2: the scheduled run catches up after a missed fire (user report,
2026-09-15: "when I leave it for a day and the specific time comes, it
does not work" — a close-time test fired, a next-day leave never did).
Chrome NEVER delivers a past-due alarm: if the browser is closed or the
PC asleep at the moment, the fire is dropped, not deferred — and the old
wake path re-armed straight to tomorrow, silently losing the day. Now
every arm records the moment it armed FOR, a re-arm preserves a passed
unhandled moment as a debt day (pure catchUpDecision in pure/schedule.ts,
unit-tested), and the worker wake runs the owed round late — visibly:
"Scheduled — the browser was closed at HH:MM, running it late" — right
after the arming pass (serialized; a race let the catch-up read the debt
before the arming preserved it). Proven live end-to-end with
scripts/probe-scheduled-missed.js (arm → close the browser → moment
passes → relaunch → the round runs). Disabling the schedule clears any
pending debt.

6.9.3: the scheduled run is rebuilt on a periodic HEARTBEAT instead of a
~24h one-shot alarm (user report, 2026-09-22: "the schedule feature does
not work" — the 6.9.2 catch-up patch, still built on the one-shot, did not
fix the real Brave). The root cause was the delivery assumption itself: a
one-shot `when` alarm armed a day out is the exact fragile case the search
watchdog already abandoned for a periodic alarm (core/alarms.ts). Now a
periodic alarm (every 5 min) plus a punctual one-shot for on-time firing
plus every worker wake all funnel through ONE pure check — scheduledDue()
in pure/schedule.ts — which fires the moment the wall clock is at/past
today's time and today has not run yet. Delivery reliability stops
mattering: a dropped heartbeat only delays the round to the next tick, and
a browser reopened after the moment runs the owed round on wake, WITHOUT
any past-due alarm ever being delivered. A synchronous re-entrancy guard
closes the punctual/heartbeat race, the day latches before the run (a
crash can't double-run it) but NOT when busy (so a busy round retries on
the next tick). The debt/arm-moment bookkeeping of 6.9.2 (scheduledArm-
Moment, scheduledDebtDay, catchUpDecision, scheduledFire, scheduledCatchUp)
is all gone. Proven with the rewritten scripts/probe-scheduled.js and a new
heartbeat catch-up probe (no 24h wait — the next-day miss is simulated by
seeding a just-past time with the day unhandled and no punctual alarm).

6.9.4: the shipped DEFAULT_SETTINGS are recaptured from the maintainer's
own live configuration (user request, 2026-09-23: "set the default
settings to my current settings"). Read library-free out of Brave's
"Sync Extension Settings" LevelDB (settings hold only preferences — no
account data). Ten values change from the old baked-in defaults:
startup now runs on launch (startupEnabled true; order stats → dailySet
→ keepEarning → imageSearch → search → claim), tabCloseDelaySec 8 → 4,
scheduledRunTime 09:00 → 00:20, the mouse-escape troll off, theme tokyo,
backdrop cursor glow, accent #8b5cf6, refreshStatsOnPopupOpen off, and
popupHeight pinned to 600. Only fresh installs / never-set keys are
affected — getSettings() still merges a stored blob key-by-key over
these, so an existing user's saved value always wins.

6.7.17: the resize is a DRAG now, not buttons (user request,
2026-09-10: "I did not like how you implemented the height and width
adjustment buttons. I would rather drag them myself, like in Windows.
Also, the width and height steps are too big. Make them smaller") —
every panel grows a corner grip in edit mode (sideways for width, down
for height, diagonally for both), the width steps one column at a time
(1–12 instead of the 4/6/8/12 jumps), and the row track halved to
160px so a height step is half the old one (up to six tracks). The
board also gained top clearance so the fixed Edit layout button and
the gear stop colliding with the first row (user request, 2026-09-10).

6.7.16: the dashboard is a real GRID again with per-panel RESIZE
(user request, 2026-09-10: "the dashboard should be mapped on a grid
layout, so if I want to increase the size of a tile, it will take, for
example, one more row. The resize should allow for width change and
height change. On doing a section getting longer or its width getting
wider, the content also should change alongside that"): twelve columns
a panel can span (↔ cycles a third → half → two thirds → full row)
and FIXED 320px rows it can stack (↕ cycles 1–3, so "one more row" is
exactly one more track); the panels stretch to fill their cells, so
the scrollable lists and the chart grow with the tile. The masonry
columns of 6.7.1 are gone; a stored columns doc is transposed into the
grid's flow order so the user's arrangement survives.

6.7.15: the order number moved BELOW the code (user request,
2026-09-10: "put the order number below the code") — the row reads
title, meta, code + Copy + order date, then "Order no. …".

6.7.13: the order row's green status line is gone (user request,
2026-09-10: "I don't want to see this green text… just remove it"),
and the date under the code is the ORDER date from the card, not the
dialog's expiration date ("the date I want is not the expiration
date, but the order date. Put it under the code in place of the green
text") — the expiration chip is gone too.

6.7.12: no more orphaned sync windows (user report, 2026-09-10: "you
are opening two windows and nothing is being done" — a reload while a
slow rescan was mid-run killed its worker, orphaning the window; the
next press opened a second beside it): the sync remembers its window
id in storage, and the next sync — or the next worker wake — closes
whatever window a dead run left behind.

6.7.11: the history opens in the extension's OWN unfocused window
again (user request, 2026-09-10: "revert that and run the tab in a new
window", after the background-tab attempt — the page never renders its
list on a hidden tab, measured 0 rows in the pipeline harness); the
window is ALWAYS closed when the sync ends.

6.7.10: the detail read gets the time it needs (user report,
2026-09-10: "you are still not giving it enough time") — the read now
fires on the CODE itself, not on the status line that renders long
before it (the old trigger closed dialogs while their codes were still
streaming in); a dialog with no code is read only after 10s of
settled text; the per-dialog budget is a full minute, with a second
rescue press at 24s for a page that slow.

6.7.9: the order history opens as an ACTIVE TAB in the user's CURRENT
window instead of the extension's own unfocused window (user request,
2026-09-10: "open the history tab in the same window not in a new one")
— active because the page only renders its rows on a visible tab (the
old no-rows failure), and the tab is removed when the sync ends.

6.7.8: a Rescan-all button beside Sync (user request, 2026-09-10: "add
a button that will rescan them all") — the forced run re-opens every
order's detail dialog, even the ones already stored with codes, so a
page that changed its codes (or an old parse that stored something
wrong) gets corrected from the live page; the activity line names it a
"Full rescan".

6.7.7: the detail read follows the user's live spec — "before pressing
the view detail button, take the main information from the order item
(title, price, date, order number). After that, press the view detail
button. The detail will not show directly — you have to wait. After the
details load, you will see the code": the wait for the dialog is
patient now (one rescue press after 6s instead of four impatient
re-presses at 2.5s that fought a slow-opening dialog), and the sync is
INCREMENTAL — "if the item is already there, you do not need to sync it
again. Only sync for new items": an order already stored with its code
is never re-read (only the list refreshes for it); a row stored without
a code stays a candidate so a re-sync retries what failed, and the
activity line reports "N already saved".

6.7.6: the detail dialogs actually read again (user: "you are not
getting the data from view details") — the dialog read no longer
depends on the "Rewards details" label matching exactly (a renamed
disclosure made it fire on an EMPTY still-streaming dialog and close
it, losing every code; any collapsed details-labeled button expands
now, and the read waits until the dialog carries the code, the
expiration or the status), the close falls back to Escape when the
labeled Close button is gone, the read happens BEFORE the close (a
synchronous unmount used to leave nothing to read), the prev-doc
merge matches order numbers canonically so codes stored under
pre-6.7.5 polluted numbers are recovered instead of orphaned, and a
detail phase that answers nothing names why in the Activity log (no
dialog ever opened vs. dialogs that opened but read nothing, with the
first dialog's text as the dump).

6.7.5: the View-detail button's label no longer rides into the order
number — the live page glues it onto the END of the order-no line for
some cards (user paste: the row showed "Order no. <uuid>View detail"),
and the old extraction took everything after "Order no. " verbatim; a
trailing "View detail(s)" is now trimmed off every card line before
anything parses it.

6.7.4: the order id appears exactly once and the date survives — the
live page renders a hidden "Order no." twin per card, and the old card
parse excluded only the FIRST order-no line, so a surviving twin was
adopted as the title or the date (user: "I see that you repeated the
order id twice" — and the date never showed, the same bug); the parse
now strips every order-no line and bare uuid line before picking the
title and date. The code's expiration date (the dialog's own
"Expiration Date" line, read all along) now rides beside the code.

6.7.3: the order card completed — the product thumbnail on the left
(the page's own bing.com art, cropped 16:9, self-hiding if the URL
rots) with the text body beside it, and the code + Copy shown DIRECTLY
(user spec: no View-detail press; the code is the point of the row).

6.7.2: the order rows mirror the PAGE's own card layout (user request:
"reread the layout of the items") — the title on its own line, wrapping
to a second like the page's line-clamp-2 instead of being ellipsized
away, and the points | date row left-aligned under it (the old
space-between head jammed the date into the right edge).

6.7.1: free placement and no blank strips — the dashboard's panels live
in three masonry COLUMNS now, each stacked directly under the one above
it (the shared-row grid stretched its rows for tall panels, leaving
empty space above the shorter ones), and a drop lands wherever the
cursor points: any column, any slot — on a panel, between two, or under
the last one (user requests: "there should be no space above a section"
and "I can't move the sections freely").

6.6.0: the dashboard's visual rework (membership medal, big streak cards
with day-dot tracks, interactive Stamp-bonus star drawer, coin balance-vs-
price bars) + the order-history sync (reads rewards.bing.com/redeem/
orderhistory into the dashboard, with each recent order's redemption
code). 6.5.0: the prowl (random 15–45-minute background mini-batches of
2–5 searches, on by default, toggleable) + the dashboard's full-width
rework (no header bar, HTML chart labels). 6.4.0: src-donut parity (redeem
watch + redeem button, coupons, stock-news banners, layout editor,
drag-reorder settings) + the full-screen dashboard. 6.6.8: the orders
sync FIXED (the injection's module-scope helpers died under
executeScript's serialization — every read since 6.6.0 returned no rows;
now self-contained like stats-read, plus the settledUrl wait that rides
out the login.live.com oauth hop) + the dashboard's scroll-capped
activity log and the controls/news re-seat. 6.6.9: every order's detail
dialog read (the 5-row cap left older records codeless; the first row's
press could be lost to a hydration re-render — now settled + re-pressed),
the code's Copy button (expiry display dropped), the orders list
scrollable with no scrollbar like the log, and the catalog + Stock news
back in the left column stuck under the streaks. 6.6.10: the user's
stack, verbatim — Today's streaks, the Overwatch catalog and the Stock
news as ONE VERTICAL stack in the left column, with the Run controls
spanning the stack's rows beside it (next routine row 2 right, Order
history rows 3–4) — plus the orders list capped at ~7 rows (scroll
inside, no scrollbar), and a re-sync never wipes codes an earlier sync
already read (a failed detail dialog keeps the previous code instead of
blanking it). 6.7.0: the dashboard's layout belongs to the USER now — an
Edit layout button makes every panel draggable (drop one on another to
reorder; CSS `order` drives the grid), each gains ↔ (width, 4/6/8/12
columns) and ↕ (height, 1–3 grid rows) size buttons, and the whole
arrangement persists in dashLayout. Since the user places the panels,
they hug their content — no more equal-height stretch.

6.6.1: dashboard polish (user feedback pass) — compact sizes (hero,
chart, streak cards, star drawer), coin-card titles wrap instead of
truncating, the availability timeline and the keep-earning tile are gone,
and every coin card is a button that opens that amount's redeem page
(OPEN_REDEEM_PAGE: navigation only). The Orders Sync button now holds
"Syncing…" until the outcome lands and shows it as a line in the panel.

6.6.2: the coin-card press actually navigates now (the live reader
stores sku hrefs relative — the handler resolves them against the
Rewards origin instead of refusing); card titles show the bare amount
("500 coins"); the ring's pair sits inside the circle and the stat tiles
center their contents; the chart shrinks to a strip; a failed orders
sync spells its evidence dump out in the panel (URL + title + body
text) instead of a hover-only tooltip.

6.6.3: the orders sync verifies where its tab landed (naming a redirect
in the log) and leaves the tab open on a failed read; the chart plots
points EARNED per day at strip size; the coin-card bar note reads in
points ("7,000 / 10,000 pts"); unlabeled/sold-out cards get their amount
from their variant; the catalog no longer spans the full row, the streak
cards compact to one row, the Orders panel sits on the right, and a gear
swaps the dashboard for its own settings surface.

6.6.4: the orders read retries once on the settled page (the suspected
no-rows cause: the page's own post-commit navigation killed the injected
poll while the tab went on to render the real list); the dashboard's
panels hug their content (no stretched empty space), the streak cards'
width ends at their last day-dot, the progress bars paint a visible
recessed track (the old track was the card's own background, so the bar
read as one color), the coin cards compact to the streak tiles' scale,
the Orders panel stands two grid rows tall with six rows, and the chart's
min/max labels sit inside its strip.

6.6.5: the user's three-column dashboard layout — Balance, Points
history and a full-height Activity log across the top; below them the
streaks-over-catalog stack on the left, the Order history in the middle,
the Stock news at the bottom. The streak cards go 2×2 in the narrower
left column.

6.6.6: the orders sync opens its tab in the FOREGROUND (the no-rows
failure's surviving suspect: the page defers rendering its rows until
the tab is actually looked at, so a background tab never renders them),
the dashboard's panels go back to equal heights that fill their row
with bodies that stretch inside, the streak cards return to 1×4 (2×2
only when the window is thin), the points history becomes a histogram
(one bar per day of earned points, honest zero baseline, last day
accented), and the run controls + the next-routine plan join the
dashboard as panels ported from the popup's Run/Today views.

6.6.7: the Order history moved directly underneath the Activity log
(the log is a plain row-1 panel again — no more full-height column), and
the orders sync opens its page in the extension's OWN unfocused window
instead of navigating the user's tab — the page renders as visible
there (the no-rows fix: a background TAB stays hidden and never paints
its rows) without stealing focus, and the window is ALWAYS closed when
the sync finishes, success or failure.
