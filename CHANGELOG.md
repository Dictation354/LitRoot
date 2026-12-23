# Changelog

[中文](CHANGELOG_CN.md)

## [1.5.3](https://github.com/Dictation354/LitRoot/releases/tag/v1.5.3) — 2026-12-23

### Changed

- Updated Electron to 45.8.2, Vite to 8.4.5, `@vitejs/plugin-react` to 6.4.0 and TypeScript to 7.1.2.
- Updated pnpm to 12.30.1 and revised the setup instructions. Removed the exceptions to pnpm’s minimum release age for dependencies.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.5.2...v1.5.3)

## [1.5.2](https://github.com/Dictation354/LitRoot/releases/tag/v1.5.2) — 2026-12-17

### Added

- Journal Radar can save one category preset locally. Choose **按分类追踪 → 载入方案** to reuse it when adding a journal or editing a subscription.
- Open **设置追踪分类 → 选择应用期刊** to apply the same categories to the journals you select. Each journal keeps its own filter, even when you overwrite the preset.

### Changed

- Updated Electron to 45.8.1, Vite to 8.4.4, jsdom to 31.3.0 and `@types/react` to 19.3.4.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.5.1...v1.5.2)

## [1.5.1](https://github.com/Dictation354/LitRoot/releases/tag/v1.5.1) — 2026-12-17

### Added

- Journal Radar can now follow OpenAlex fields, subfields and topics. Search in English or Chinese and combine categories across fields when adding a journal. For existing subscriptions, open **⋯ → 设置追踪分类**.
- Each journal shows its tracking scope and pending count. Paper details show matching categories. Changing the scope immediately updates the list and preserves read status.
- Whole-journal tracking remains the default and makes no OpenAlex requests. Filtering looks up DOIs in batches without requiring an API key. Even with all categories selected, pending papers stay hidden and excluded from unread counts. Each refresh retries them.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.5.0...v1.5.1)

## [1.5.0](https://github.com/Dictation354/LitRoot/releases/tag/v1.5.0) — 2026-12-13

### Added

- Optionally fetch supplementary files when adding or refreshing papers. This option is off by default. Fetch supplements for one or more existing papers without changing their text or images. Click a filename in the Info panel to locate it on disk.
- Export text alone, text with images, or text with images and supplementary files. Relative links let you move the exported `papers/` folder as a unit.
- Fetch progress shows downloaded and missing file counts and distinguishes papers with no supplements from incomplete searches. Each paper’s task details also show counts of full-size images, accepted previews, and fallback previews.

### Changed

- Fetching papers or supplements, refreshing papers, and resuming tasks require **paper-fetch 8.5.0 or a later stable release**. You can still browse existing papers and task history without paper-fetch.
- LitRoot stores each paper’s images and supplements in separate folders ending in `_assets/` and `_supplementary/`. Opening an older project preserves its layout. Each paper’s image folder changes only after a successful refresh. A standard refresh keeps existing supplements.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.4.4...v1.5.0)

## [1.4.4](https://github.com/Dictation354/LitRoot/releases/tag/v1.4.4) — 2026-12-12

### Added

- Restrict library search to a single field: title, authors, journal / venue, DOI, abstract, keywords, or body. The default "All fields" scope searches as before. Abstract, keyword, and body searches show a highlighted snippet from the matching field.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.4.3...v1.4.4)

## [1.4.3](https://github.com/Dictation354/LitRoot/releases/tag/v1.4.3) — 2026-12-08

### Improved

- Deleting a paper also removes its unshared local images, fetched metadata, and any image directories left empty. LitRoot keeps images referenced by other papers, notes, and manually edited metadata.
- Updated Electron to 45.6.1 and pnpm to 12.26.0.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.4.2...v1.4.3)

## [1.4.2](https://github.com/Dictation354/LitRoot/releases/tag/v1.4.2) — 2026-12-06

### Added

- Delete a single paper or multiple selected papers from the library context menu. After confirmation, LitRoot permanently deletes the selected Markdown files and refreshes the list. Notes, metadata, and images are retained. LitRoot reports when another copy remains indexed.

### Documentation

- Updated the Chinese and English getting-started guides with screenshots of the library, paper import, and reader with notes.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.4.1...v1.4.2)

## [1.4.1](https://github.com/Dictation354/LitRoot/releases/tag/v1.4.1) — 2026-12-03

### Improved

- Starting, refreshing, or resuming a fetch requires paper-fetch 8.4.2 or a later stable release. Batch fetches support 1–16 concurrent workers, with a default of 4.
- Compatibility checks and WSL service diagnostics allow more time to complete. A compatibility timeout now identifies the command that timed out.

### Fixed

