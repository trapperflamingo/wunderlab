# How WunderLab is put together

One set of screens and lab rules runs in three places. Only the platform
layer differs.

| Where it runs                                  | Data kept in                                       | Platform code                         |
| ---------------------------------------------- | -------------------------------------------------- | ------------------------------------- |
| Desktop app (Linux now; Mac and Windows later) | SQLite file + photo files in the app's data folder | `src/platform/desktop/`, `src-tauri/` |
| Hosted prototype on Claude                     | Claude's hosted database and file storage          | `src/platform/claude/`                |
| Phone app (iPhone, planned)                    | Not built yet                                      | —                                     |

## Source layout

```
src/
  core/       record types and rules that need no stored data: dates, ids,
              escaping, the merge rule
  data/       storage interface (storage-port.ts), in-memory store, loaded
              lab state, undo, stock log, input cleaning, lab access
  lab/        lab rules over the loaded lab: units, timelines, tasks,
              cultures and recipes, batch codes, the lab's lists, demo data
  ui/         screens, dialogs, menus and event handlers
  platform/   one storage adapter per host; index.ts picks one at start-up
  styles/
src-tauri/    desktop app: Rust code for the database, photos, backups and Wi-Fi sync
tests/
  unit/       calculation and merge tests (Vitest)
  e2e/        prototype tests with simulated people and devices (Playwright)
  desktop/    real desktop app on WebKitGTK (tauri-driver)
  fixtures/   sample data saved by an earlier version
```

## Rules worth knowing

- **Nothing is written before saved data has been read.** Each adapter's
  `ready` resolves only once the stored records have arrived.
- **Every edit carries `updated_at`.** When two copies of a record meet
  (Wi-Fi sync or a transfer file), the newer one wins. A deletion counts as an
  edit at the time it was deleted. See `src/core/merge.ts` and
  `src-tauri/src/store.rs`.
- **Stock is a starting amount plus a log of changes** (`data/stock.ts`), so
  changes made on two devices both count. Each entry names its unit. Changing an
  item's unit counts it afresh: `base_at` says when, and entries up to then no
  longer count. Undoing a use leaves its entry at 0. Neither deletes entries, or
  a merge with an older copy would bring them back.
- **A recipe keeps the unit it was written in.** `recipeNeeds()` converts to the
  stock item's unit; when the two don't convert (grams and bags) nothing is taken
  and the screens say so.
- **Deleted records go to Recently deleted** (`trash`), which also tells other
  devices about the deletion. After 60 days an entry keeps only the fact of
  the deletion (`pruned`), so an old transfer file still can't bring the
  record back. Undoing a new record leaves a hidden entry (`undone`) for the
  same reason.
- **Old stock history is carried forward.** Once a day (`data/housekeeping.ts`)
  each item's stock log entries from before the start of the month six months
  back are added into one entry, `stk_roll_<item>_<month>`, marked
  `rolled_before`. Every device makes the same entry, and the merge skips
  entries an existing carry-forward already counts. Entries for items that are
  gone for good are removed. On the desktop, photo files no record uses (and
  older than a day) are deleted at the same time.
- **Undo is a new edit.** Restored records get a fresh edit time so the undo
  wins the next sync. If another device changed those records since, undo
  asks first (`undoLast()` in `data/undo-last.ts` reports it; `runUndo()` in
  `ui/feedback.ts` asks). `data/undo.ts` only keeps the record of changes.
