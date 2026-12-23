# 更新日志

[English](CHANGELOG.md)

## [1.5.3](https://github.com/Dictation354/LitRoot/releases/tag/v1.5.3) — 2026-12-23

### 变更

- 更新 Electron 至 45.8.2、Vite 至 8.4.5、`@vitejs/plugin-react` 至 6.4.0、TypeScript 至 7.1.2。
- 开发环境使用的 pnpm 更新至 12.30.1，同步更新安装说明，并移除部分依赖的最短发布时间限制豁免。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.5.2...v1.5.3)

## [1.5.2](https://github.com/Dictation354/LitRoot/releases/tag/v1.5.2) — 2026-12-17

### 新增

- 期刊雷达可在本机保存一套分类方案。添加期刊或调整追踪范围时，选择「按分类追踪」→「载入方案」即可复用。
- 在「设置追踪分类」中展开「选择应用期刊」，可将同一组分类一次应用到勾选的期刊。各刊的设置彼此独立，覆盖方案不会改变已应用的追踪范围。

### 变更

- 更新 Electron 至 45.8.1、Vite 至 8.4.4、jsdom 至 31.3.0、`@types/react` 至 19.3.4。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.5.1...v1.5.2)

## [1.5.1](https://github.com/Dictation354/LitRoot/releases/tag/v1.5.1) — 2026-12-17

### 新增

- 期刊雷达支持按 OpenAlex 学科、子学科和研究主题追踪文献。添加期刊时可用中英文搜索并跨学科多选，已有订阅可从「⋯」→「设置追踪分类」调整范围。
- 单刊页面显示追踪范围和待分类数量，文献详情列出匹配的分类。切换范围后立即更新列表，保留已读状态。
- 默认追踪整刊，不查询 OpenAlex。开启分类后，LitRoot 会按 DOI 批量查询，无需配置密钥。即使全选，待分类文献也暂时隐藏，不计入未读，刷新时会自动补查。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.5.0...v1.5.1)

## [1.5.0](https://github.com/Dictation354/LitRoot/releases/tag/v1.5.0) — 2026-12-13

### 新增

- 添加或刷新论文时可勾选「抓取补充材料」，默认关闭。已有论文可单篇或批量补抓，正文和配图保持不变。在「信息」面板中点击文件名即可定位附件。
- 导出时可选择仅文本、文本和图片，或文本、图片和补充材料。导出的 `papers/` 目录使用相对链接，可整体移动。
- 抓取任务会显示补充材料的下载和缺失数量，区分已确认无附件和查找未完成。单篇任务详情还会显示原图、合格预览和降级预览的数量。

### 变更

- 抓取正文或补充材料、刷新论文和恢复任务需要 **paper-fetch 8.5.0 或更高正式版**。浏览已有文献和历史任务无需安装 paper-fetch。
- 每篇论文的配图和补充材料分别存放在以 `_assets` 和 `_supplementary` 结尾的目录中。打开旧项目时保留原有布局，成功刷新后才更新该篇论文的配图目录。普通刷新会保留已有附件。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.4.4...v1.5.0)

## [1.4.4](https://github.com/Dictation354/LitRoot/releases/tag/v1.4.4) — 2026-12-12

### 新增

- 文献库搜索可限定字段：标题、作者、期刊 / 会议、DOI、摘要、关键词或正文。默认的“全部字段”与之前的搜索方式相同。按摘要、关键词或正文搜索时，会显示该字段中命中的高亮片段。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.4.3...v1.4.4)

## [1.4.3](https://github.com/Dictation354/LitRoot/releases/tag/v1.4.3) — 2026-12-08

### 改进

- 删除文献时会一并清理该文献独有的本地配图、抓取元数据和因此变空的配图目录。其他文献仍在引用的配图、笔记和手动修改的元数据会保留。
- 将 Electron 更新至 45.6.1，pnpm 更新至 12.26.0。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.4.2...v1.4.3)

## [1.4.2](https://github.com/Dictation354/LitRoot/releases/tag/v1.4.2) — 2026-12-06

### 新增

- 在文献列表右键菜单中删除单篇或批量删除所选文献。确认后永久删除对应的 Markdown 正文并刷新列表。笔记、元数据和配图会保留，其他副本仍在列表中时会显示提示。

### 文档

- 更新中英文入门指南，加入文献列表、添加文献和阅读器笔记的截图。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.4.1...v1.4.2)

## [1.4.1](https://github.com/Dictation354/LitRoot/releases/tag/v1.4.1) — 2026-12-03

### 改进

- 创建、刷新和恢复抓取任务需要 paper-fetch 8.4.2 或更高正式版。批量抓取支持 1–16 个并发任务，默认 4 个。
- 延长 paper-fetch 兼容性检查和 WSL 服务诊断的等待时间。兼容性检查超时时会显示具体命令。

### 修复

