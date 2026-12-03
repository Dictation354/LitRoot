# LitRoot

[中文](README.md)

LitRoot is a project-scoped, local literature manager for Markdown produced by paper-fetch. It supports native Windows 11 x64 or WSL2, Linux x64, and macOS 15+ on Apple Silicon, and ships a Chinese user interface.

It deliberately provides only six capabilities:

- edit core bibliographic metadata and run project-local FTS5 search with a year filter;
- safely render paper-fetch Markdown, local body images (including SVG, BMP, ICO, TIFF, and HEIC/HEIF), GFM tables, code, and MathJax 4.1.3 math;
- invoke the official `paper-fetch fetch` command for one paper or batches without a fixed item count limit;
- register multiple projects while strictly scoping every browse, search, fetch, and note operation to the active project;
- store project and per-paper notes as ordinary Markdown inside the project.
- review papers recently registered by Crossref in the global Journal Radar and send up to 50 of them through the existing paper-fetch workflow.

Project-paper favorites/reading status, tags, AI summaries/Q&A, Digest, subscription automation rules, PDF annotation, knowledge graphs, cloud sync, collaboration, Agent Relay, and embedded terminals are intentionally out of scope.

## Runtime architecture

Electron owns only the desktop windows, runtime selection, narrow IPC, and a restricted image protocol. A bundled single-file service owns SQLite, scanning, file watching, note writes, and paper-fetch jobs. Native mode runs it with Electron's bundled Node; WSL mode retains the fixed Bash login-shell trampoline and uses Node and paper-fetch inside the selected distribution. The service listens on a random `127.0.0.1` port and requires a 256-bit session token on every request.

Journal Radar is owned by the Electron main process and stored separately at `userData/feeds.sqlite3`; it never enters a project directory. Journal-name search, ISSN validation, and recent works all use Crossref. “Past N days” is based on the DOI's first Crossref registration time, while the formal publication date is displayed separately. Choose a range of 1, 3, 7, 14, or 30 days. The default is 7 days. Adding a journal backfills the past 30 days. Later refreshes use Crossref indexing time to pick up works registered within the same rolling window. At startup and hourly while open, LitRoot removes radar entries older than 30 days, refreshes journals whose last successful check was at least 24 hours ago, and retries failed refreshes. Cleanup preserves read status within the window and papers already added to projects. Updates stop when the app closes. A work enters a project solely through an explicit handoff to the existing fetch and acceptance workflow.

Prerequisites are diagnosed but never installed automatically:

- Windows 11 x64, Linux x64, or macOS 15+ on Apple Silicon;
- the official platform build of `paper-fetch` for native mode; Node.js is bundled with LitRoot;
- WSL2 plus Node.js 24.23.0+ (24.x) or 26.14.0+ (26.x), and official `paper-fetch` inside the selected distribution for WSL mode.

The shared `src/shared/markdown-math.mjs` engine synchronously renders local SVG and assistive MathML after HTML sanitization, without a CDN. MathJax, the TeX font, and the mhchem and bbm font extensions are pinned to 4.1.3. Macros and diagnostics are isolated per document; a failed formula displays its source TeX with an error tooltip while the remaining body renders. Markdown delimiters and source TeX are preserved, without formula-specific macro aliases.

Preloaded TeX extensions are `base`, `ams`, `amscd`, `newcommand`, `configmacros`, `textmacros`, `boldsymbol`, `mathtools`, `mhchem`, `upgreek`, `unicode`, `bbox`, `braket`, `cancel`, `color`, `enclose`, `extpfeil`, `verb`, `cases`, `bbm`, and `textcomp`; `noerrors` and `noundefined` are disabled. A version-specific pnpm patch removes the unused KaTeX HTML exports and types from `micromark-extension-math@3.1.0`, and overrides remove its KaTeX dependencies. Its Markdown parser is unchanged.

The standalone paper-fetch `scripts/review_markdown_math.mjs --modules-root /path/to/LitRoot` checker loads the same engine. The canonical engine lives in paper-fetch at `src/paper_fetch/resources/formula/mathjax_engine.mjs`; `python scripts/sync_mathjax_engine.py /path/to/LitRoot` generates this copy, with `--check` and a digest test preventing drift. The paper-fetch formula tools and offline bundle validate source TeX and try same-node MathML on failure. LitRoot renders the final LaTeX; old Markdown needs re-extraction from archived source to gain MathML fallback.

## Project layout

Connecting a project creates only missing directories:

```text
<project>/
├── papers/
├── notes/
│   ├── project.md
│   └── papers/<paper-id>.md
└── .litroot/
    ├── project.yaml
    ├── metadata/<paper-id>.yaml
    ├── cache/index.sqlite3
    ├── runs/
    └── tmp/
```

The nested `.litroot/.gitignore` excludes only rebuildable cache, run, and temporary data. Project identity, metadata overrides, and notes are Git-friendly. Disconnecting a project unregisters it without deleting files.

Metadata merges as “project override > fetched value.” A missing key inherits, while an empty string or array explicitly clears a value. The persisted paper ID does not change when a DOI is corrected, preserving note links.

## Fetch and acceptance

