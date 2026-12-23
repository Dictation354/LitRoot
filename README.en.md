# LitRoot

[中文](README.md) · [Download LitRoot](https://github.com/Dictation354/LitRoot/releases/latest)

LitRoot is a desktop literature manager with a Chinese interface. Give each research project a local folder for its papers and reading notes. Paste a DOI to fetch a paper, then open it to read the text, inspect equations and tables, and take notes alongside the article.

![Attention Is All You Need open in the LitRoot reader, with an attention equation and results table alongside a reading note](docs/screenshots/reader-notes.png)

## Install

Choose the file for your platform from the [latest release](https://github.com/Dictation354/LitRoot/releases/latest).

| Platform | File to choose |
| --- | --- |
| Windows 11 x64 | Run the installer ending in `windows-x64-unsigned-setup.exe`. If upgrading from the old NSIS installer, uninstall that version first. |
| Linux x64 | Install the `.deb` on Debian or Ubuntu, or make the `.AppImage` executable and open it. |
| macOS 15 or later on Apple Silicon | Open the `arm64-unsigned.dmg`. The package is unsigned and unnotarized, so macOS may show a security prompt on first launch. |

Fetching papers or supplementary files, refreshing papers, and resuming tasks all require **paper-fetch 8.5.0 or a later stable release**. You can browse existing papers and task history without installing paper-fetch. Native mode includes Node.js. For WSL2 on Windows, install both paper-fetch and Node.js in the selected distribution (24.x from 24.23.0 or 26.x from 26.14.0). [Download paper-fetch](https://github.com/Dictation354/paper-fetch-skill/releases/latest)

## Read your first paper

1. **Connect a folder.** Open LitRoot and click **连接项目** (Connect project). Choose an empty folder for a new project. For an existing LitRoot project, select the folder that contains `papers/`.
2. **Add papers.** Click **添加文献** (Add papers) at the top right of the library. Paste a DOI, URL, arXiv ID, title, or citation, then click **开始添加** to start. For a reading list, paste one entry per line. Each archived paper appears as soon as it is ready. The library shows whether you have full text, an abstract, or metadata only.
3. **Read and take notes.** Double-click a paper to open it. In the **笔记** (Notes) panel, choose **本文** for questions about that paper or **项目** for observations across papers. Notes are saved automatically as Markdown.

![The Add papers dialog with a DOI, an arXiv link, and a paper title on separate lines](docs/screenshots/add-papers.png)

## Find papers in your library and follow journals

Search the current project by title, author, or words from the text. Use the year filter to narrow the list. In the reader, open **信息** (Info) to correct details such as the authors or year. Your corrections and notes are preserved when you refresh a paper.

![A deep learning project in the library, with papers sorted by title, a full-text search field, and a year filter](docs/screenshots/library.png)

To follow a journal, add it by name or ISSN under **期刊雷达** (Journal Radar). **最近文献** (Recent papers) shows works first registered with Crossref in the past seven days by default. You can look back up to 30 days. Select the works you want, choose a project, and click **添加到项目** (Add to project) to fetch them.

By default, each subscription follows the whole journal without contacting OpenAlex. Choose **按分类追踪** when adding a journal or open **⋯ → 设置追踪分类** to change an existing subscription. Search [fields, subfields and topics](https://help.openalex.org/data/topics/) in Chinese or English. You can combine branches, select a parent to include all descendants, or uncheck individual children. **全选搜索结果** preserves selections outside the search. **清空选择** clears everything.

Click **保存为方案** to save one category preset locally. Choose **按分类追踪 → 载入方案** to reuse it when adding a journal or editing a subscription. In **设置追踪分类**, expand **选择应用期刊** and check the journals you want to update. Only the checked journals change when you apply the selection. Each journal keeps its own filter, even if you overwrite the preset with **覆盖方案**.

With filtering enabled, LitRoot sends DOIs to OpenAlex in batches. No API key is needed. A paper appears once if any topic matches, with the matching paths in the details pane. Even with all fields selected, pending papers stay hidden and do not count as unread. The journal page shows the pending count for the last 30 days. Each refresh retries those papers. Changing the filter immediately updates the cached list and preserves read status.

## Supplementary files and export

Select **抓取补充材料** (Fetch supplementary files) when adding papers, adding from Journal Radar, or refreshing. This option is off by default. For existing papers, use the library context menu, batch toolbar, or reader menu to fetch attachments separately. This leaves the Markdown and figures untouched. Batch requests skip papers without a DOI and show the number skipped.

Expand **详情** (Details) for a paper in a fetch task to see counts of full-size images, accepted previews, and fallback previews. Only positive counts appear.

Progress shows download and missing file counts and distinguishes confirmed absence from incomplete discovery. Under **信息** (Info), click an attachment name to locate it in the system file manager. An ordinary refresh keeps existing attachments.

Use the library context menu or batch toolbar to export text alone, text with images, or text with both images and supplementary files. Keep the exported `papers/` folder together to preserve relative links. Opening a legacy project leaves files in place. A successful refresh reorganizes that paper’s images. Exporting a legacy paper reorganizes only the exported copy.

## Where are my files?

| Content | Location inside the project folder |
| --- | --- |
| Paper | `papers/Smith_2025_Climate.md` |
| Images, if present | `papers/Smith_2025_Climate_assets/` |
| Supplementary files, if present | `papers/Smith_2025_Climate_supplementary/` |
| Notes for one paper | `notes/papers/<paper-id>.md` |
| Notes for the whole project | `notes/project.md` |
| Your corrections to authors, years, and other metadata | `.litroot/metadata/` |

To back up or move a project, copy its entire folder, including the hidden `.litroot/` directory. Disconnecting a project leaves its files in place. You can reconnect the folder later.

<details>
<summary>Run from source</summary>

Use the [Node.js version specified by the repository](.node-version) and run these commands from the repository root.

```bash
npm install --global pnpm@12.30.1
pnpm install --frozen-lockfile
pnpm dev
```

For development details, see the [architecture guide](docs/architecture.md) and [Windows / WSL2 acceptance guide](docs/windows-acceptance.md).

</details>

[Changelog](CHANGELOG.md) · [Report an issue](https://github.com/Dictation354/LitRoot/issues)
