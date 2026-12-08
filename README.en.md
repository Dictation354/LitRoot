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

To fetch new papers, also install **paper-fetch 8.4.2 or a later stable release**. You can skip this step to browse an existing paper-fetch collection. Native mode includes Node.js. For WSL2 on Windows, install both paper-fetch and Node.js in the selected distribution (24.x from 24.23.0 or 26.x from 26.14.0). [Download paper-fetch](https://github.com/Dictation354/paper-fetch-skill/releases/latest)

## Read your first paper

1. **Connect a folder.** Open LitRoot and click **连接项目** (Connect project). Choose an empty folder for a new project. For an existing LitRoot project, select the folder that contains `papers/`.
2. **Add papers.** Click **添加文献** (Add papers) at the top right of the library. Paste a DOI, URL, arXiv ID, title, or citation, then click **开始添加** to start. For a reading list, paste one entry per line. Each archived paper appears as soon as it is ready. The library shows whether you have full text, an abstract, or metadata only.
3. **Read and take notes.** Double-click a paper to open it. In the **笔记** (Notes) panel, choose **本文** for questions about that paper or **项目** for observations across papers. Notes are saved automatically as Markdown.

![The Add papers dialog with a DOI, an arXiv link, and a paper title on separate lines](docs/screenshots/add-papers.png)

## Find papers in your library and follow journals

Search the current project by title, author, or words from the text. Use the year filter to narrow the list. In the reader, open **信息** (Info) to correct details such as the authors or year. Your corrections and notes are preserved when you refresh a paper.

![A deep learning project in the library, with papers sorted by title, a full-text search field, and a year filter](docs/screenshots/library.png)

To follow a journal, add it by name or ISSN under **期刊雷达** (Journal Radar). **最近文献** (Recent papers) shows works first registered with Crossref in the past seven days by default. You can look back up to 30 days. Select the works you want, choose a project, and click **添加到项目** (Add to project) to fetch them.

## Where are my files?

| Content | Location inside the project folder |
| --- | --- |
| Papers and their images | `papers/` |
| Notes for one paper | `notes/papers/<paper-id>.md` |
| Notes for the whole project | `notes/project.md` |
| Your corrections to authors, years, and other metadata | `.litroot/metadata/` |

To back up or move a project, copy its entire folder, including the hidden `.litroot/` directory. Disconnecting a project leaves its files in place. You can reconnect the folder later.

<details>
<summary>Run from source</summary>

Use the [Node.js version specified by the repository](.node-version) and run these commands from the repository root.

```bash
npm install --global pnpm@12.26.0
pnpm install --frozen-lockfile
pnpm dev
```

For development details, see the [architecture guide](docs/architecture.md) and [Windows / WSL2 acceptance guide](docs/windows-acceptance.md).

</details>

[Changelog](CHANGELOG.md) · [Report an issue](https://github.com/Dictation354/LitRoot/issues)