LitRoot never reimplements retrieval. A regular single fetch uses `paper-fetch fetch --query` and keeps its own manifest. Long references and batches use a UTF-8 query file and a final JSONL result file. Blank lines and `#` comments are skipped before numbering. Both use stderr JSONL progress events and stdin cancellation commands. Every archive explicitly requests:

```text
--progress jsonl
--control-stdin
--artifact-mode markdown-assets
--asset-profile body
--include-refs all
--max-tokens full_text
```

Each item reports identity, candidates, provider, attempts, stages, and the final `complete / degraded / limited / failed / action_required` acceptance state. A top-level `status=ok` is not full-text proof; abstract-only and metadata-only results are at most `limited`.

New results first land in `.litroot/tmp/`. Identity, trusted front matter, content level, asset containment, real paths, and SHA-256 are checked before archival. A refresh that is not full text or fails asset validation leaves the old full text untouched. Notes and metadata overrides are never part of refresh replacement.

Single and batch fetches and refreshes show stages, elapsed stage time, and asset counts for the current source/pass. Each result is validated and archived as soon as its terminal event arrives. Item cancellation first shows “cancelling” and becomes “cancelled” after engine confirmation; other inputs continue. Results already entering archival finish that transaction. Cancelled refreshes preserve existing full text, and cancelled partial output stays in staging until an explicit resume.

LitRoot requires **paper-fetch 8.4.2 or a later stable release**, with `--progress jsonl` and `--control-stdin`. Diagnostics, task creation, refresh and resume use the same check and lookup order. Explicit configuration takes precedence, followed by the target runtime's `PATH` and the official Unix path `~/.local/bin/paper-fetch`. Older, unrecognized, prerelease or capability-incomplete engines receive an upgrade message before any task is created or reset. Existing papers and historical tasks remain readable. Batch concurrency ranges from 1 to 16 and defaults to 4.

The version and protocol probes each have a 15-second timeout. WSL allows 40 seconds for service diagnostics. A probe timeout identifies the command and returns `paper_fetch_probe_timeout`.

When converting the official Windows `.cmd` launcher to its Python entry point, LitRoot supplies the installation’s `offline.env` as the default `PAPER_FETCH_ENV_FILE`. It also supplies `MATHML_TO_LATEX_NODE_BIN` and `PLAYWRIGHT_NODEJS_PATH` defaults pointing to the bundled Node executable. Nonempty user settings take precedence; diagnostics and fetching share the environment. Native `.exe`, Linux/macOS and WSL entries do not infer a Windows installation path.

Recovery checks the item index and query against the current execution. A v3 manifest supplies the engine run ID. A compact v2 receipt identifies that execution through its delivery path. LitRoot checks that the receipt’s `images.json` belongs to the current item and validates its format and DOI. The index preserves commas within individual author names and keywords. If the index is absent, LitRoot recovers the paper from Markdown. Unarchived items with only earlier temporary formats can be fetched again. Missing terminal events or final JSONL entries are recovered from per-paper manifests or receipts in staging. If only `body.md` is available, LitRoot archives the snapshot and rewrites its image paths. Archival succeeds once the paper is indexed.

Task details retain source, acquisition route, error codes, fallback reasons and asset/content quality summaries. A copyable manual authentication command appears only for providers declared by the engine; LitRoot never logs in automatically. Unscheduled items caused by rate limits or batch stops are counted separately from cancellations and can be retried with unfinished items. Successfully archived items remain intact.

## Security boundary

- The renderer has no Node, filesystem, or process access and receives only a narrow typed bridge.
- The localhost API returns 401 without the session token and rejects direct browser origins.
- Only trusted Markdown under `papers/` is indexed.
- HTML is allowlist-sanitized; scripts, event attributes, dangerous URLs, and automatic remote images are blocked.
- Local images must be explicitly referenced relative assets whose real path stays inside the active project.
- Child processes use argument arrays with `shell=false`; the WSL login shell runs only the fixed `exec "$@"` program. The official Windows `paper-fetch.cmd` is resolved to its bundled Python module entry instead of sending user input through `cmd.exe`.

## Development

Development and builds support Node.js 24.23.0+ (24.x) and 26.14.0+ (26.x); the default version is in [.node-version](.node-version).

```bash
npm install --global pnpm@12.25.1
pnpm install --frozen-lockfile
pnpm test
pnpm run typecheck
pnpm run build
pnpm dev
```

Build release artifacts with `pnpm run package:win`, `pnpm run package:linux`, or `pnpm run package:mac`. Windows packaging uses electron-builder for the x64 `win-unpacked` directory and Inno Setup for the unsigned `LitRoot-<version>-windows-x64-unsigned-setup.exe`; local builds require Inno Setup 6 `ISCC.exe` on `PATH`, while the GitHub `windows-2022` runner uses its [preinstalled Inno Setup](https://github.com/actions/runner-images/blob/main/images/windows/Windows2022-Readme.md?plain=1). Manually uninstall an older NSIS build before installing this version; it is not detected, removed, or migrated automatically. Linux outputs x64 AppImage and deb packages, and macOS outputs an unsigned/unnotarized macOS 15+ arm64 DMG that may trigger Gatekeeper. See [docs/architecture.md](docs/architecture.md) for internals and [docs/windows-acceptance.md](docs/windows-acceptance.md) for native Windows and WSL2 acceptance.

The current release artifacts are unsigned and do not include one-click environment provisioning.
