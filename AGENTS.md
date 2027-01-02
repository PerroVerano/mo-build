# MoBuild 维护约定

编辑前先看 [README](README.md) 和相关模块，涉及数据或跨进程改动时先读[架构说明](docs/architecture.md)。Agent 设计任务的协议另见 [docs/agent.md](docs/agent.md)。

未验证的规则和平台见 [TODO.md](TODO.md)。地形逐项复核保留在[校准清单](docs/terrain-calibration.md#待定清单)，总表只引用对应章节。

## macOS 开发纪律

- **开发、调试和测试产生的应用包不得出现在 Mac 启动台。** 使用 `npm run dev`、`npm start` 和 `npm run test:electron`。不要在项目中直接运行 `electron .` 或自行解压运行时。
- **启动前先检查本项目已有的开发进程，优先复用窗口。** 需要重启时，按项目路径和启动参数确认旧实例，正常退出并等到对应监听进程、临时目录回收。结束后核对一次，只保留用户需要查看的实例，默认最多一个。macOS 关闭窗口后进程可能仍在，退出应用用 ⌘Q。遇到未保存提示保留现场，不要按 Electron 名称批量结束进程。
- 不把开发包复制、链接或安装到 `/Applications`、`~/Applications`，不在桌面、仓库、`dist/` 或 `release/` 留下展开的 `.app`。不要用 Finder 打开临时包。
- 默认构建和测试不打包应用。显式执行 `npm run package:mac` 时在独立临时目录中组装、验证、压缩并清理，仅保留 ZIP。不要重置 Launchpad、Dock、Spotlight 或 Launch Services 数据库。不要修改其他 Electron 应用或系统偏好。
- 改过启动或打包流程后，在 macOS 实测退出和清理，检查项目内没有残留的 `.app`。临时运行时的 Dock 图标与持久安装分开看待。

## 修改范围

- `src/main/` 负责 Electron 生命周期、受限预加载桥和文件对话框。保持 sandbox、contextIsolation、webSecurity 开启，禁止向页面暴露 Node、通用 IPC 或任意文件路径。
- `src/core/` 只做数据处理。桌面版、离线页和 CLI 共用坐标、方案序列化、校验与示例。通过模块导入复用，禁止用源码字符串切片、拼接函数或 eval。
- `src/renderer/` 负责项目标签、整岛蓝图、组件库、视图和交互。2D、3D 和 Agent 共用当前蓝图及撤销记录。预览使用独立数据，确认后才提交。桌面文件句柄只留在主进程。
- 开发阶段只维护当前 `.mobuild` 项目、`.mopart` 组件和 `window.MoBuild` 接口。直接更新格式、样例、测试和文档，不加旧存档迁移、别名或固定页表。个人文件留在原处。
- `src/core/grid.js` 负责地板格和地形格的坐标、偏移与支撑范围，`src/core/construction.js` 负责材料和编辑规则。物品、路面使用地板格，山体、河流使用地形格。切换时保持相机与数据不动，核对 52 × 52 平顶上的 51 × 51 地板、拾取、物品占地和出图。2D 和 3D 通过 `stroke.js` 处理笔画，通过 `placement.js` 处理物品。新增字段需同步核对项目与组件序列化、撤销、Agent 底稿、出图和重开。未定位的物品只用于预览。
- 修改施工逻辑先核对[规则来源和实机复核项](docs/construction-rules.md)。`src/core/rules.js` 管理硬性几何检查，`src/core/review.js` 管理待复核项。界面第 1–8 层对应协议高度 0–7。务必同时验证悬停、整笔提交与回滚、已有冲突局部修复、跨选区的 Agent 操作以及组件边缘。
- 保留 V2 数据与已保存的个人方案。不要回写游戏、读取项目外的地图缓存或把用户方案混进工具包。修改地图规则时核对固定区、两格环岛线、显式零层、多项目和多蓝图隔离。
- `src/core/project.js` 处理项目和组件文件，`components.js` 负责捕获、旋转、占地与底稿恢复。蓝图内的实例是独立副本。新增编辑入口必须检查组件范围和地板四角支撑。移动、覆盖、拆开、移除和撤销都要验证，特别是跨界物品、相邻铺装和校准后的固定用地。
- `src/core/layers.js` 管理每张蓝图的图层和步骤，`steps.js` 负责差分和还原，面板与预览在 `src/renderer/layers/`。图层顺序只用于显示，施工顺序由 `stack.steps` 决定。新增编辑入口要核对锁定、整笔回滚、撤销及重开。隐藏、回看和删除共用 `planWithout`，保留后续步骤和施工检查。修改布局字段同时核对差分、组件底稿、双格网高亮和 Agent。图层历史保存在 `.mobuild`，不随 `.mopart` 导出。
- 内置组件在 `src/core/library.js` 生成。示例项目 `src/core/example.js` 使用与用户相同的放置校验。修改组件时核对导入件的名称、作者和来源在放置、移动、另存、跨项目复制和重开后保持只读。只有自己的组件在导出副本时可署名，`.mopart` 不携带创建编号。构建不依赖项目外的施工图文件。
- 编辑源码、`docs/`、`examples/` 和 `scripts/`，不要直接改 `dist/`、`release/` 或依赖目录。新增依赖同步更新锁文件。分发清单采用白名单，清理仅删除可再生成的已知文件。
- 回答游戏攻略问题时，先查小忆的腾讯手册，再查专题 Wiki，最后通用搜索。

## 推送约定

只向 Gitea 的 `main` 分支推送（`git push origin main`）。GitHub 由 Gitea Actions 自动同步，禁止直接向 GitHub 推送。`github-start` 是固定的同步起点，禁止移动、删除或重建该标签。

## 部署网页版

- 用户明确要求「部署」时，在仓库根目录直接运行 `node scripts/deploy-cloudflare.js`。脚本运行 `npm run web -- --home`，按 [站点白名单](scripts/site.js) 在临时目录组装首页、公开资源、`app/index.html` 工作台和根目录 `LICENSE`，发布到现有 Cloudflare Worker `mobuild`。部署与 Git 推送相互独立，不自动提交、推送或打标签。
- 等脚本完成，反馈 [正式站点](https://mobuild.app/)、构建版本、Cloudflare 版本和线上文件核验结果。若构建包含未提交的源码，须注明并附上首页 SHA-256 前 12 位。
- 失败时说明停在哪一步。若已经上传但核验未通过，先用 `node scripts/deploy-cloudflare.js --verify` 重新核验，避免重复发布。
- 仅演练用 `--dry-run`。需要重新授权时用 `--login`，由用户在 Cloudflare 官方页面确认。脚本仅存于本机，禁止把脚本或凭据加入 Git。

## 提交前自检

1. 使用 `npm ci` 安装锁定依赖。按需运行 `npm run format`。所有代码修改执行 `npm run check`。
2. 桌面、预加载、UI、模板或渲染改动执行 `npm run test:electron`。涉及分发时验证 `npm run bundle` 和 ZIP 内容。发布网页版前运行 `npm run web`，确认 `dist/web/` 只有 `index.html` 和 `LICENSE`。涉及 macOS 打包时另验 `npm run package:mac`。
3. 说明实际验证过的平台与未测部分。保持 README、命令、输出路径、示例和协议说明一致。
