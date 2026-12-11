# 03 · Features and logic

## Core numbers per item: `calcItem(it)`

```
delta = exchDelta(it.name)            // planned exchanges, see below
have  = it.have + delta               // "effective Have"
proj  = have + freeRate(it) * days()  // Projected on SvS day (can be negative)
have  = max(have, 0)                  // for % and Remaining only
pct   = tgt > 0 ? have / tgt : null   // progress (can exceed 100%)
raw   = tgt > 0 ? max(tgt - have, 0) : 0    // "Remaining"
left  = tgt > 0 ? max(tgt - proj, 0) : 0    // "N short by SvS day"
ok    = tgt > 0 ? proj >= tgt : null        // on track / behind
```

- **Bought packs are already inside Have** (members add what the packs gave them), so packs are never added again. This decision dates from 27 Sep; before that, packs were counted twice.
- `days()` = days from today to `settings.next_svs`. If the date is missing it assumes 30 (with a banner); if it has passed, 0 (with a banner).
- Everything downstream uses `calcItem`: the Backpack table, filter chips, the stats strip, the Dashboard, pack scoring and the matrix "Still short" row.

## Free income per day (measured)

- Every Backpack or pack-count save calls `noteSnapshot()`, which upserts one `stock_history` row per member per day (later saves the same day replace it): `have` = {item: Have} (raw Have, **not** including exchanges), `packs` = {pack_id: bought}.
- `recomputeFree()`: for each item, from its first snapshot to its latest within the last 90 days (`FREE_WINDOW_DAYS`):
  `rate = Σ max(0, rise in Have between consecutive snapshots − items delivered by packs bought in that step) / days`. Only rises count, so spending never cancels earned income (changed 2 Oct 2026; before, it was first-vs-last snapshot, which dropped to 0 after spending).
  Pack deliveries use **today's** `pack_contents` × the change in pack counts, so correcting a pack's contents later applies to both ends of the window alike.
  Only positive changes in each pack counter count as purchases. Counter reductions/resets contribute zero; they cannot create free income. Speedup contents are converted from hours to days before subtraction for all six Backpack speedup items.
  This remains an estimate: unrecorded purchases, corrections, exchanges, spending between snapshots and delayed card rewards cannot be identified from stock snapshots alone. The tooltip shows counted positive gain / elapsed calendar days and the first/last dates. Missing dates still count in elapsed time; untouched items may contain carried-forward values from a different item's save.
- An item needs at least 3 days of span (`FREE_MIN_DAYS`). Before that, `freeRate` falls back to `user_items.free` (shown faded, "starting estimate").
- `renderFreeNote()` explains the measuring state above the Backpack table.

## Backpack (`renderStock`)

- Hero Widget item names display a generation label from `WIDGETS_DATA.heroes`; the stored item names and targets remain unchanged.
- Steel's section follows Fire Crystal materials in the display order; saved item IDs are unchanged.

- Hero Shards displays only the 19 Gen 1–6 mythic heroes and generic Mythic Hero Shards. Epic/rare rows remain stored and included in stock snapshots; only their Backpack rows are hidden.

- Grouped by `grp`, with foldable headers (a fill bar shows how many items have Have > 0).
- Columns: icon, item, Have (input), Target (input), Remaining, Progress (bar + %), Free/day, Projected, Status pill (on track / behind / no target) and "N short by SvS day".
- Filter chips: All / Behind / On track / No target (`data-state`), plus search.
- **Planned exchange rows** (`tr.xch`) sit under each "to" item, one per exchange in `EXCH`:

  | id | Give → Receive | give:get | Max per week (quantity given) |
  |---|---|---|---|
  | charm-g2d | Charm Guides → Charm Designs | 2:1 | — |
  | charm-d2g | Charm Designs → Charm Guides | 2:1 | — |
  | plans-amber | Design Plans → Lunar Amber | 10:1 | 500 |
  | plans-polish | Design Plans → Polishing Solution | 1:3 | 500 |
  | alloy-polish | Hardened Alloy → Polishing Solution | 200:1 | 500 |
  | plans-alloy | Design Plans → Hardened Alloy | 1:300 | 500 |
  | polish-alloy | Polishing Solution → Hardened Alloy | 1:50 | 1,000 |
  | polish-plans | Polishing Solution → Design Plans | 10:1 | 50 |
  | alloy-plans | Hardened Alloy → Design Plans | 1000:1 | 50 |

  - The member types the number of "from" items they plan to give. `exchQty` caps it at `limit` (input `max`, plus a toast if they type more). `exchLots = floor(qty / give)`: received = lots × get, given = lots × give.
  - `exchDelta(name)` = Σ received where `to == name` − Σ given where `from == name`, over all exchanges. An item used in several exchanges (Design Plans feeds three) gets all of them.
  - Row text: `Exchange [from-icon] [input] » [to-icon] +N   give:get · Max L/week · <from> −given   [Reset]`.
  - Notes: a red warning when the total given of an item exceeds its Have + free income; an odd-leftover note; otherwise, once filled, "Planned, not yet traded. Reset it once you have traded in game and updated Have." **If a member updates Have after trading but keeps the entry, the trade is counted twice.**
  - Saved per member in `user_exchanges` (upsert on `user_id, xid`). `loadExch()` fails silently.
  - Not included: Charm Secrets (the 40:1 charm exchanges), because it is not a tracker item.
  - **Pending question**: does the in-game weekly limit cap the quantity given or the quantity received? The code assumes **given**.

