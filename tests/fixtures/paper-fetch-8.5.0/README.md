# paper-fetch 8.5.0 fixtures

The CLI from tag `v8.5.0` (commit `e6e98fe9`) produced `records.json`, the three synthetic papers, and their image indexes using `../paper-fetch-offline.py`. The records cover complete, degraded and limited delivery, provider failure, manual authentication, stdin cancellation and a rate-limited three-item batch. The capture replaces the temporary directory prefix with `output`. The replay adapter reports the same version as the captured records and materializes the Markdown and image indexes used by LitRoot with their captured hashes.

The publication-year test reads the [upstream 8.5.0 golden Markdown](https://github.com/Dictation354/paper-fetch-skill/blob/v8.5.0/tests/fixtures/golden_criteria/10.1038_s41561-022-00974-7/extracted.md). Its SHA-256 is `d9b096d5a73902607a4ebac07f002b4ca5c9c5e8d1664b82a47300e902e35223`.
