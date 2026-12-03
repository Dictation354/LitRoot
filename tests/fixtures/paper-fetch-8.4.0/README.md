# paper-fetch 8.4.0 fixtures

The tagged 8.4.0 CLI produced `records.json`, the three synthetic papers, and their image indexes using `../paper-fetch-offline.py`. The records cover complete, degraded and limited delivery, provider failure, manual authentication, stdin cancellation and a rate-limited three-item batch. The capture replaces the temporary directory prefix with `output`. The replay adapter reports a compatible executable version while preserving each captured record’s original `tool_version`. The replay materializes the Markdown and image indexes used by LitRoot with their captured hashes.

The publication-year test reads the [upstream 8.4.0 golden Markdown](https://github.com/Dictation354/paper-fetch-skill/blob/v8.4.0/tests/fixtures/golden_criteria/10.1038_s41561-022-00974-7/extracted.md). Its SHA-256 is `67883a3ea1f9f01cbafbf5295228debe89110ab3efc18ab3616a24f066a95af7`.