- **Stored text is never trusted as HTML.** Records are cleaned on load
  (`data/sanitize.ts`). Every screen and window builds markup with the
  html`…` template in `ui/html.ts`, which escapes every value unless it is
  itself html`…` (a `SafeHtml`). Helpers that make markup return `SafeHtml`,
  so they drop straight into a template. Markup reaches the page only through
  `setHtml()` / `appendHtml()`, and `openModal()` takes only `SafeHtml`.
  `flag(on, 'selected')` writes a bare attribute; `joinHtml()` joins pieces.
  `raw()` is for markup the app builds itself and is allowed in four files
  only (icons, the notes renderer, Today's button attributes, `html.ts`).
  `tests/unit/code-rules.test.ts` fails on a stray `innerHTML =`, `esc()` in
  screen code, an extra `raw()`, or an `any` type; the e2e test "stored text
  never acts as markup" fills every field with booby-trapped markup and opens
  every screen.
- **Buttons, fields and forms are wired by name.** Markup says
  `data-action="…"` (or `data-form="…"` on a form); `ui/events/*.ts` register
  what each name does with `onActions` / `onForms` from `ui/actions.ts`, and
  one listener per event type looks the name up.
  `tests/unit/actions.test.ts` fails if a name in the markup has no handler or
  is registered twice.
- **Redraws happen in place.** A screen still builds all its markup, and hands
  it to `drawScreen()` (`ui/draw.ts`). If that screen is already showing,
  `ui/morph.ts` changes only what differs, so focus, cursor, selected text,
  scroll positions and loaded pictures stay. A different screen replaces the
  old one. Windows are still built fresh with `setHtml()`.
  - **Unchanged rows and cards are skipped** (`ui/pieces.ts`). A template that is
    one element with a `data-key` (nothing before or after it, and the key in
    its opening tag) is a piece. The page remembers the markup each piece was
    drawn from and leaves it alone while the new markup is the same. Any other
    change to the page is noticed and cancels that. Nothing to do but give the
    key; `tests/unit/pieces.test.ts` checks it against full rebuilds.
  - **Outside the screen** (menus, counters), write with `setText()`,
    `setClass()` and `setAttr()` from `ui/dom.ts`: writing the same value again
    makes the browser lay out the page for nothing.
  - **List rows need a key:** `data-key="${record.id}"` on the row, so it stays
    the same row when others are added, removed or re-sorted. Keys only have to
    differ within one parent. Without one, elements are matched in order by tag
    and first class. Give two different panels in the same spot different keys
    too (as the Genealogy tabs have), or one inherits the other's scroll.
  - **Fields** show what the app holds after a redraw. The exception is a field
    being typed in that the app doesn't read on every keystroke (no `input`
    action): its text is left alone until it is finished.
  - **Elements outlive a redraw,** so in a screen attach a listener with
    `el.oninput = …`, not `addEventListener`, which would pile up.
  - `ui/keep-place.ts` is only a safety net: it puts focus back if the focused
    element had to move or be replaced.
  - Tests: `tests/unit/morph.test.ts` (random pages must end up the same as a
    full rebuild) and the e2e test "on every screen, a redraw in place matches
    drawing it from scratch".
- **Windows hold focus.** `openModal()` / `showConfirm()` in `ui/feedback.ts`
  call `ui/dialog-focus.ts` after drawing: it gives the box its role
  (`dialog`, or `alertdialog` for confirmations), names it by its
  `.modal-title`, moves focus to the first field (or first button), makes the
  rest of the page `inert`, and keeps Tab inside. Closing gives focus back to
  the control that opened it. A confirmation sits above a window, and Escape
  closes only the top one. Start every window with `modalHead(title)`, or
  `modalTop(…)` holding a `.modal-title` (`ui/components/form-parts.ts`).
- **Problems show at their field** (`ui/form-help.ts`). Put `required`, `min`,
  `max` or `step` on the field and tie its label with `for`; the asterisk,
  the "* Required" note, the message and the focus follow by themselves, and
  spaces alone don't count as filled in. `data-missing` sets a better message
  for an empty field. For a check made while saving, call `stopAt(field,
message)` instead of showing a pop-up. Settings rows draw theirs with
  `badField()` and `rowError()`, looked up by id or key, not by object: after
  a save the settings are fresh copies.
- **Messages** (`showToast()`, drawn by `ui/messages.ts`) show one at a time
  in `#toast-root`, a polite live region. With Undo: stays until used, closed
  or followed by another. An error stays 10 seconds, a plain one 5; the clock
  stops under the pointer or focus. Notices nobody asked for (tasks due, back
  online) use `showNotice()`, which waits its turn.
- **Clickable cards and rows** hold a `.cover-btn` button that fills them
  (parent class `.has-cover`), with their other buttons above it. Never put
  `data-action` on a plain element: the e2e test "photos, tree rows and every
  control…" fails on it, and on any control without a focus ring.
- **Buttons and filters:** at most one `.btn-primary` showing per screen (an
  e2e test counts them); others are `.btn-emerald-soft` or `.btn-secondary`.
  A page button the phone's + already offers gets `.in-plus`, which hides it
  on phones. Filters use `filterChip()` in a `.chip-row`, never a button.
- **Slow work** runs inside `withWait('Saving the workbook', work, { button })`
  (`ui/waiting.ts`): nothing for the first 0.4 seconds, then a strip with a
  ring, or a bar once `wait.step(done, total)` is called. The button is off
  until it ends. Pass `size` when the work blocks drawing.
- **Text size:** all text, icons and the rail are in rem, so the root size
  scales them. From 125% `<html data-text="large">` is set and the block at
  in `styles/large-text.css` lets rows wrap and grids restack. The full rail
  needs 1024px times the text scale. The e2e test "text at 200% fits…"
  (`tools/text-fit.js`) opens every screen and the main windows.
- **Wording:** sentence case, and no "…" on options or buttons
  (tests/unit/wording.test.ts).
- **Lookups and analytics are cached against the loaded lists.**
  `loadState()` replaces every list after a save, so `data/memo.ts` keeps an
  id index, groupings (such as harvests by batch) and analytics results for as
  long as the same arrays are in place.
- **Long lists show 20–60 rows and a "Show more" button** (`ui/pager.ts`):
  harvests, batch table, lineage roots, timeline, task groups, notes, gallery
  and the batch log. Photos load lazily and grids use the 360px thumbnail.