## Things to buy (`renderPacks`)

- Default view is grouped by pack section (`sec`) and group (`grp`), each foldable. Clicking a sortable header switches to a flat sort (name, price, bought, pack value, best item, verdict); "✕ Reset sort" goes back to grouped.
- Columns: icon, name (+ occurrence), price (× the member's currency rate), **Bought** (input = packs already bought), best item for you, pack value bar, best-item bar, verdict pill.
- **Scoring (`calcPack`)**:
  - For each item in the pack (except Gems) that the member still needs (`raw > 0`) and that has a `baselines.usd`: `value = qty × usd / price`. The best one is `best` and `iv = best value × 100` (%).
  - `pv` = `packs.pack_value` (from Torxim).
  - Verdict: if nothing is scoreable, `pv ≥ 150` → Must buy, ≥ 100 → Worth checking, > 0 → Last resort. Otherwise `iv ≤ 0` → "—"; `pv ≥ 150 && iv ≥ 120` → **Must buy**; `iv ≥ 120` → **Item buy**; `pv ≥ 150` → Worth checking; else Last resort.
- Chips: All / Must buy / Worth checking / Bought (n).
- Moonlight Festival packs are "Event pack" (not scored; bought count limited, see `bind()`).

## Pack contents (`renderMatrix`)

Pack × item grid of quantities, with a first "Still short" row (`raw` per item). Columns are the items that have a baseline, plus any Moonlight item.

## Backpack export

- The **Export** chip in the Backpack toolbar opens `#export`, a full-screen dialog holding one canvas. `xpItems()` takes every item with a target (via `calcItem`): `met` when Have ≥ Target, `behind` when not met and the projection falls short. "Behind only" keeps just those.
- `xpRender()` sizes the canvas to the screen shape (1080 px wide, aspect clamped 0.6 to 2.4), then picks the fewest columns (3 to 16) whose rows fit the height, so cards are as large as possible and all show without scrolling. Each card: game icon (`ITEM_ART`, emoji fallback), Have (green when met, red otherwise), Target. Numbers from 100,000 are shortened (`123.5k`).
- Save downloads the PNG, Copy uses the async clipboard (needs HTTPS and a supporting browser), Share appears only where `navigator.canShare` accepts files. The status line is inside the dialog because the toast sits below the top layer.

## Dashboard

- **Stats strip (`renderTop`)**: Targets met (met/with targets, behind count), Average progress (capped per item at 100%), Spent so far (Σ price × bought, in the member's currency), Packs bought (count, and how many packs are "Must buy"), Days to next SvS.
- **Cards (`renderDash`)**:
  - Closest to target: top 5 open items by %.
  - Furthest behind: the bottom 5 of the rest. Ties at 0% are ordered arbitrarily (known).
  - Biggest gaps by value: raw × baseline USD.
  - Best buys for you: top 5 packs by `iv`.
  - Met targets drop out of both rankings.

## Buildings planner

The Buildings planner stores each completed FC sub-stage as an integer: FC 6 is 30, FC 6 · 3/5 is 33, and FC 7 is 35. Costs sum the remaining catalogue steps from current (inclusive) to target (exclusive). Partial labels use the completed FC level (`floor(stage/5)`), with the first four stages after Level 30 shown as Level 30 · 1/5 through 4/5. Saved partial-level choices made before 16 Oct 2026 should be reviewed because the old labels were one FC level ahead; their stored numeric stages were not changed.

## Hero Gear planner

Upgrade planner → Hero Gear plans Enhancement and Mastery Forging for the four gear pieces in each set. Its material totals and SvS points exclude Widgets. Legacy widget levels remain in saved account plans so editing a gear plan does not erase earlier data, but they are not shown or used by this planner.

## Widgets planner

Upgrade planner → Widgets covers all 19 mythic heroes in Gen 1–6, shown in six generation tabs with Gen 1 selected initially. Each hero has a current widget level and target level from 0 to 10. The planner shows the cumulative cost difference, the corresponding Backpack Have and shortfall, and total SvS points. The plan is saved in account metadata as `fox_widget_plan`. Push to Backpack previews the per-hero target quantity and updates only heroes with a positive planned upgrade. See `docs/widgets-notes.md` for the roster and source values.

## Pets planner

Upgrade planner → Pets covers the 14 WoSTools pets across five rarity tiers. Choose current and target levels, including the separate unadvanced and advanced states at each tenth level. The planner sums Pet Food, Taming Manuals, Energizing Potions, Strengthening Serum, and advancement score. Common and Advanced Wild Marks can be entered as planned SvS spend. It estimates how many custom chests would cover missing advancement materials and warns when the previous pet does not meet an unlock requirement. Push to Backpack sets positive material targets to the full plan costs without changing Have. The plan is stored in account metadata as `fox_pet_plan`. See `docs/pets-notes.md` for source, examples, and limits.

## Experts planner

Upgrade planner → Experts. Relationship and skill levels for the 11 Dawn Academy Experts, including Justus in Gen 3, totals for Books of Knowledge, sigils, Affinity, learning time and SvS points (sigils and books only). Push to Backpack sets Books, each Expert's own sigils and the General Expert Sigils still uncovered. Full rules and reference checks: `docs/experts-notes.md`.

## Languages (English, Spanish, Turkish, Norwegian, German)

German uses `de` and the fifth catalog column. Literal matches are checked before numeric templates, so dated updates and numbered labels translate too. Embedded standalone tools (including map planners) retain their existing English interface. German headings wrap and War Academy tabs wrap on narrow screens.

- A language menu sits at the top of the hero and in the footer. The choice is kept in `localStorage['fox-lang']`; on a first visit the browser language decides (es, tr, de, nb/nn/no, otherwise English). Nothing is stored in Supabase.
- `i18n.js` never touches `app.js`. It walks the page, and for each text node and each `placeholder`, `title`, `aria-label`, `alt` and `data-label` attribute it looks the English text up in `i18n-data.js` (`window.I18N_ROWS`, one row per text: English, Spanish, Turkish, Norwegian, German). A MutationObserver translates whatever the app renders later. The English original is remembered, so switching back is exact.
- Matching is on the exact English text with whitespace collapsed. Numbers in a text are written `{n}` and a month after a day is `{m}` (for example `{n} {m}` for 5 Oct); keep them in the same order in every language. A text with no row stays English, so a partly translated page is always safe.
- Left in English on purpose: item names, building names, gear piece names and other in-game terms (the site joins data by item name), names and demo data, and a few help paragraphs whose sentence is split across inline tags.
- CSS-generated text cannot be translated by the observer: the phone labels come from `data-label` attributes (handled), and the Chief Charms "Upgrade cost" label has per-language overrides at the end of `style.css`.
- Norwegian is Bokmål (`<html lang="nb">`). The translations were drafted by Claude and still need a read-through by native speakers.
- **When you add member-visible text**, add a row to `i18n-data.js` (es, tr, no, de). Prefer wording that works for 1 and for many (`pieces: {n}`) over a plural form.

## Reference tab

Next SvS date and MUR rate (read-only for members; an admin also sees a date picker and Save under them, which calls `set_next_svs()` and reads the date back before saying Saved), **My name** (edits the auth metadata name and the profiles copy), **My password** (see Auth), **My currency** (presets or a custom symbol and rate, saved to the profile), and the baseline value list.

## R4 roles

- Every task row shows assignment coverage: red for zero assigned R4s and orange for exactly one. The count includes both Main and Assist roles; tasks with two or more keep the normal style. A numeric badge makes the status readable without relying on color.
- `r4_members` (names) × `r4_tasks` (grouped into fixed `R4_SECTIONS` in order, then any other section). Each cell is the member's role for the task.
- **View**: ✓ orange = Main, ✓ grey = Assist. Each task row also shows "Main …, Assist …", its frequency and remarks, and its UTC time with the viewer's local time below. Search covers task names and people.
- **Workload cards** (`#r4-load`, under the table): one card per R4 with Leads N and Backs up M. Tapping a card sets the search to that name (and scrolls up); tapping it again clears it.
- **Edit roles** button (visible to `R4ED`):
  - R4 editor (`profiles.r4_editor`): may only cycle tick boxes, none → Main → Assist → none. Each change is saved by `set_r4_role` for that single cell (concurrent edits on different cells do not collide).
  - Admin: the same, plus inline text inputs (name, frequency, remarks, UTC time), Add task per section, × remove task (confirm), ▲▼ move within a section (`r4Move`: swap, then renumber the section's `sort` from its lowest value, saving only the rows that changed), and a "Manage the R4 list" card (rename, remove with confirm, add).
  - Table classes: `.adm` = tick editing (chips on phones), `.full` = admin editing.

## Fortress rewards alliance ranking import

New drafts start with all 100 members from the 11 December 2026 Power Rankings. Existing drafts merge those rows by name and mark members from the older built-in roster as excluded if they are absent from the complete ranking. This update preserves their saved allocation entries and leaves manually added names in the draft.

Set **Contribution** to **Max** for members who should receive the per-player limit from each reward pool when you select **Distribute by contribution**. Roles R1–R5 are independent of contribution. Existing Max roles move to Max contribution and recover the member's alliance role where available.

Paste an export under **Members → Import alliance ranking**, review the list, then select **Apply ranking**. The import matches names case-insensitively after Unicode NFC normalization. It preserves reward allocations, contribution, exclusions, and the Max distribution role. Members missing from a partial scan stay in the roster. The draft is saved in the current browser for the signed-in account.

Export format: `{"format":"fox-alliance-ranking","version":1,"members":[{"rank":1,"name":"SuperR","role":"R2","power":1037072225}]}`. Each entry needs a unique position and name, an alliance role from R1 through R5, and a positive integer power. Merge overlapping screenshots and review ambiguous names in the scanner before exporting.

## Foundry planner (R4 and admin only)

`foundry.html` is a self-contained page (its own CSS and JS, map image embedded as base64) loaded in an iframe by `mountFoundry()` the first time the Alliance → Foundry planner tab opens. Access follows `FORTRESS_ACCESS` (admin or `profiles.r4_editor`), like Fortress rewards. Nothing is stored in Supabase: each viewer's plans live in their own browser (`localStorage`, keys `fox-foundry-war-room-v4-L1` / `-L2`, plus `-legion` for the selected legion), so plans are shared between R4s with the "Copy plan code" / "Load pasted code" buttons.

- Legion 1 and Legion 2 each have a separate plan. Three phases (0–15, 15–30, 30–60 min) each have their own drawings, building ownership and note box.
- Tools: Select (tap a building to cycle FOX → Enemy → Nobody; drag to box-select; Ctrl+C/V copy and paste across phases), Attack and Route arrows (colour, four sizes, text along the arrow, draggable end dots), Pen, Text, Erase. Players are placed from the team lists (⭐ rally leaders full size, others half size) and are always drawn above arrows.
- Create plan builds a text plan per phase (FOX buildings, closed buildings, rally leaders with their target building and the players closest to them, loot gatherers, notes, team list) and one JPEG with the three phase maps; both download as files.
- Since 2 Nov 2026 it has the same tools as the Canyon planner: Path (L) and Dotted (D) polylines ending with an arrowhead, a dark outline on arrows and paths, a "White mask" slider (per viewer, `fox-foundry-war-room-v4-mask`), a draggable notes box (position saved in the plan), mouse-wheel zoom with right/middle-button pan and −, + and Fit buttons, rally leader markers at 70 %, and an editable Create plan text (split per phase line by line; Rebuild from map discards edits).
- The page is English only: `i18n.js` does not reach inside the iframe.

## Canyon planner (R4 and admin only)

Select map elements and use Bring to front or Send to back in the Plan card. The order applies to the current phase and is kept in browser saves, plan codes, and JPEG exports. Undo restores the previous order. Plans with no custom order still draw markers above other annotations.

The roster has four teams (A–D). Tap a player to move them between teams, cycle their role (rally leader, loot gatherer, regular player), or place them on the map. Team and role changes update that player's existing markers across all phases. Three-team saves and plan codes still load with Team D empty.

Curved dotted (C) creates a quadratic arrow in three taps: start, control point, end. Use Select to drag the endpoints or the yellow control diamond. Straight and curved arrows use the same sketch style in the editor and JPEG export.

`canyon.html` is the Foundry planner adapted to Canyon Clash, loaded by `mountCanyon()` with the same `FORTRESS_ACCESS` gate. Board 1000 x 738 on the Lost Canyon map (embedded JPEG). 94 buildings: S1–S31 (Stormrage, left), F1–F31 (Flameguard, right), I1–I31 (Iceguard, bottom) and the Frozen Citadel; points per minute Bastion/Fortress/Citadel 1,800, Cluster of Ruins 600, Ruins 180, Stronghold/Airport 60. Phases 3–20, 20–40, 40–60 min; Fortresses open at 20:00, the Citadel at 40:00. "Our territory" sets where FOX starts and labels the other two Bastions ENEMY. Path (L) and Dotted (D) draw polylines that end with an arrowhead: tap to add points, tap the last point again or press Enter to finish. Create plan text can be edited before saving; the JPEG follows the edited text and Rebuild from map discards the edits. Scroll to zoom towards the cursor; drag with the right or middle mouse button to pan; −, + and Fit buttons in the toolbar. Rally leader markers are drawn at 56 % and regular players and loot gatherers at 40 %. The phase notes box can be dragged anywhere (position saved in the plan). A "White mask" slider (0–90 %) fades the map image under the drawings; it is saved per viewer (`fox-canyon-war-room-v1-mask`). Plans live in `localStorage` under `fox-canyon-war-room-v1-L1` / `-L2` (plus `-legion`).

## Layout planner (every member)

Alliances (since 10 Nov 2026): each layout carries its own list `{id, tag (≤ 4 letters), name, color}` (the Alliances card: colour picker, tag, name, remove when unused, Add). FOX and NGT keep the ids `fox`/`ngt` and their historic HQ colours; flags placed with the former "Other" button keep `other` and appear as alliance OTH. The toolbar picker sets the alliance of new flags and HQs ("+ Flag", "+ HQ"), and their two locks act on the picked alliance (keys `flag-<id>`, `hq-<id>`). Flags show their alliance's tag and colour, HQs "<tag> HQ"; a city belongs to `e.al` or to the alliance whose ground covers it most, and is "outside" when its own alliance's ground does not cover it. Every alliance's ground blocks the others in Generate. Generate plans only the alliances that have players on at least one trap slider: their unlocked cities are replaced and, when rebuilding, their unlocked flags removed; any other alliance (a neighbour mapped from screenshots, or traps set to 0) keeps its cities and flags. The list is saved with the layout (account, browser, undo, `FOXLAYOUT:` codes). WOS Nerds links know two alliances: the first is "main", the second "farm"; flags and HQs of any further alliance are left out and the copy action says so. Export JPEG renders the complete layout into a 2400×1600 image fitted to all elements at the current map rotation, regardless of the current viewport. Selection and placement previews are excluded.

The Layout planner opens the shared Actual map. All signed-in members can view it. The map owner and R4 editors can save through the shared map RPC. Layout codes and WOS Nerds links can be imported from the editor.

- Map items: cities (2×2), FOX and NGT flags (1×1, territory 7×7), Bear Traps (3×3), FOX and NGT HQs (3×3, territory 15×15), nodes (2×2) and obstacles. Each kind can be locked; locked items cannot be moved, deleted or cleared. Select area, Ctrl-click, copy and paste, undo, rotate the view in 45° steps, and X:Y entry in game coordinates (anchor X:411 Y:530 by default).
- Each city shows its march time to the nearest trap of its alliance: `ceil(5 + d·1300/(1300+d)·20/11)` seconds, with `d` the distance between the city and trap centres. Red cities are outside their alliance's territory; overlapping territories are shaded.
- Generate seats the number of players set on each trap's slider (default 30) as close to the trap as possible, only on ground covered by that alliance. It starts from a pinwheel spiral of complete rings, then every city slides to the closest free spot (farthest first) until nothing moves. A banner in the way slides into the tile the city leaves, or is replaced by up to two banners elsewhere. Banners no city needs are dropped, except those within 5 tiles of a trap, which fill tiles no city fits. Banners never touch the other alliance's ground, and locked items never move.
- "Load joint plan" and "Reload starting map" load templates into the editor. The shared map updates when an editor saves.
- [Map Sync](map-sync.md) lets the owner scan cities, flags and the reference HQ in Companion. The site refreshes the shared map while it is visible.
- Globe buff (10 Nov 2026): the selected city's "Globe buff" box sets `e.globe`. The globe boosts the 8 city spots around it, the 6×6 square of 3×3 city spots centred on it (`globeZone()`); a city counts when it stands fully inside. The map draws that square dashed yellow, a globe sign on the globe city and a yellow dot on each boosted city; the selection card lists the boosted cities (or the globe boosting the selected one), the list tags it "globe" and the search finds "globe". Saved with the layout and in `FOXLAYOUT:` codes (city row index 6); copy and paste keep it; WOS Nerds links cannot carry it. Several globes may coexist.
- The page is English only: `i18n.js` does not reach inside the iframe.

## Members (admin only)

- Lists every profile: name (+ admin pill), signed up, last seen ("just now", "1 week ago", …), status pill (active today / this week / quiet / gone quiet), and an **R4 editor** toggle chip (not on admin rows) that calls `set_r4_editor`.
- **No emails are fetched or shown.** Search is by name. A nameless member shows as "Unnamed member".
- The database refuses the list to non-admins (RLS), whether or not they find the tab.

## Auth

- Sign in, create account (in-game name, email, password ≥ 8), sign out. Signup confirmation is off (`mailer_autoconfirm`).
- **Forgot your password?** calls `resetPasswordForEmail(email, {redirectTo: origin + pathname})`, with a neutral message ("If … has an account, a reset link is on its way. Check your spam folder too.").
- **Return from the email link**: `boot()` reads `#…type=recovery` before the client clears the hash, sets `SKIP_NEWS`, loads the app, then `openPasswordBox()` (opens Reference, focuses `#newpw`, shows "Choose a new password to finish resetting it.").
- `#error_description=…` (for example an expired link) shows on the sign-in screen.
- **My password** (`#newpw`, `#pw-save`, Enter works): `SB.auth.updateUser({password})`, minimum 8 characters.
- Email delivery itself depends on Supabase SMTP and URL configuration: **not verified** (see open items).

## What's new

- `UPDATES` (newest first) holds `{id, date, title, points[]}`. On load, if the newest id differs from `localStorage['fox-news-seen']`, a modal lists the unseen entries. Closing it marks the newest as seen. The footer link "What's new on the tracker" reopens the full list.
- Current newest ids: `2026-10-02-freeincome`, `2026-10-02-r4load`, `2026-09-29-exchmax`, `2026-09-28-exchange2`, `2026-09-28-password`, `2026-09-28-r4order`, `2026-09-28-ticks`, `2026-09-28-r4ed`, …
- Write entries for members: plain English, what changed and what to do, two or three bullet points at most.

## Other behaviour

- Saving status shows in `#sync` and as toasts ("saving…", "saved", "Not saved — check your connection…").
- Folded groups are remembered in localStorage (the `FOLD` and `PACK_FOLD` keys).
- Headroom: on phones the header slides away when scrolling down past 90px, and comes back on any upward scroll of more than 5px.

## Rendering and memory

Tables and upgrade planners render on first opening. Data changes invalidate all views, but only the active panel is refreshed immediately. Hidden views refresh on their next visit. This avoids rebuilding the pack matrix and six planners for every stock edit.

### Foundry curved dotted arrows

Curved dotted (C) uses an exact quadratic curve with one yellow control point. Tap start, control and end to finish automatically. Select exposes two endpoint handles and one control diamond with guide lines. Attack, Route, Path, Dotted and Curved dotted share a pencil texture, double stroke and outlined arrowhead; interaction geometry remains precise. Image exports use the same renderer and texture definitions.

New curves store three points with curveMode: 'quadratic'. Older waypoint curves display as a single quadratic using their endpoints and middle waypoint; the original saved points remain intact. Editing an older curve retains its original points in originalCurvePoints before converting it. Copy/paste, undo, phase/legion storage and plan codes retain the new properties.