- 从抓取回执恢复文献时，校验当前条目的 `images.json`，保留作者名和关键词内部的逗号。索引缺失时仍可从 Markdown 恢复正文。
- 将 `@vitejs/plugin-react` 更新至 6.3.1，修复 Vite 8.4 启用扩展文件访问限制时 React 热更新失效的问题。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.4.0...v1.4.1)

## [1.4.0](https://github.com/Dictation354/LitRoot/releases/tag/v1.4.0) — 2026-12-02

### 改进

- 工作区标签页整合到标题栏。按 Ctrl+K（macOS 上为 ⌘K）可搜索当前项目的论文全文、切换项目、跳转到期刊或执行常用命令。
- Markdown 阅读器支持章节目录和正文字号调节，工作区支持浅色、深色和跟随系统的外观。期刊雷达支持预览文献并用空格切换已读状态。
- 抓取与恢复任务要求 paper-fetch 8.4.0 或更高正式版。任务详情展示来源、降级原因和资产质量，既有文献与历史任务仍可查看。

### 修复

- 修复 Electron 沙箱中本地论文图片的地址编码，支持含非 ASCII 字符的路径。
- 修复任务刚显示已取消时立即恢复，偶尔提示“抓取任务仍在运行”的问题。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.3.3...v1.4.0)

## [1.3.3](https://github.com/Dictation354/LitRoot/releases/tag/v1.3.3) — 2026-11-27

### 修复

- 修复 Nature 等期刊遇到超过 1,000 位作者的论文时整页刷新失败的问题。作者仍按署名顺序取前 50 个非空姓名后去重。
- 期刊雷达按 DOI 首次登记到 Crossref 的时间，将抓取、未读计数和缓存保留统一为最近 30 天。已有订阅自动使用新范围，无需重新订阅。
- 浏览范围可选 1、3、7、14 或 30 天，默认 7 天。启动时及运行期间每小时都会清理过期雷达条目，即使刷新失败也会执行。清理保留窗口内的已读状态和已加入项目的文献。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.3.2...v1.3.3)

## [1.3.2](https://github.com/Dictation354/LitRoot/releases/tag/v1.3.2) — 2026-11-20

### 改进

- 期刊雷达添加订阅时，按期刊的多个 ISSN 从 Crossref 回填最近 30 天的记录，按 DOI 去重，并支持取消首次抓取。
- 新增 90 天视图和保留期限，保留出版日期的原始精度，并按 Crossref 索引时间补抓上次刷新后才入索引的记录。
- 期刊雷达数据库升级保留已有的 Crossref 订阅，并清除旧版 RSS 订阅及条目。

### 修复

- 支持从 paper-fetch 8.0.0 回执恢复单篇结果，使用详细 manifest 或回执中的 Markdown 路径，并校验产物。
- 区分批量未调度、取消和失败，在任务详情中显示公式和表格的质量计数。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.3.1...v1.3.2)

## [1.3.1](https://github.com/Dictation354/LitRoot/releases/tag/v1.3.1) — 2026-11-18

### 修复

- 修复异常退出后无法继续未完成抓取任务的问题，包括完成 AMS 人工认证后发起的重试。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.3.0...v1.3.1)

## [1.3.0](https://github.com/Dictation354/LitRoot/releases/tag/v1.3.0) — 2026-11-17

### 改进

- 兼容 paper-fetch 7.7 的浏览器 profile 等待、执行及结束阶段，同步进度持久化与任务界面显示。
- 支持从 schema-v1 stdout 回执恢复单篇结果，优先读取详细 schema-v2 manifest，并保留产物哈希校验。

### 修复

- 扫描论文时排除 `.paper-fetch-results` 内部阅读快照，避免 `body.md` 被错误入库或造成重复冲突。
- 保留 Windows 官方入口为浏览器和公式工具设置的内置 Node 默认路径，同时兼容用户覆盖与旧安装包。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.2.4...v1.3.0)

## [1.2.4](https://github.com/Dictation354/LitRoot/releases/tag/v1.2.4) — 2026-11-15

### 修复

- 从 paper-fetch 的 `publication_dates` 读取出版年份，按印刷、在线、发行、未指定类型排序，并兼容旧版日期字段。
- 自动更新已有缓存元数据，保留论文 ID、Markdown 和用户年份覆盖，包括显式清空年份。
- 加入真实 paper-fetch 7.6.2 golden 样本与回归测试，同时纳入 paper-fetch 7.3.4 离线 CLI 集成测试。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.2.3...v1.2.4)

## [1.2.3](https://github.com/Dictation354/LitRoot/releases/tag/v1.2.3) — 2026-11-06

### 改进

- 开发、构建与 WSL 服务新增 Node.js 26.x 支持，同时保留 Node.js 24.15+（24.x）支持。
- 同步更新运行环境诊断提示和文档中的 Node.js 版本要求。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.2.2...v1.2.3)

## [1.2.2](https://github.com/Dictation354/LitRoot/releases/tag/v1.2.2) — 2026-11-01

### 修复