- **The desktop web view never names an arbitrary path.** Photos stay in the
  app folder; exports use a save dialog; backups only go to the default folder
  or one picked in a dialog.

- **Loaded records are full copies.** `ownCopy()` (`data/memory.ts`) copies
  lists inside a record too, so changing a loaded batch's timeline never
  changes the stored one. Undo depends on this.
- **One desktop window.** `tauri-plugin-single-instance` brings the open window
  forward instead: two would overwrite each other's changes. Where it can't (no
  session bus), a lock on `in-use.lock` in the data folder stops the second.

## Automatic backups on the desktop

A backup file names full-size photos instead of holding them. The photos are
kept once, in `wunderlab-photos` beside the backup files, and removed when no
remaining backup names them (`src-tauri/src/files.rs`). Before a restore,
`Persist.findPhotos()` brings back lost files from any backup folder chosen in
the app. A photo found nowhere keeps the picture the lab has, or its small
preview, and the message says how many; picking the folder the file came from
then brings the full ones back (`lookForPhotos()`). Of two different copies of a
photo the larger one always stays. A backup exported by hand holds the photos
themselves, or the preview of one that is missing.

**Which backups go** (`too_many()` in `files.rs`): the oldest over the limit, by
the date in the name, safety backups counted apart, at most two at a time, never
the one just written. One dated later than that was made with a wrong clock and
goes first. A last backup dated ahead counts as due.

## Damage, restores and closing

- **Records are mended as they are read** (`SHAPES` in `data/sanitize.ts`):
  text that isn't text becomes empty, impossible dates go, lists keep only
  proper entries. Sound records come out unchanged. A new field a screen counts
  on belongs in that table; `tests/e2e/damaged-data.spec.ts` spoils a lab at
  random and opens everything (`DAMAGE_RUNS=30` for a longer run).
- **Clocks:** an edit time more than a day ahead is dropped when read, and
  refused by Wi-Fi sync. A new edit is always later than the one before it
  (`editTime()` in `data/store.ts`).
- **Replacing the lab** goes through `StoreDB.replaceAll()`. The desktop does it
  in one database step (`replace_all`), so it happens fully or not at all. The
  hosted storage saves the new records before it removes old ones. Without a
  safety backup the person is asked first. Delete lab data makes a safety
  backup too, where automatic backups exist.
- **Merging a file** says beforehand what it adds, updates and deletes and which
  lab settings it replaces (`mergeEffect()`), and makes a safety backup first
  unless it only adds. During a restore the screen takes no presses or keys
  (`lock` in `withWait()`).
- **A save that fails** on the desktop is tried again every 15 seconds and after
  the next one that works (`platform/desktop/write-queue.ts`), never over a newer
  copy.
- **Nothing is cleared for its age** (Recently deleted, old stock entries) unless
  something was edited since: the clock may have jumped ahead.
- **Changes from a phone** are read in with `settledReader()`
  (`platform/desktop/settled-read.ts`): a reading during which something was
  edited here is thrown away and made again, or that edit would be lost.
- **A damaged lab file** (`open_or_put_aside()` in `store.rs`) is renamed
  `wunderlab-damaged-<time>.db` and an empty lab opened. Until a backup is
  restored or the person starts a new lab, no backup or photo is removed. A file
  that can't be read for another reason, or is from a newer version, is left
  alone: the app opens and says nothing is saved.
- **Closing** (`closing.rs`): the window is told, finishes its writes and closes
  the app. No answer within 4 seconds, or a second click later, closes it.

## New versions

The desktop app never goes online by itself unless the person allowed it. It
asks once (`ui/updates.ts`, `screens/update-question.ts`), when the lab holds
something and no window is open; closing the question means no. The answer is
`updates` in the device preferences, and survives "Reset this device".

`src-tauri/src/updates.rs` makes the check: it asks github.com where
`releases/latest` leads and reads the version from that address. It sends only
that question, and downloads nothing. At most once a day, plus "Check now". An
automatic check that fails is silent and tried again within the hour. The web
version has no such check (`Persist.newestVersion` is missing there).

Releases are built by `.github/workflows/release.yml`; see
[RELEASING.md](RELEASING.md). Every build writes `licenses.txt`
(`tools/notices.mjs`), which About shows without internet.

## Problem log

What goes wrong is noted on the device, to help find bugs. It is not synced,
not in backups, and the app never sends it.

- **Noting:** any layer calls `noteProblem(kind, what, err)`
  (`core/problems.ts`). `what` is fixed words, never anything typed. Screens
  use `showProblem()` (`ui/feedback.ts`), which also shows a message with a
  Report button. `ui/error-watch.ts` catches what nothing else handled and
  shows one message at most every 30 seconds.
- **Private things are taken out first** (`data/problem-text.ts`): text found
  in the lab's records, quoted text, folders, account ids, email addresses,
  pictures. The last 20 buttons are kept by their `data-action` names only.