- Receipt recovery validates the item's `images.json` and preserves commas within author names and keywords. When the index is missing, LitRoot can still recover the paper from Markdown.
- Updated `@vitejs/plugin-react` to 6.3.1 to restore React Fast Refresh when Vite 8.4 uses extended filesystem restrictions.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.4.0...v1.4.1)

## [1.4.0](https://github.com/Dictation354/LitRoot/releases/tag/v1.4.0) — 2026-12-02

### Improved

- Workspace tabs now share the title bar. Press Ctrl+K (⌘K on macOS) to search the current project's full text, switch projects, jump to a journal, or run a command.
- The Markdown reader offers a section outline and adjustable text size. The workspace supports light, dark, and system themes. Journal Radar lets you preview entries and toggle their read status with the space bar.
- Starting or resuming a fetch requires a stable paper-fetch release of 8.4.0 or later. Task details show sources, reasons for degraded results, and asset quality. Existing papers and task history remain accessible.

### Fixed

- Fixed local paper image URL encoding in the Electron sandbox, including paths with non-ASCII characters.
- Fixed an intermittent “run active” error when resuming a fetch immediately after cancellation.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.3.3...v1.4.0)

## [1.3.3](https://github.com/Dictation354/LitRoot/releases/tag/v1.3.3) — 2026-11-27

### Fixed

- Fixed a Journal Radar refresh failure in Nature and other journals when a page contains a paper with more than 1,000 authors. LitRoot keeps the first 50 nonempty names in byline order and removes duplicates from that selection.
- Fetches, unread counts, and cache retention now use the same 30-day window based on when a DOI was first registered with Crossref. Existing subscriptions pick up the new window automatically.
- Browse the past 1, 3, 7, 14, or 30 days, with 7 days selected by default. Startup and hourly cleanup remove expired radar entries even when a refresh fails. Read status within the window and papers already added to projects are preserved.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.3.2...v1.3.3)

## [1.3.2](https://github.com/Dictation354/LitRoot/releases/tag/v1.3.2) — 2026-11-20

### Improved

- Journal Radar backfills 30 days of Crossref records across a journal's ISSNs when adding a subscription, deduplicates by DOI, and lets you cancel the initial fetch.
- Added a 90-day view and retention window, preserved partial publication dates, and used Crossref indexing dates to pick up records indexed after the previous refresh.
- The feed database upgrade keeps existing Crossref subscriptions and clears legacy RSS subscriptions and entries.

### Fixed

- Recovered single-paper results from paper-fetch 8.0.0 receipts using the detailed manifest or the receipt's Markdown paths, with artifact validation.
- Distinguished unscheduled batch items from cancellations and failures, and displayed formula and table quality counts in task details.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.3.1...v1.3.2)

## [1.3.1](https://github.com/Dictation354/LitRoot/releases/tag/v1.3.1) — 2026-11-18

### Fixed

- Restore the option to continue unfinished fetches after an unexpected shutdown, including AMS fetches retried after manual authentication.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.3.0...v1.3.1)

## [1.3.0](https://github.com/Dictation354/LitRoot/releases/tag/v1.3.0) — 2026-11-17

### Improved

- Support paper-fetch 7.7 browser profile waiting, execution, and completion stages throughout progress persistence and the task dialog.
- Recover single-paper results from schema-v1 stdout receipts, preferring their detailed schema-v2 manifests and retaining artifact hash validation.

### Fixed

- Exclude `.paper-fetch-results` reading snapshots from paper scans to prevent internal `body.md` files from taking ownership of a paper or causing duplicate conflicts.
- Preserve the official Windows launcher's bundled Node defaults for browser and formula tools, while respecting user overrides and older installers.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.2.4...v1.3.0)

## [1.2.4](https://github.com/Dictation354/LitRoot/releases/tag/v1.2.4) — 2026-11-15

### Fixed

- Read paper-fetch publication years from `publication_dates`, preferring print, online, issued, then unspecified dates, with legacy field fallback.
- Automatically refresh existing cached metadata while preserving paper IDs, Markdown, and user year overrides, including explicitly cleared years.
- Add the real paper-fetch 7.6.2 golden fixture and regression coverage, alongside offline CLI integration coverage for paper-fetch 7.3.4.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.2.3...v1.2.4)

## [1.2.3](https://github.com/Dictation354/LitRoot/releases/tag/v1.2.3) — 2026-11-06

### Improved

- Support Node.js 26.x for development, builds, and WSL services alongside Node.js 24.15+ (24.x).
- Update runtime diagnostics and documentation to reflect the supported Node.js versions.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.2.2...v1.2.3)

## [1.2.2](https://github.com/Dictation354/LitRoot/releases/tag/v1.2.2) — 2026-11-01

