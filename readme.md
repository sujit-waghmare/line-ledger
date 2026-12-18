# Line Ledger

A lines-of-code tracker for the [Acode](https://acode.app) editor. Line Ledger quietly records how many lines you genuinely type, separately for every programming language, and presents the result in a colour-coded sidebar dashboard drawn with Chart.js.

Pasted text never inflates the numbers, and the stored history compacts itself over time (daily, then weekly, then monthly) so that it stays tiny no matter how long you use it.

## Table of contents

- [Features](#features)
- [Installation](#installation)
- [Usage](#usage)
- [How lines are counted](#how-lines-are-counted)
- [Storage and compaction](#storage-and-compaction)
- [Supported languages and colours](#supported-languages-and-colours)
- [Configuration](#configuration)
- [Offline use](#offline-use)
- [Architecture](#architecture)
- [Privacy](#privacy)
- [Known limitations](#known-limitations)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)

## Features

- Per-language tracking: every language keeps its own counter at every level of history.
- Paste-proof counting: pasted, dropped, formatted, undone and programmatically inserted text is excluded.
- Automatic compaction: days older than 7 days fold into weeks, weeks older than 4 weeks fold into months.
- Stacked Chart.js bar charts for Daily, Weekly and Monthly ranges, with per-language tooltips and totals.
- A distinct colour for every language, shared by the chart, the legend and the breakdown bars.
- Summary tiles for Today, This week and All time.
- Sidebar tab plus a full-screen view and a command palette entry.
- Adapts to your Acode theme; text and surfaces inherit from the host application.
- Graceful offline fallback: a built-in bar view replaces Chart.js when it cannot be loaded.
- Debounced writes, with a flush when the app is backgrounded, so little is lost if the process is killed.
- Only numeric counters are persisted. Your source code is never stored.

## Installation

### From a release zip

1. Download `plugin.zip` from the [Releases](../../releases) page.
2. In Acode, open the Plugins page and install the plugin from the downloaded zip file.
3. Restart Acode if the sidebar tab does not appear at once.

### From source

Clone the repository and zip the four runtime files at the **root** of the archive (not inside a folder):

```bash
zip plugin.zip plugin.json main.js icon.png readme.md
```

Then install the zip as described above.

### Requirements

- A current Acode build that uses the CodeMirror editor. Plugins in the Acode marketplace are filtered to CodeMirror-compatible ones, and Line Ledger relies on CodeMirror 6 transactions.
- Optional: an internet connection on first chart render (see [Offline use](#offline-use)).

## Usage

1. Write code as usual in any file.
2. Open the **Line Ledger** tab in the Acode sidebar.
3. Choose **Daily**, **Weekly** or **Monthly** to change the chart range.
4. Tap **Expand** for a full-screen view, **Refresh** to redraw immediately, or **Reset** to erase all recorded data (a confirmation is requested).

The command palette also offers **Line Ledger: open statistics** (`line-ledger:open`).

While the dashboard is visible, it refreshes itself every few seconds if new lines have been recorded.

## How lines are counted

Line Ledger intercepts CodeMirror transactions and inspects their *user event* annotations. A line is credited when all of the following hold:

1. You typed at least one non-whitespace character on that line (the transaction was a genuine `input` event).
2. You then pressed Enter on it.
3. The line was not blank at that moment.

Each such Enter credits **one** line to the language of the active file, determined from its extension.

### What is excluded

| Excluded edit | Reason |
| --- | --- |
| `input.paste`, `input.drop`, `input.move` | Text that you did not type |
| `input.indent`, `input.replace` | Indentation commands and search-and-replace |
| Undo and redo | Not new authorship |
| Edits with no user event | Formatters, snippets inserted by other plugins, file loading, programmatic changes |
| Typed insertions longer than 120 characters or containing more than 2 newlines | Treated as pastes (this catches keyboard clipboard chips and similar paths) |
| Enter pressed after a pasted block without typing on the line | The line was never typed |
| Blank lines | Not code |

### Bookkeeping detail

For every open file the plugin remembers which line numbers you have typed on since the last Enter or structural change. When an edit that you did not type alters the number of lines in the document, that memory is cleared, because line numbers can no longer be trusted. Pressing Enter between brackets (which inserts two newlines in one keystroke) still credits exactly one line.

## Storage and compaction

Data is held in the WebView's `localStorage` under the key `line-ledger:v1`.

```json
{
  "v": 1,
  "daily":   { "2026-12-18": { "JavaScript": 42, "CSS": 12 } },
  "weekly":  { "2026-12-07": { "JavaScript": 310, "Python": 90 } },
  "monthly": { "2026-10":    { "JavaScript": 1280, "Go": 240 } },
  "compactedOn": "2026-12-18"
}
```

| Age of data | Granularity | Key format |
| --- | --- | --- |
| Under 7 days | One entry per day | `YYYY-MM-DD` |
| 7 days up to 4 weeks | One entry per week, starting Monday | `YYYY-MM-DD` of the Monday |
| Four weeks and older | One entry per month | `YYYY-MM` |

Compaction runs at plugin start and again on the first recorded line of each new day. It is purely additive: counters are summed into the coarser bucket and the finer entry is deleted, so totals are preserved exactly.

Two attribution rules apply:

- A week that is folded into a month belongs to the month containing its **Thursday** (the ISO convention). A week spanning two months is therefore assigned wholly to one of them.
- Daily entries that have not yet been compacted contribute to the monthly chart by their exact calendar month.

All dates use the device's local time zone.

If the stored JSON is ever unreadable, the raw text is copied to `line-ledger:v1:corrupt` before a fresh store is created, so nothing is silently destroyed.

## Supported languages and colours

The language is inferred from the file extension (or from the file name for `Dockerfile` and `Makefile`).

| Language | Colour | Extensions |
| --- | --- | --- |
| JavaScript | `#f1e05a` | js, mjs, cjs, jsx |
| TypeScript | `#3178c6` | ts, tsx, mts, cts |
| Python | `#4b8bbe` | py, pyw, pyi |
| Java | `#b07219` | java |
| Kotlin | `#a97bff` | kt, kts |
| C | `#8f9aa5` | c, h |
| C++ | `#f34b7d` | cpp, cc, cxx, hpp, hh, hxx |
| C# | `#2fa84f` | cs |
| Go | `#00add8` | go |
| Rust | `#dea584` | rs |
| PHP | `#8892bf` | php |
| Ruby | `#cc342d` | rb |
| Swift | `#f05138` | swift |
| Dart | `#00b4ab` | dart |
| Lua | `#51a0cf` | lua |
| Shell | `#89e051` | sh, bash, zsh |
| HTML | `#e34c26` | html, htm |
| CSS | `#7a5cbf` | css |
| SCSS | `#c6538c` | scss, sass |
| Less | `#4f7fbf` | less |
| JSON | `#d9a441` | json, jsonc |
| YAML | `#cb4b4b` | yml, yaml |
| XML | `#3b8fd9` | xml, svg, xsl |
| Markdown | `#519aba` | md, markdown |
| SQL | `#e38c00` | sql |
| Vue | `#41b883` | vue |
| Svelte | `#ff3e00` | svelte |
| R | `#198ce7` | r |
| Scala | `#c22d40` | scala |
| Haskell | `#8f7bc4` | hs |
| Elixir | `#9b6fb5` | ex, exs |
| TOML | `#c8734a` | toml |
| Docker | `#4d8fa8` | `Dockerfile` |
| Makefile | `#6d8b3a` | `Makefile` |
| Plain Text | `#9aa0a6` | txt, log, and files without a recognised extension |

Any other extension is tracked under its upper-cased name (for example `.zig` becomes `ZIG`) with a colour derived deterministically from that name, so it stays stable between sessions.

To add or recolour a language, edit the `LANGUAGES` table at the top of `main.js`. Each entry is `Name: [colour, ...extensions]`.

## Configuration

Behaviour is tuned through the `CONFIG` object at the top of `main.js`.

| Option | Default | Meaning |
| --- | --- | --- |
| `dailyRetentionDays` | `7` | Days kept as individual daily entries |
| `weeklyRetentionDays` | `28` | Age at which a weekly entry folds into a month |
| `maxTypedBurst` | `120` | Longest insertion still considered typing |
| `maxTypedNewlines` | `2` | Most newlines a single typed insertion may contain |
| `saveDelayMs` | `1500` | Debounce before writing to storage |
| `liveRefreshMs` | `4000` | Poll interval for refreshing a visible dashboard |
| `monthsShown` | `12` | Number of months displayed on the monthly chart |
| `chartVersion` | `4.4.1` | Chart.js version fetched from cdnjs |

Rebuild the zip after changing any value.

## Offline use

Chart.js is loaded lazily, trying two sources in order:

1. `chart.umd.min.js` located beside `main.js` inside the installed plugin.
2. `https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js`.

For fully offline charts, download the UMD build of Chart.js 4.4.1, place it at the root of the zip next to `main.js`, and reinstall. If neither source loads, the dashboard shows a lightweight stacked-bar view built from plain elements, so the numbers remain visible. A failed load is retried after one minute.

The small icons on the panel buttons come from Font Awesome 6.6 via cdnjs. Offline, those icons simply disappear; the buttons keep their text labels.

## Architecture

The plugin is a single dependency-free script, `main.js`, structured in layers:

| Layer | Responsibility |
| --- | --- |
| Language table | Extension to name and colour mapping, with hashed colours for unknown types |
| Date helpers | Local-time arithmetic, Monday-based weeks, ISO month attribution |
| Data model | `compactDb` (rollups) and `buildViews` (continuous daily, weekly and monthly series for the UI) |
| Counter | `createCounter`, a pure function over CodeMirror transactions, independent of the DOM |
| Runtime | Storage, editor hooks, sidebar registration, Chart.js loading, dashboard rendering |

### Editor hook

On start, the plugin wraps `dispatchTransactions` on the active `EditorView` (`editorManager.editor`), falling back to `update` if the former is unavailable. The wrapper inspects each batch of transactions and then calls the original method untouched, so editor behaviour is never altered. The hook is re-applied when you switch files or when focus moves to another editor pane, and it is removed on unmount.

### Acode APIs used

`acode.setPluginInit`, `acode.setPluginUnmount`, `acode.require('sidebarApps')`, `acode.require('commands')`, `acode.require('confirm')`, `acode.require('toast')`, `editorManager.editor`, `editorManager.activeFile`, and the `switch-file` and `file-loaded` events.

### Repository layout

```
.
├── main.js         plugin logic and UI
├── plugin.json     Acode manifest
├── icon.png        plugin icon (128 x 128)
├── readme.md       shown inside Acode's plugin page
```

## Privacy

Line Ledger stores integers keyed by date and language name. It never records file names, paths, file contents, keystrokes or timestamps finer than a calendar day. Data stays on the device in local storage, and the only network requests are the optional Chart.js and Font Awesome downloads from cdnjs.

## Known limitations

- A line is credited only when you press Enter. The final line of a typing session, if left unfinished, is not counted.
- Returning to an existing line, editing it and pressing Enter credits it again. The figure measures lines you typed and committed, not net growth of a codebase.
- Short single-line text inserted through a keyboard's clipboard suggestion can be reported by Android as ordinary typing. Anything over the burst limit is caught; shorter insertions may be credited if you then press Enter.
- Statistics live in WebView local storage. Clearing Acode's app data or uninstalling Acode erases them.
- Multi-cursor typing credits each cursor's line only when all cursors press Enter together, and may undercount in unusual layouts.
- Weeks spanning two months are attributed entirely to one month after compaction.
- There is no export or import yet; see the roadmap.

## Troubleshooting

**The sidebar tab is missing.** Restart Acode after installing. Confirm your build uses CodeMirror; the plugin shows a notice when it does not.

**Nothing is being recorded.** Counts only appear after Enter on a line you typed. Open the dashboard and tap Refresh. Pasting, formatting and undo are deliberately ignored.

**The chart shows plain bars with a note about Chart.js.** The plugin could not reach cdnjs. Check your connection or bundle `chart.umd.min.js` as described under [Offline use](#offline-use).

**The sidebar icon is blank.** The icon is drawn with a CSS mask. Some custom Acode themes override icon rendering; the tab remains functional.

**I want to wipe everything.** Use Reset in the dashboard, or remove the `line-ledger:v1` entry from local storage.

## Development

There is no build step. `main.js` is plain browser JavaScript (no modules, no bundler) and also exports its pure functions when loaded under Node, which makes the core logic easy to test:

```bash
node --check main.js
node -e "const L = require('./main.js'); console.log(L.languageOf('app.tsx'))"
```

Suggested checks when changing the counter: typed characters followed by Enter credit one line; Enter on a blank line credits none; a paste followed by Enter credits none; Enter between brackets credits one; a typed insertion above the burst limit credits none.

To iterate on a device, serve the folder over HTTPS (for example with a live-server extension) and add its address through Acode's plugin installer, as described in the official plugin documentation.

## Roadmap

- JSON export and import for backup and migration between devices
- In-app settings page for thresholds and language overrides
- Per-project filtering and streak statistics
- Optional bundled Chart.js for a zero-network first run

## Contributing

Issues and pull requests are welcome. For a bug report, please include your Acode version, device, the steps taken, and whether Chart.js or the lite view was shown. Keep changes dependency-free and confined to `main.js` where possible, and describe how you verified any change to the counting rules.

## License

Released under the MIT License. Add a `LICENSE` file to the repository root before publishing.

---
![Sujit Waghmare](https://avatars.githubusercontent.com/u/249548814?v=4&size=64)
Created by [Sujit Waghmare](https://github.com/sujit-waghmare).