- **Kept:** the newest 200. A repeated fault is written the 1st, 2nd, 10th,
  100th… time. The desktop app keeps `errors.jsonl` in its data folder, apart
  from the database; elsewhere it is in this browser's storage.
- **Crashes (desktop, `src-tauri/src/problems.rs`):** panics are written by a
  hook. `running.json` exists while the app runs; found at the next start, the
  app closed unexpectedly, unless the computer restarted or the person logged
  out meanwhile. On Linux, if the page's own process stops, it is noted and
  the page loaded again, once a minute at most. A frozen app isn't noticed.
- **The report** (`ui/report-text.ts`, `ui/screens/report-problem.ts`) is plain
  text, shown in full. It opens over an open window with `openModalOver()`, so
  a half-filled form comes back when it closes.
- **Reading one:** `node tools/find-in-source.mjs report.txt` turns
  `index-abc.js:1:234` into source files and lines.

## Moving data between devices

- **By hand:** Export JSON on one device, then Restore → _Merge (keep newest)_
  on the other.
- **Wi-Fi:** the desktop app's _Phone sync_ screen. Protocol in
  `src-tauri/src/sync.rs`. The phone side is not built yet.
- **Encryption:** TLS 1.3. The computer makes its own key and certificate once
  (`identity.rs`, in `sync-identity.json`, readable only by its user). The
  phone gets the certificate's fingerprint from the QR code, or the first 100
  bits typed as a 20-character key, and must refuse any other certificate
  before sending the code or its token. If that file is lost, devices have to
  pair again.
- **Limits** (`listen.rs`): 5 seconds to agree on encryption, 10 to send
  headers or sit idle, 10 between pieces of a body, 10 minutes per connection;
  8 connections per address, 64 in all. Whether a request is allowed is
  decided before its body is read. Turning sync off closes every connection.
- **Pairing:** a 6-digit code, valid 10 minutes, works once. An address gets
  5 wrong tries, then is ignored for 10 minutes; after 20 wrong tries in total
  from anywhere the code is cancelled and the window says to make a new one.
- **Dates:** anything shown or stored as a calendar date uses the person's
  local date (`localDateISO`, `todayISO` in `core/format.ts`), never
  `toISOString().slice(0, 10)`, which is the UTC date.

## Layers

`core` ← `data` ← `lab` ← `ui`, with `platform` beside `data`. A layer may
only import from the ones to its left; `tests/unit/layers.test.ts` fails if
that slips. The data layer tells the screens about changes through
`data/events.ts`, which `ui/wire-data-events.ts` connects at start-up.

**No import loops:** two files never import each other, directly or through
others (same test). What keeps it so:

- `data/memory.ts` holds the loaded records. `store.ts` changes them; `undo.ts`,
  `stock.ts` and `lab-access.ts` only read them, so they don't need the store.
- What `render.ts` draws never imports it back. What a button does goes
  in `ui/events/` or a file such as `ui/batch-log-actions.ts`.
- Backups: `data/backup-file.ts` (contents), `ui/backup-status.ts` (settings),
  `ui/backup-run.ts` (automatic ones), `ui/screens/` (the windows).
- `ui/labs.ts` has lab names; `ui/lab-switch.ts` changes lab. `ui/notify.ts`
  sends notifications; `ui/alerts.ts` decides when.

The hosted storage (`platform/claude/`) is `storage.ts` (opening, reading,
saving), `write-queue.ts` (sending and trying again), `photos.ts` and
`local.ts` (kept in this browser). Analytics is `dashboard.ts` plus one
`analytics-*.ts` file per large card.

## Type checking