- 为 Linux 提供包含 512×512 在内的标准尺寸图标，安装到 hicolor 主题的有效目录，修复 deb 安装后应用图标为空的问题。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.2.1...v1.2.2)

## [1.2.1](https://github.com/Dictation354/LitRoot/releases/tag/v1.2.1) — 2026-10-26

### 修复

- 项目目录删除后仍可断开对应条目，同时清除服务端残留的注册记录，不再要求项目已加载。
- 修复 Windows 的 PATH 中缺少 paper-fetch 时系统报错乱码的问题，改为清晰的安装和配置提示。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.2.0...v1.2.1)

## [1.2.0](https://github.com/Dictation354/LitRoot/releases/tag/v1.2.0) — 2026-10-23

### 改进

- 使用 MathJax 4.1.3 替代 KaTeX，同步离线渲染 SVG 和辅助 MathML，内置 TeX、mhchem、bbm 字库并扩展 TeX 命令支持。
- 与 paper-fetch 7.2.0 共用公式引擎，通过生成源码和 SHA-256 摘要检查保持一致，并以离线 CLI 联调及阅读器测试验证兼容性。
- 每篇文档独立维护宏与诊断；失败公式显示源 TeX 和错误提示，其余正文继续渲染。
- 保留 Markdown 公式定界规则与源 TeX，适配 MathJax 显示样式和正文搜索，并通过保留解析器行为的 pnpm 补丁移除未使用的 KaTeX 依赖。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.1.4...v1.2.0)

## 1.1.4 — 2026-09-27

- 新建/恢复任务前统一检查 paper-fetch 7.0.1+ 正式版本及 JSONL 进度/控制能力。
- Windows 官方入口保留安装配置，用户显式配置优先。
- 保存来源、获取路线和验收诊断，保留失败/降级原因，独立提供受支持的人工认证命令。
- 区分批量未调度与取消，按真实 terminal 事件记录完成顺序并在恢复后继续计数。
- 增加真实 7.0.1 契约 fixture 与可选离线 CLI 联调；旧任务记录保持可读。

## [1.1.3](https://github.com/Dictation354/LitRoot/releases/tag/v1.1.3) — 2026-09-13

### 修复

- 将已选文献数量移至现有底部分页栏，修复选中文献后列表位移、导致双击误点其他文献的问题。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.1.2...v1.1.3)

## [1.1.2](https://github.com/Dictation354/LitRoot/releases/tag/v1.1.2) — 2026-09-12

### 修复

- 抓取的论文保留生成的文件名，直接归档到 `papers/`，不再创建基于论文身份的子目录。
- 论文或附件重名时拒绝覆盖已有文件，并提示冲突。
- 复制本地附件到归档目录时保留图片相对路径。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.1.1...v1.1.2)

## [1.1.1](https://github.com/Dictation354/LitRoot/releases/tag/v1.1.1) — 2026-09-09

### 修复

- 修复多个 Markdown 文件共享论文身份（例如相同 DOI，或无 DOI 时相同的来源 URL）导致持续重扫、“扫描中 / 已就绪”反复切换的问题。
- 保留当前已索引版本，将其余副本记录为冲突，不修改原始文件；重启或重建索引缓存后仍保留所选版本。
- 相同冲突不再重复写入，扫描结果无变化时不再发送扫描通知。
- 已索引文件删除后，由剩余副本接替，并保留论文 ID、元数据覆盖和笔记关联；重复文件删除后清除对应冲突记录。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.1.0...v1.1.1)

## [1.1.0](https://github.com/Dictation354/LitRoot/releases/tag/v1.1.0) — 2026-09-07

### 新增

- 期刊雷达与订阅收件箱，并改进文献工作区操作。
- 实时抓取进度与单篇论文取消抓取。
- 分页大小偏好设置，移除固定抓取批次上限。

### 改进与修复

- 保留笔记和元数据编辑草稿，改进未保存内容提示与应用退出流程。
- 改进 Markdown 阅读、滚动位置、对话框交互与错误反馈。
- 修复取消状态测试的时序依赖，以及 CI 中的 Windows 代码检出失败。

[完整变更](https://github.com/Dictation354/LitRoot/compare/v1.0.0...v1.1.0)

## [1.0.0](https://github.com/Dictation354/LitRoot/releases/tag/v1.0.0) — 2026-08-29

### 新增

- 面向 paper-fetch Markdown、以项目目录为事实来源的本地文献管理器首个正式版本。
- 支持 Windows 11 x64 本机与 WSL2、Linux x64，以及 macOS 15+ Apple Silicon。
- 支持 Markdown 正文、本地图片、GFM 表格、代码和 KaTeX 数学公式阅读，以及项目内全文搜索、年份筛选、元数据覆盖、批量抓取和项目/逐篇笔记。
- Windows 双语 Inno Setup 安装器，并在 CI 中验证安装、运行时与卸载流程。
- Windows、Linux 和 macOS 安装包的 SHA-256 校验文件。

### 修复

- 修正文献阅读页在页面标题下方重复显示正文一级标题的问题。