### Fixed

- Fix the missing Linux application icon after installing the deb package by providing standard-size icons for the hicolor theme, including 512×512.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.2.1...v1.2.2)

## [1.2.1](https://github.com/Dictation354/LitRoot/releases/tag/v1.2.1) — 2026-10-26

### Fixed

- Allow project entries to be disconnected after their directories have been deleted, and clear stale service registrations without requiring the project to be loaded.
- Replace garbled Windows system errors when paper-fetch is missing from PATH with readable installation and configuration guidance.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.2.0...v1.2.1)

## [1.2.0](https://github.com/Dictation354/LitRoot/releases/tag/v1.2.0) — 2026-10-23

### Improved

- Replace KaTeX with MathJax 4.1.3 for synchronous offline SVG rendering and assistive MathML, with bundled TeX, mhchem, and bbm fonts and expanded TeX extension support.
- Share the formula engine with paper-fetch 7.2.0, with generated-source and SHA-256 consistency checks; verify compatibility through offline CLI integration and reader tests.
- Isolate macros and diagnostics per document, and display failed formulas as source TeX with an error tooltip while continuing to render the remaining body.
- Preserve Markdown formula delimiters and source TeX, adapt display styling and text search to MathJax, and remove unused KaTeX dependencies through a parser-preserving pnpm patch.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.1.4...v1.2.0)

## 1.1.4 — 2026-09-27

- Require paper-fetch 7.0.1+ stable and JSONL progress/control support before creating or resuming tasks.
- Preserve official Windows installer configuration with user overrides taking precedence.
- Retain source/acquisition and acceptance diagnostics, preserve failure/fallback causes, and provide supported manual auth commands as a separate field.
- Distinguish unscheduled batch items from cancellations and persist completion order from actual terminal events across recovery.
- Add genuine 7.0.1 contract fixtures and optional offline CLI integration; older task records remain readable.

## [1.1.3](https://github.com/Dictation354/LitRoot/releases/tag/v1.1.3) — 2026-09-13

### Fixed

- Move the selected-paper count to the existing pagination footer so selecting papers no longer shifts the library table or causes a double-click to hit another paper.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.1.2...v1.1.3)

## [1.1.2](https://github.com/Dictation354/LitRoot/releases/tag/v1.1.2) — 2026-09-12

### Fixed

- Archive fetched papers directly in `papers/` using the generated filename, without an identity-based subdirectory.
- Refuse to overwrite existing papers or attachments when filenames collide, and report the conflict.
- Preserve relative image paths when copying local attachments into the archive.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.1.1...v1.1.2)

## [1.1.1](https://github.com/Dictation354/LitRoot/releases/tag/v1.1.1) — 2026-09-09

### Fixed

- Stop continuous rescanning and alternating “Scanning” / “Ready” status when multiple Markdown files share a paper identity, such as the same DOI or a shared source URL when no DOI is present.
- Keep the currently indexed version and record other copies as conflicts without modifying the source files. Preserve the selected version across restarts and index cache rebuilds.
- Avoid rewriting unchanged conflict records or emitting scan notifications for unchanged results.
- Let a remaining copy take over when the indexed file is deleted, preserving the paper ID, metadata overrides, and note association. Remove conflict records when duplicate files are deleted.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.1.0...v1.1.1)

## [1.1.0](https://github.com/Dictation354/LitRoot/releases/tag/v1.1.0) — 2026-09-07

### Added

- Journal Radar and a subscription inbox, with improved literature workspace interactions.
- Live fetch progress and cancellation for individual papers.
- Page size preferences and fetching without a fixed batch size limit.

### Improved and fixed

- Preserve note and metadata drafts, and improve unsaved-change prompts and application exit handling.
- Improve Markdown reading, scroll position handling, dialog interactions, and error feedback.
- Fix timing-dependent cancellation tests and Windows checkout failures in CI.

[Full changes](https://github.com/Dictation354/LitRoot/compare/v1.0.0...v1.1.0)

## [1.0.0](https://github.com/Dictation354/LitRoot/releases/tag/v1.0.0) — 2026-08-29

### Added

- Initial stable release of the project-scoped local literature manager for paper-fetch Markdown.
- Support for native Windows 11 x64 and WSL2, Linux x64, and macOS 15+ on Apple Silicon.
- Markdown reading with local images, GFM tables, code, and KaTeX math; project-local full-text search, year filtering, metadata overrides, batch fetching, and project/per-paper notes.
- A bilingual Inno Setup installer for Windows, with installation, runtime, and uninstallation checks in CI.
- SHA-256 checksum files for Windows, Linux, and macOS packages.

### Fixed

- Avoid repeating the first body heading below the title on the paper reading page.
