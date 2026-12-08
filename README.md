# LitRoot

[English](README.en.md) · [下载安装包](https://github.com/Dictation354/LitRoot/releases/latest)

LitRoot 是一款中文桌面文献管理器。你可以为每个课题选一个本地文件夹，把论文和阅读笔记放在一起。粘贴 DOI 就能获取文献；双击论文即可阅读正文、查看公式和表格，在旁边写下自己的笔记。

![LitRoot 阅读器中打开的 Attention Is All You Need，左侧为论文正文、注意力公式和结果表格，右侧为本文笔记](docs/screenshots/reader-notes.png)

## 安装

从发布页选择与你的系统对应的文件。[下载 LitRoot](https://github.com/Dictation354/LitRoot/releases/latest)

| 系统 | 选择哪个文件 |
| --- | --- |
| Windows 11 x64 | 下载并运行 `windows-x64-unsigned-setup.exe` 结尾的安装程序。从旧版 NSIS 安装包升级时，先卸载旧版。 |
| Linux x64 | Debian 或 Ubuntu 可安装 `.deb`；使用 `.AppImage` 时，先赋予文件执行权限再打开。 |
| macOS 15 及以上（Apple Silicon） | 打开 `arm64-unsigned.dmg`。安装包未经签名和公证，首次打开时系统可能提示安全确认。 |

如果要抓取新论文，还需要安装 **paper-fetch 8.4.2 或更高正式版**。只浏览已有的 paper-fetch 文献可以跳过这一步。本机模式自带 Node.js；在 Windows 上选择 WSL2 时，请在所选发行版内安装 paper-fetch 和 Node.js（24.x 至少 24.23.0，或 26.x 至少 26.14.0）。[下载 paper-fetch](https://github.com/Dictation354/paper-fetch-skill/releases/latest)

## 从第一篇论文开始

1. **连接项目。** 打开 LitRoot，点击「连接项目」，选择一个本机文件夹。新课题可以从空文件夹开始；已有 LitRoot 项目则选择包含 `papers/` 的上一级目录。
2. **添加文献。** 点击文献库右上角的「添加文献」，粘贴 DOI、链接、arXiv ID、标题或引用条目，再点「开始添加」。整理一份参考文献清单时，每行放一篇即可。每篇处理完成后就能在文献库查看，列表会区分全文、仅摘要和仅元数据。
3. **阅读并记笔记。** 双击文献打开阅读器。右侧「笔记」里的「本文」适合记录对这篇论文的问题，「项目」适合整理多篇论文的共同发现。笔记以 Markdown 自动保存。

![添加文献窗口，输入框按行混合填写 DOI、arXiv 链接和论文标题](docs/screenshots/add-papers.png)

## 找回读过的论文，发现新文献

在文献库输入标题、作者或正文里的词，可以搜索当前课题的文献，也可以按年份缩小范围。在阅读器右侧的「信息」面板可以修正作者、年份等书目信息；刷新论文时会保留你的修改和笔记。

![深度学习演示项目的文献库，包含按标题排列的论文、搜索框和年份筛选](docs/screenshots/library.png)

想跟进某本期刊时，在侧栏「期刊雷达」按刊名或 ISSN 添加期刊。「最近文献」默认显示近 7 天内首次登记到 Crossref 的论文，最多可查看近 30 天。选中感兴趣的条目后，指定目标项目并点击「添加到项目」，即可开始抓取。

## 我的文件在哪里？

| 内容 | 项目文件夹中的位置 |
| --- | --- |
| 论文正文及配图 | `papers/` |
| 单篇论文的笔记 | `notes/papers/<paper-id>.md` |
| 整个课题的笔记 | `notes/project.md` |
| 手动修正的作者、年份等信息 | `.litroot/metadata/` |

备份或迁移课题时，复制整个项目文件夹，包括隐藏的 `.litroot/`。在侧栏断开项目后，文件仍保存在原处，随时可以重新连接。

<details>
<summary>从源码运行</summary>

使用仓库指定的 [Node.js 版本](.node-version)，在仓库根目录执行以下命令。

```bash
npm install --global pnpm@12.26.0
pnpm install --frozen-lockfile
pnpm dev
```

开发文档包括[架构说明](docs/architecture.md)和 [Windows / WSL2 验收步骤](docs/windows-acceptance.md)。

</details>

[更新日志](CHANGELOG_CN.md) · [反馈问题](https://github.com/Dictation354/LitRoot/issues)