`npm run typecheck` runs two checks: `tsconfig.strict.json` (strict, and no
unused names) over all app code in `src/`, and `tsconfig.json` (loose) over
everything, tests included. There are no `any` types: data from outside
(backups, the host's database, the desktop database) comes in as `unknown`
or a small type of its own, and is cleaned before use.

## Records and screen settings

`data/state.ts` holds the loaded lab records only (`state: LabData`, fully
typed). What the screens are showing — current screen, filters, ticked
batches, pending uploads — lives in `ui/view.ts` (`view: ViewState`). Record
and lab code never reads `view`. Drafts of settings are cached inside their
own modules (`lab/list-drafts.ts`, `lab/setting-drafts.ts`).

## Click handlers

`ui/events/` is split by topic: `app-shell.ts` (windows, confirmations,
the side rail, the phone's sheets, units, steppers), `backups.ts`, `batches.ts`
(strains, batches, harvests), `cultures-recipes.ts`, `stock-notes-photos.ts`,
`task-and-lab-clicks.ts`, `inputs-and-forms.ts`, `batch-bulk.ts`,
`export.ts`, and one file per Settings card. The phone's Quick capture and
More sheets are in `ui/screens/sheets.ts`.

## Known debt

- `cargo audit` lists three unmaintained crates and one withdrawn version, all
  brought in by Tauri.
- A redraw still writes the whole screen's markup, though only changed rows and
  cards are read in and compared. About 15 to 30 ms at 2,000 batches on a slowed
  phone (`tools/measure-redraws.py`).
- Some windows attach listeners directly to their own elements; that is fine
  because windows are rebuilt each time they open, but screen-level listeners
  must go through `ui/actions.ts`.

## Sizes, touch and colours

From the Material 3 review (items 4–7); `tools/ux-audit.py` and the e2e test
"every screen keeps text 12px or larger, readable, and touch targets 48px on a
phone" check all three, using `tools/ux-measure.js`.

- **Files:** `styles/index.css` lists them in the order they apply; keep that
  order. No fixed `style="…"` on elements (a unit test checks): use a class
  from the screen's file, `pieces.css` for a one-off, or `utilities.css`
  (`u-…`, one property each, always wins). Inline is only for values worked
  out from data, such as a bar's width.
- **Text sizes** come only from the scale in `styles/foundation.css`:
  (in rem; px at the standard text size) `--fs-label` 12, `--fs-body` 14, `--fs-heading` 16 (also phone inputs, so
  iPhone doesn't zoom), `--fs-title` 22, `--fs-display` 28. Nothing is under
  12px. Only the logo wordmark has its own size.
- **Touch areas** (`@media (pointer: coarse)` in `styles/touch.css`): `.btn`,
  `.icon-btn`, `.subtab`, `.seg-btn`, inputs and selects are drawn at least
  48px. Any other button or link (tags, batch codes, `.task-check`, the units
  switch) keeps its drawn size and gets an invisible 48 x 48 `::after` touch
  area, in a `:where()` rule so a class's own position still wins. A button
  class that draws with `::after` must reset `transform` (see the unsaved
  dot). Tick boxes are drawn at 22px; the label around them (or `.tick-area`)
  is 48px.
- **Colour roles** (`styles/foundation.css`): `--cyan` actions and anything
  selected; `--pink` the brand only (logo, + button, glow, dock outline);
  `--red` errors, contamination, overdue, delete (`--red` for fills, `--red-hi`
  for text); `--amber` needs attention; purple for harvested. `--dim`
  (#8a80b0) is the faintest text and passes 4.5:1 on every surface. Class names
  such as `pill-emerald` and `pill-rose` are older and stay, because lab lists
  store them as colour keys; `PILL_COLOR_NAMES` in `lab/lists.ts` gives the
  names shown on screen (Cyan, Red, …).

## Navigation

One navigation at a time, by window width; `ui/rail.ts` sets `data-rail` on
`<body>` and the styles look only at that.

- **Under 600px:** the bottom bar (`.mobile-dock`) and its More sheet. The
  rail is not shown.
- **600 to 1023px:** the slim rail (`collapsed`, 88px). Its menu button opens
  the full rail over the page (`overlay`); the page behind is `inert`, and
  choosing something, Escape or tapping outside closes it.
- **From 1024px:** full width beside the page (`expanded`), or slim if the
  person chose that (`railCollapsed` in device preferences).
- The slim rail shows the buttons marked `.rail-main` plus the current screen.
  `.nav-long` / `.nav-short` hold the two labels. `--rail-w` is its width.
- A new screen needs a button in the rail (`index.html`) and in the More sheet
  (`ui/screens/sheets.ts`).
- The page content still switches from phone cards to tables at 768px.

## Phone-first layout

Styles are written for phones first; `min-width` media queries (768px,
1024px, 1180px) add the desktop layout. On phones the app opens on **Today**
(quick capture buttons, tasks, batches ready to check, recently logged, low
stock), tables become cards (`table.stack`, labels set by `ui/tables.ts`),
the lineage shows one level at a time, summary cards shrink to a strip,
filter dropdowns sit in one sideways-scrolling row, and the timeline opens
at today with batch codes pinned on the left. The batch log, harvest and
photo screens remember the last few batches used (`lab/recent.ts`).

## Lab lists and Settings

Contamination types, photo categories and stock categories are lists each lab
can change on the Settings screen (`lab/lists.ts`, `ui/screens/settings.ts`).

- **Records store a fixed key; screens show a label.** Renaming an item only
  changes its label, so no record is rewritten. The built-in words are the
  keys, so data from before this change needs no conversion.
- **In-use items can be hidden, not removed.** Hidden items leave pickers but
  still show on the records that use them. A picker always offers a record's
  current value, so editing a record never quietly changes it.
- **Stored only when changed.** Until a lab edits a list, the built-in list is
  used. An edited list is one record in `lab_lists` (id = list name), which
  syncs, backs up and merges like any record, newest edit winning per list.
  "Reset to built-in" saves the built-in list again, keeping added items that
  records use, hidden.
- **Edits are drafts until Save,** so a half-finished list never reaches
  other devices. Saving is one undoable change. Drafts (`lab/list-drafts.ts`)
  are kept on the device under `wunderlab_settings_drafts`, so they survive a
  reload or the app closing; they are never synced. Settings, the sidebar
  entry and the phone's More button are marked while a draft is unsaved, and
  leaving Settings says so. Each draft remembers the list it started from:
  if another device saved that list meanwhile, the card says so and Save asks
  before replacing it. Save first takes in any changes that were waiting
  because someone was typing.
- **Shared labs:** only the owner can change lists (`canEditSettings()`).
- **Adding a list later:** add its name to `ListName`, its built-in items to
  `DEFAULT_LISTS`, and read it with `visibleItems()` / `listOptionsHtml()`.

## Reminder rules and batch codes

Two more lab settings, stored in the same `lab_lists` store as the lists (ids
`reminders` and `batch_codes`), syncing and merging the same way, and only
stored once changed. They are edited on Settings with the same drafts
(`lab/setting-drafts.ts`, kept on the device under
`wunderlab_setting_drafts`) and the same "changed on another device" check;
Save all and the unsaved markers cover lists and these together.

- **Reminder rules** (`lab/reminder-rules.ts`): per stage, the reminders a
  batch gets on entering it. A rule's timing is either a day after the stage
  starts or a share of the strain's colonization or fruiting estimate, with an
  optional "not before day"; it can repeat, and a repeat can stop at the
  colonization estimate. The built-in rules are exactly the reminders the app
  made before (`tests/unit/reminder-rules.test.ts` checks this). Added rules
  have kind `custom` and close, like the built-in checks, when the batch is
  marked colonized. Two follow-up gaps are settings too: harvest check after
  pinning, next flush after a harvest. Disposal after contamination and the
  next step after colonization are always made. Rule changes affect batches
  entering a stage afterwards, never reminders already made.
- **Batch codes** (`lab/code-format.ts`): one pattern for starting batches,
  one for transfers, from `{strain} {parent} {stage} {gen} {yy} {mm} {dd}` and
  exactly one running number `{n} {nn} {nnn}`. The defaults give the codes the
  app always made. The next number is the highest used for the same prefix and
  suffix, plus one; when a transfer's code is taken, the running number moves
  on (never the date or other digits). A stored pattern that no longer checks
  out falls back to the built-in one.

## Your own fields

Labs can add fields to batches, harvests and cultures (`lab/custom-fields.ts`,
Settings card in `ui/screens/field-settings.ts`). Definitions are one more lab
setting, `custom_fields` in `lab_lists`, edited with the same drafts.

- **Types:** number (with an optional unit), text, choice, date, yes/no.
- **Values live on the record,** in `custom`, keyed by field id, so they sync,
  back up and merge with it. Field ids are letters and digits only
  (`newFieldId()`), so record cleaning never changes them.
- **Fixed once saved:** a field's id and type. Changing choices later keeps
  older values: a form still offers a record's current value.
- **In use means hide, not remove.** Hidden fields leave the forms; their
  values stay on the records and come back when the field is shown.
  `mergeValues()` keeps values of fields a form didn't show.
- **Where they appear:** inputs in the new-batch, batch edit, harvest and
  culture forms (`ui/custom-fields-ui.ts`); optional table columns in the
  batch table and harvest ledger; value pills on culture cards and the batch
  log; and the Analytics card "Results by your fields", which groups batches
  by a choice or yes/no field (batches, contamination rate, average dry
  harvest per harvested batch).
- Up to 20 fields per kind of record.

Redraws are safe to request during a redraw (`renderView` queues the second
one): replacing the screen can blur a field whose change handler redraws.

## Device preferences

Choices that apply to one phone or computer only live in `data/prefs.ts`,
stored on the device under `wunderlab_device_prefs_v1`. They never sync and
are not in backups. Settings → **This device** changes them; each change
applies at once.

- **Start screen** (`startView`): `auto` opens Today on a phone and Analytics
  on a larger screen; any other value opens that screen.
- **Units**: weight, volume and temperature separately. `isImperial()` is
  weight, `isImperialVolume()` volume, `tempUnit()` temperature. Stock items
  are not converted: each shows in its own unit (`stockAmounts()`). The sidebar
  Metric/Imperial switch sets all three and shows "Mixed" when they differ.
  The old single setting (`wunderlab_unit_system_v2`) seeds the defaults and is
  still written, as the weight choice, for older code and backups.
- **Starting units** on a device that has never chosen come from its region
  (`regionUnits()`, from the language setting such as `en-US`): oz · lb in the
  US, Liberia and Myanmar; °F in the US and a few others; metric and °C
  everywhere else, and when no region is known. The welcome screen doesn't
  ask; it says which units were picked and where to change them.
- **Today buttons**: up to 6, chosen from `TODAY_BUTTONS` (`ui/today-buttons.ts`).
- **Analytics cards**: order and hidden cards (`ui/dashboard-cards.ts`). At
  least one stays visible. A card added in a later version appears at the end.
- Stored values are cleaned on read (`cleanPrefs`): anything unknown falls
  back to the default, so a damaged or older entry can't break the app.

## Stages

A lab's stages are one more lab setting, `stages` in `lab_lists`
(`lab/stages.ts`, Settings card in `ui/screens/stage-settings.ts`), edited
with the same drafts and owner rule as the others.

- **Each stage** has a key (stored on batches), a name, a short form (1–4
  letters or digits, used by `{stage}` in batch codes), a place in the order,
  an optional hidden flag, and a **kind**: one of the five built-in stages.
- **The kind decides behaviour.** Code asks `stageKind()`, `isFruiting()` or
  `isBulk()`, never compares against `'fruiting'` or `'substrate'`. Fruiting
  kinds get flushes and harvests; a harvest or "Moved to fruiting" moves a
  batch to `fruitingStageAfter()` its stage; recipes match by kind
  (`stageToRecipeKind`).
- **Built-in stages** keep their keys (`agar`, `lc`, `grain`, `substrate`,
  `fruiting`) and kinds; they can be renamed, given a new short form,
  reordered and hidden, never removed. `cleanStages()` adds back a missing
  built-in as hidden, so old batches always have a name.
- **Added stages** get keys `st` + letters and digits. Their kind can change
  until batches use them; one in use can be hidden but not removed.
- **Where the list is read:** `stageKeys()` (visible, in order) for new-batch
  forms; `stageChoices(current)` for the batch edit form, which keeps a hidden
  stage the batch already has; `shownStageKeys()` (visible plus hidden ones in
  use) for analytics, the gallery filter and reminder rules.
- The next-stage reminder names the lab's next stage once stages are
  customized; with the built-in stages it keeps the original wording.
- Unknown keys (from a newer version, say) show as themselves and behave like
  grain spawn.

## Spreadsheet export

Side rail → **Export spreadsheet**, or More on a phone (`ui/events/export.ts`,
saving in `ui/spreadsheet-export.ts`). The person ticks the tables and can set
a date range. The tables come from `lab/export-tables.ts` (Summary, Strains,
Cultures, Batches, Harvests, Stock, Recipes, Reminders, Notes) and are written
by `core/sheet.ts`:

- **Excel (.xlsx):** a small writer of its own on `fflate` zip; one sheet per
  table, bold frozen header row with filters, numbers as numbers, dates as
  real Excel dates. Text is always written as text, never as a formula.
- **CSV:** one table, with a byte-order mark and CRLF lines so Excel reads it
  as UTF-8. A text cell starting with `= + - @` gets a leading `'` so it can't
  run as a formula when opened.
- Values are what the screens show: labels, not keys. Weights are in the
  device's weight unit, named in the header. The lab's own fields are extra
  columns, hidden ones included.
- Saving: the desktop app uses the `save_sheet` command (save dialog, data sent
  as base64 so binary files arrive intact); the hosted app uses the host's
  downloads; a plain browser downloads the file.

- Strains, cultures, batches, harvests and stock end with a **WunderLab ID**
  column, so an edited export finds its own records when imported.

## Spreadsheet import

Side rail → **Import spreadsheet**, or More on a phone. Three steps: choose a
file, match its columns, check the result (`ui/screens/import-modal.ts`,
`ui/events/import.ts`, actions `imp-*`).

- **Reading** (`core/sheet-read.ts`): .xlsx and .csv become plain cells.
  Limits: 20,000 rows, 200 columns, 50 sheets, 60 MB unpacked, and long text is
  cut before any pattern looks at it. Hidden sheets are
  skipped; .xls, .ods and damaged files get a plain message.
- **Values** (`core/cell-values.ts`): amounts with units, decimal commas,
  dates in several orders, yes/no.
- **Matching** (`lab/import-columns.ts` has the columns, `lab/import-fields.ts`
  matches a file to them): guesses the kind of record and which
  column is which; the person can change both.
- **Planning** (`lab/import-plan.ts`): `planImport(setups, mode)` works out
  every row and saves nothing; `applyImport(plan)` saves it. Each kind of
  record has its own reader in `import-readers.ts`; `import-row.ts` reads the
  cells, `import-run.ts` holds what the rows share (records found by name,
  links that wait for the last row), `import-types.ts` the plan. A row matches a
  record by WunderLab ID, then code or name (harvests: batch, flush, date).
  `mode` is skip or update. Blank cells never clear a value, and an unedited
  export comes back as "no change" despite rounding.
- Parents are linked after all rows, and circles are refused. Missing strains
  are made. Imported batches start without reminders.
- One Undo takes back the whole import: `Undo.held` in `data/undo.ts` keeps
  one group open while it saves.
- File boxes use `.file-pick`, not `hidden`, so the keyboard can reach them.

## Editing harvests

A harvest is edited in the same window it is logged in
(`openHarvestModal(batchId, harvestId)`), from the pencil in the harvest
ledger or a flush card on the batch view. Flush, date, weights and the lab's
own fields can change; the batch is shown but fixed. Saving updates the same
record and is one undo step. It does not change the batch's status or
reminders, which were set when the harvest was logged. Weight boxes accept
any decimal (`step="any"`), so a value converted to ounces still saves.

## Units per box

Weight, volume and temperature boxes each have their own unit button
(`ui/unit-box.ts`; conversions in `core/measure.ts`). Records still hold
grams, millilitres and °C only.

- **Units offered:** weight g, kg, oz, lb; volume mL, L, fl oz, cup;
  temperature °C, °F.
- **Switching converts** what is already in the box (16 oz → 1 lb), rounded to
  that unit's usual places. − and + move by the unit's own step (10 g, 0.5 oz,
  0.1 kg …).
- **Each box remembers its unit on this device,** under a box name such as
  `harvest.wet`, `batch.dry`, `recipe.water` or `field.<field id>`, in device
  preferences (`boxUnits`). A box never switched follows the device's units.
  Choosing a unit for weight, volume or temperature in Settings → This device
  puts boxes of that kind back on it; the sidebar Metric/Imperial switch puts
  all boxes back. This device also has a button to reset all switched boxes.
- **Reading and writing:** `unitBoxHtml()` draws a box, `readUnitBox()` gives
  grams, millilitres or °C (null when empty, two decimals).
- **Where:** harvest wet and dry weight, a batch's substrate dry weight (start
  and edit), recipe water, and your own number fields that measure something.
- **Your own number fields** can measure a weight, volume or temperature
  (`measure`). Their values are then stored in g, mL or °C, shown in the
  device's units, and exported in them. The measure is fixed once the field
  has values, because saved values can't be reread in another unit.
- **Stock items keep their own units** (each item has one, chosen from every
  unit when the item is added); stock has no unit buttons, the stock screen
  shows each item in its unit on every device, and the ± buttons count in it.
- **Amounts are also kept as typed** (`typed` on the record, by stored field:
  `wet_weight_g`, `dry_weight_g`, `water_ml`, `cf:<field id>`, each
  `{ v, u }`). Screens show them with `amountText()`: as typed, with the
  device's units after them when those differ ("2 lb (907 g)"). An edit form
  reopens the box in the typed unit with the typed number. The stored grams,
  millilitres or °C stay the record's value; a typed note that no longer
  matches it (changed another way) is ignored. Notes are cleaned on load
  (`cleanTyped()` in `data/sanitize.ts`). Totals, Analytics and the export use
  the stored value in the device's units.
- A single harvest's weights, a batch's dry weight and recipe water show as
  typed; totals, Analytics and the export use the device's units.

Desktop test note: on a machine with no graphics card (virtual display),
WebKit's GPU drawing path crashes the page, so `tests/desktop` starts the app
with `WEBKIT_DISABLE_DMABUF_RENDERER=1`. The app itself doesn't set it.

## Contamination warnings

`lab/contam-risk.ts`. When a batch is marked contaminated, its relatives that
are still going may share the problem:

- **Who:** batches made from it (any depth), its own parent, batches from the
  same parent, and batches from the same culture.
- **How long:** contaminations marked in the last 30 days (`RISK_DAYS`). The
  date is the batch's last `contaminated` timeline event.
- **Where:** a "May be at risk" list on Today; an amber warning on an at-risk
  batch's window, naming the contaminated relative and why; on the
  contaminated batch, a list of its relatives with "Not checked" / "Checked
  clean"; an "At risk" pill in the batch table; and a line in the message when
  a batch is marked contaminated (batch form, batch log, timeline event, or
  several at once).
- **Clearing:** "Looks clean" sets `risk_checked_at` (full time) on the batch;
  warnings from contaminations marked before then stop. Same-day cases compare
  with when the contaminated batch was last saved.

## Starting batches

`createBatches()` in `lab/new-batches.ts` does all of it: codes (taken ones
move on), timeline, materials from inventory, reminders. The form in
`ui/events/inputs-and-forms.ts` only reads the boxes and shows the message.

## Repeating a batch

"Repeat Batch" on a batch window opens the new-batch form pre-filled from it
(`openBatchCreateModal(parent, { repeatOf })`): another transfer from the same
parent if it has one, else a new start. Strain, stage (if still shown),
generation, culture, recipe, dry weight (as typed), cost and the lab's own
fields come across; the code is the next free one. With a recipe and "use
materials from inventory", the cost comes from the recipe at today's prices.

## Changing several batches at once

The batch table has a tick box per row and one to tick every batch the filter
shows (`view.selectedBatchIds`). While any are ticked, a bar offers Mark
colonized, Move to stage, Mark contaminated (with a type, after confirming)
and Delete (after confirming). The changes are in `lab/batch-bulk.ts` and go
through the same steps as the single-batch ones (timeline events, stage
reminders, children of deleted batches unlinked, reminders deleted). Batches
a change doesn't apply to are skipped and the message says how many. Each
change is one undo step.
