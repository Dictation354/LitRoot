# LitRoot architecture

## Trust boundaries

```text
React renderer
  │ narrow Electron IPC (Zod validation)
  ▼
Electron main on Windows / Linux / macOS
  ├── global feeds.sqlite3 + bounded Crossref journal refresher
  │ authenticated HTTP/SSE over random localhost port
  ▼
single-file service
  ├── native: Electron bundled Node
  └── Windows WSL: Node 24.23.0+ (24.x) or 26.14.0+ (26.x) in selected distribution
  ├── one ProjectDatabase per project
  ├── papers/ scanner + watcher
  ├── YAML metadata sidecars
  ├── atomic Markdown note store
  ├── restricted asset reader
  └── paper-fetch process runner + acceptance/import gate
```

The renderer never receives a session token, raw filesystem handle, or process primitive. Asset URLs contain only a project ID, paper ID, and Markdown-relative source. Electron authenticates the matching runtime request; the service checks the paper reference and canonical realpath again. Native projects use host paths directly, while WSL projects cross the host boundary only through validated `wslpath` conversions.

Journal Radar forms a separate application-level trust boundary. Electron main connects only to `api.crossref.org`, identifies LitRoot and its maintainer in the User-Agent, and limits request duration and response size. Crossref JSON is validated with Zod; JATS/HTML abstracts are reduced to bounded plain text. ISSN subscriptions and the 30-day radar cache live in `feeds.sqlite3` under Electron `userData`. Crossref `created` time determines the fetch window, browsing ranges, unread counts, and cache expiry. Incremental requests also filter by index time from the last successful checkpoint, bounded by the same 30-day window. Each refresh uses a single UTC cutoff across pages. Startup and hourly checks remove expired entries even when Crossref is unavailable. DOI uniqueness preserves read state during refresh. The renderer receives this data through validated IPC and has no Crossref network or database access.

Native Windows resolves the official `paper-fetch.cmd` installation to its private Python executable and fixed module prefix. Unix targets resolve explicit configuration, the runtime’s `PATH`, and the official Unix user installation in that order. Fetch queries remain direct subprocess arguments with `shell=false`; only WSL uses the fixed `exec "$@"` login-shell trampoline.

## Identity and metadata

On first indexing, identity precedence is normalized DOI, canonical HTTP(S) source URL, then project-relative Markdown path. The resulting ID is written to `.litroot/metadata/<paper-id>.yaml` with its source path. Future scans reuse it before recalculating identity, so a DOI correction changes effective metadata and FTS but not the paper ID.

Sidecars contain required bookkeeping and an `overrides` map. Missing override keys inherit. Empty strings and arrays are values, not missing keys. Writes are temp-file + fsync + rename and the corresponding FTS row is rebuilt in the same SQLite transaction.

## Notes and conflicts

The application owns only minimal YAML frontmatter. Everything after it is the user's Markdown body. Each read returns a SHA-256 revision. Autosave supplies that revision; a mismatch returns HTTP 409 with the disk snapshot and never writes. The UI pauses and offers reload or draft copy.

## Appearance

The main process owns the theme preference (`system`, `light` or `dark`) in `userData/preferences.json`, written atomically and read before the first window is created. It applies the preference through `nativeTheme.themeSource`, which drives `prefers-color-scheme` in every renderer window, native controls and window backgrounds, so no renderer class toggling is needed and windows open without a light flash. `appearance.get`/`appearance.set` are trusted, schema-validated IPC calls; changes, including operating-system switches while following the system, are pushed to all managed windows on `litroot:appearance:push`. Transports without the optional `appearance` section fall back to following the system.

Renderer styles live in `src/renderer/src/styles/`, ordered by cascade layers (`reset, tokens, base, components, utilities`). Colours are semantic tokens defined with `light-dark()`. The reader palette (`跟随主题` or `米黄护眼`) is independent of the application theme: it is stored in renderer `localStorage`, synchronised between windows through `storage` events, and applied by overriding tokens under `[data-reader-palette="sepia"]` with a forced light colour scheme. In dark mode, paper figures are dimmed slightly and return to full brightness on hover.

## Fetch state

Each app run persists an app-facing manifest alongside the single-paper engine manifest or the final batch JSONL. The task-creation endpoint accepts line-delimited batches alongside JSON requests. The engine writes batch JSONL once; it is used for exit reconciliation, never watched for live progress. Results are projected by original input index. Completion order is assigned by LitRoot on the first valid terminal event for each execution index, in arrival order; stale and duplicate events do not consume a number. A per-app-run `completionCounter` is persisted and continues across resumes. Results recovered only from a final manifest/JSONL keep a null completion order; input order never substitutes for missing event evidence. Structured acceptance is used when present. Local verification can lower a result but never raise a limited result to full-text complete.

The runner validates protocol-1 stderr lines marked `paper_fetch_progress: true`, binds the first `run_started.run_id` to that process, and maps 1-based engine indexes through `executionIndexes`. Manifest v3 records must match the engine run ID, mapped index, and query. Compact v2 receipts omit the run ID, so recovery checks the current execution’s delivery path, index, and query. Ordinary stderr diagnostics remain available. Terminal events enqueue archival in arrival order; already terminal items are not imported again at exit. The UI shows `acceptance` until archival completes. Older app manifests default `stageStartedAt`, `assetProgress`, `source`, `diagnostics` and `authCommand` to null. Loading restores the counter from the largest existing completion order when necessary, without inferring historical diagnostics or rewriting papers.

`POST /api/v1/projects/:projectId/fetch/:runId/items/:index/cancel` maps to `fetch.cancelItem(projectId, runId, index)` through service client, IPC and preload. Whole-run cancellation retains the existing `/cancel` endpoint. Both send `{protocol_version: 1, run_id, command: "cancel", index}` on stdin (null index cancels the run). Normal cancellation does not kill the process; service shutdown retains process termination safeguards. Duplicate inputs remain separate indexes and are deduplicated by the engine, preserving independent cancellation.

New files are staged per execution. Exit and restart reconciliation can read each item’s manifest or receipt when the final JSONL is incomplete. Imports are safe only when the returned path is canonical and inside the stage, Markdown provenance is trusted, identities match, any reported hash matches, and referenced local assets remain contained. Refresh stages disk backups and publishes the Markdown after the assets and revision-bound metadata. Index verification completes the commit.

### paper-fetch 8.4.2 compatibility

Dependency diagnostics and both create/resume validate a numerically compared stable release of at least 8.4.2 and the JSONL progress/stdin control capabilities before creating files or resetting items. Project reading does not require a compatible engine. Each compatibility probe allows 15 seconds, with 40 seconds for the WSL service diagnostic. The UI and request and persistence schemas support 1–16 concurrent workers, with a default of 4.

`PaperFetchCommand.envDefaults` fills only missing/empty inherited settings. The native Windows official `.cmd` conversion supplies `<installation>/offline.env`; service startup, engine checks and fetching use the same merge function, argument arrays and `shell: false`. Direct `.exe` and non-Windows entries do not infer this default.

Terminal projection separates `source` from the authentication `provider`, whose precedence is structured error, acquisition, then explicit provider fields. The nullable diagnostic object retains acquisition, the seven acceptance sections actually emitted by 8.4.0 (`overall` plus identity/fetch/content/asset/output/provenance), failure/fallback/warning codes, retry delay, asset and semantic-loss summaries, and trace stage/code pairs. Original engine manifest/JSONL files remain the full evidence. Explicit `error.code` takes precedence over meaningful `error.status` and legacy categories. Terminal failure/action/cancellation is handled before Markdown validation, and local acceptance can only lower the upstream level. Degraded reasons survive archival and local asset warnings.

Records that explicitly report the item was never scheduled remain unscheduled, including items skipped because of batch cancellation. Other aborted records with `request_cancelled` mean cancellation. Unrecognized/incomplete aborted records fail conservatively. The UI includes unscheduled items in ended and retryable counts without counting them as user cancellation.

Authentication is an advisory `auth --help` lookup only when an item needs authentication. Only explicitly declared positional providers can produce `authCommand`; source names are never used as authentication parameters. Lookup failure leaves the task record usable. Resume clears diagnostics and auth guidance for retried items and preserves successful entries.

Receipt-only recovery reads the declared `image_index_path` only at `.paper-fetch-results/<engine-run-id>/<engine-index>/images.json` inside the current execution. A missing index permits Markdown recovery. Present indexes undergo format and identity checks before structured metadata is imported. A v3 manifest also supplies the SHA-256 for this index.

CI replays sanitized 8.4.0 records from `tests/fixtures/paper-fetch-8.4.0`. To run the real CLI offline, set `LITROOT_PAPER_FETCH_842_SOURCE` to the v8.4.2 checkout root and `LITROOT_PAPER_FETCH_PYTHON` to a Python executable with the upstream dependencies. Run `pnpm exec vitest run tests/integration/paper-fetch-offline.test.ts tests/integration/paper-fetch-cancellation.test.ts`.
