# 开发与打包

## 环境和首次运行

建议使用 Node.js 24。支持的版本范围见 [package.json](../package.json) 中的 `engines.node`。在仓库根目录安装依赖并启动桌面版。

```sh
npm ci
npm run dev
```

首次启动会下载 Electron 并核对校验和。已有依赖和运行时缓存后可以离线开发，构建时无需游戏客户端。

- `npm start` 构建一次并启动桌面版。
- [开发工作台](images/项目-工作区.png)启动时显示欢迎页。点击外侧或按 Esc 进入空白整岛蓝图。「新建项目」可选空白岛屿、随机地形或导入地形。打开「项目 → 打开林湾岛示例」可比较西岸与东岸，也可以在空白蓝图中试放「林间喷泉」。
- `npm run dev` 还会监听源码、数据、示例、Agent 说明及 `build.js`、`paths.js`、`terrain.js`。重建使用新进程读取最新构建配置，避免长期开着的窗口沿用旧的样式清单。页面不会自动刷新，以免打断未保存的编辑。看到构建完成后，先保存项目，再按 ⌘R 或 Ctrl+R。主进程、预加载脚本、启动器与依赖变更需要重启。
- 开发版「视图」菜单可打开开发者工具或重新加载页面。macOS 关闭最后一个窗口后仍可从 Dock 重新打开，按 ⌘Q 退出整个进程并释放临时运行时。

## 本地预览首页

安装依赖后运行 `npm run preview`，访问 [本地首页](http://127.0.0.1:4173/)。预览只监听本机地址，按 `Ctrl+C` 停止。端口被占用时可运行 `npm run preview -- 4174`。换端口后浏览器的本地项目和草稿也会分开保存。

- [首页](../src/home/index.html)的文字、样式、脚本和图片修改后，刷新页面即可查看。页面本身不加载编辑器，浏览器不执行脚本时也能阅读功能说明、打开示例图片和展开常见问题。
- 首屏使用[岛屿规划 SVG](../src/home/island.svg)，手机端保留右侧的岛屿。改图时同时核对窄屏裁切和单独导出的[分享图](../src/home/share.png)（1200 × 630）。
- `/app/` 打开欢迎页。点「宣传首页」会在新标签页打开介绍页面。首页「打开林湾岛示例」使用 `/app/?example=linwan`，沿用首次自动保存选择。打开示例后刷新会回到欢迎页。
- [预览服务](../scripts/preview.js)从白名单读取静态资源，启动时在内存中构建工作台。修改工作台代码后需要重启预览服务。预览不写入 `dist/web/`，不改变桌面版和离线版。

## 发布网页版

正式站的[首页](https://mobuild.app/)在根路径，[工作台](https://mobuild.app/app/)在 `/app/`，可直接收藏工作台网址。原先在同一浏览器、同一站点保存的项目和草稿仍从工作台欢迎页打开。

| 目标 | 构建与发布 |
| --- | --- |
| 独立工作台 | `npm ci && npm run web`，只发布 `dist/web/` 中的 `index.html` 和 `LICENSE` |
| 首页和配套工作台 | `npm ci && npm run web -- --home`，再由 [siteSnapshot](../scripts/site.js) 按白名单组装完整站点 |

两种构建都只在 `dist/web/` 输出工作台和许可。组装完整站点时，将 `dist/web/index.html` 放在 `app/index.html`，将 `LICENSE` 放在站点根目录。首页和资源由清单单独读取，主图用 `island.svg`，分享预览用 `share.png`。托管服务应支持目录索引，保留 `/app/?example=linwan` 的查询参数。不要把整个仓库、`dist/`、个人项目、缓存包或本机生成的物品库上传。若 `dist/web/` 混入其他文件，构建会停止，先检查并移走它们再重试。

用独立的 HTTPS 站点提供原始页面。请关闭托管平台的脚本注入和 HTML 重写。工作台只允许运行构建时计算过摘要的脚本，更改内联代码会导致页面无法启动。使用 Cloudflare 静态资源时，在[响应头规则](https://developers.cloudflare.com/workers/static-assets/headers/)中为 `/` 和 `/app/` 设置 `Cache-Control: public, no-transform, max-age=0, must-revalidate`，避免[自动插入统计脚本](https://developers.cloudflare.com/web-analytics/get-started/)。核验时用 `Accept: text/html` 请求这两页和示例入口，检查响应与文件内容一致。

上线前用一份临时项目试开、保存、刷新和恢复草稿，再核对 3D 视图。浏览器按站点保存数据。换域名、协议或端口前，请提醒使用者先下载项目。站点不提供账号或云端备份。

## 构建和清理

欢迎页右上角显示产品版本和 Git HEAD 的前 10 位。宽窗口底栏另列产品名、作者和构建日期。版本取自 `package.json`，预发布版本省略为零的补丁号，`1.3.0-Beta` 显示为 `1.3-Beta`。日期按构建机本地时间写成 `YYYYMMDD`。从源码压缩包构建或无法读取 Git 时，提交号显示为「未知版本」。

桌面版、离线页和网页版共用[版本图](../ver_img/version_images.md)。构建时将 WebP 内嵌到 HTML，无需原稿或额外下载。封面比例为 5∶2，超宽时保留左侧。更换插画时，更新清单和 `scripts/build.js` 中的 `WELCOME_ART`。1.3-Beta 的发布图按欢迎页最大显示宽度的三倍生成，原稿留在本机。

```sh
cwebp -q 91 -m 6 -sharp_yuv -resize 1980 0 -metadata none ver_img/Lets_plan_1p3_b.png -o ver_img/Lets_plan_1p3_b.webp
```

欢迎页底部的「更新日志」随页面一起打包。每次发布在[更新日志模板](../src/renderer/welcome/changelog.html)的 `#releaseNotes` 开头加一个 `ul`，用 `data-version` 填版本号，`data-date` 填发布日期（`YYYY-MM-DD`）。时间线按发布日期倒序排列，同一天的版本按模板顺序显示。每条更新写在一个 `li` 中，局部加粗用 `strong`，高亮用 `mark`。

| 目标 | 命令 | 去向 |
| --- | --- | --- |
| 首页与工作台本地预览 | `npm run preview` | `http://127.0.0.1:4173/` |
| 独立工作台 | `npm run web` | `dist/web/` |
| 配套首页的工作台 | `npm run web -- --home` | `dist/web/`，再按站点清单组装 |
| 独立页面与 CLI | `npm run build` | `dist/莫建.html`、`dist/莫建Agent/` |
| 可离线分享的工具包 | `npm run bundle` | `dist/莫建-Agent工具包.zip` |
| 联网生成本地物品库 | `npm run items:build` | 用户主目录下的 `.mobuild/items-1911420-33817-v2.json`，与桌面版、CLI 共用 |
| 独立物品数据库 | `npm run items:sqlite -- 物品.sqlite` | 指定的新文件，不覆盖已有文件。[建库与查询](items.md) |
| 当前架构的桌面测试包 | `npm run package:mac` | `release/MoBuild-版本-mac-架构.zip` |
| 地图示例、缩略图和校准清单 | `npm run images` | `docs/images/`、`docs/images/缩略图/`、`docs/V2-层高待定.csv` 和 `docs/V2-校准差异.csv` |

### 生成界面截图

| 内容 | 命令 | 示例 |
| --- | --- | --- |
| 导入菜单 | `MOBUILD_IMPORT_MENU_IMAGES=1 npm run test:electron` | [工作区导入](images/项目-导入菜单.png) |
| 导入器反馈 | `MOBUILD_FEEDBACK_IMAGES=1 npm run test:electron` | [反馈入口](images/项目-导入反馈入口.png)、[提交须知](images/项目-导入反馈须知.png) |
| 物品库截图（模拟数据） | `MOBUILD_ITEM_IMAGES=1 npm run test:electron` | [一键生成](images/项目-生成物品库.png)、[数据库](images/项目-物品数据库.png)、[附属平面](images/项目-物品附属平面.png) |
| 家具框选截图 | `MOBUILD_FURNITURE_IMAGES=1 npm run test:electron` | [二维框选](images/项目-框选家具.png)、[三维编组](images/项目-三维编组.png)、[台面编组](images/项目-台面编组.png) |
| 家具台面截图 | `MOBUILD_TABLE_IMAGES=1 npm run test:electron` | [布置台面](images/项目-布置台面.png)、[茶桌三维预览](images/项目-茶桌试摆.png) |
| 区域负荷截图（macOS） | `MOBUILD_LOAD_IMAGES=1 npm run test:electron` | [区块明细](images/项目-区域负荷.png)、[三维负荷](images/项目-三维负荷.png) |
| 木桥和木坡道 | `MOBUILD_STRUCTURE_IMAGES=1 npm run test:electron` | [水庭南入口](images/项目-蔷薇水庭桥坡.png)、[全景 PNG](images/项目-蔷薇水庭全景.png) |
| 单件调整、林湾岛 | `MOBUILD_CROSSING_IMAGES=1 npm run test:electron` | [调整木桥](images/项目-调整木桥.png)、[林湾岛](images/项目-林湾岛桥坡.png)、[南岸运河](images/项目-南岸运河.png) |
| 桥坡款式与导入 | `MOBUILD_STYLE_IMAGES=1 npm run test:electron` | [广场三种坡道](images/项目-广场三种坡道.png)、[广场与友邻中心](images/项目-广场与友邻中心.png)、[干沟双桥](images/项目-干沟双桥.png)、[简木板桥](images/项目-简木板桥.png)、[东河四桥](images/项目-东河四桥.png)、[俯视](images/项目-东河四桥俯视.png)、[庭院柚木桥](images/项目-庭院柚木桥.png)、[核对抬高桥面](images/项目-核对抬高桥面.png)、[坡道待核](images/项目-坡道缺测.png)、[核对布局](images/项目-核对桥坡.png)、[V2 桥位](images/项目-导入桥梁.png)、[模拟坡道](images/项目-导入坡道.png) |
| 施工规则截图（macOS） | `MOBUILD_RULE_IMAGES=1 npm run test:electron` | `docs/images/施工检查-山体地基.png`、`docs/images/施工检查-瀑布落点.png` |
| 主题、面板和帮助截图 | `MOBUILD_WORKSPACE_IMAGES=1 npm run test:electron` | [工作区](images/项目-工作区.png)、[林湾岛](images/项目-林湾岛.png)、[已放置组件](images/项目-已放置组件.png)、[画布设置](images/项目-画布设置.png)、[外观与主题](images/项目-外观与主题.png)、[浅色](images/项目-浅色工作区.png)、[紧凑列表](images/项目-紧凑列表.png)、[操作指南](images/项目-操作指南.png)、[快捷键](images/项目-快捷键.png)与[查找命令](images/项目-查找命令.png) |
| 导出组件时填写署名 | `MOBUILD_CREDIT_IMAGES=1 npm run test:electron` | [导出组件](images/项目-组件署名.png) |
| 项目工作台截图（macOS） | `MOBUILD_PROJECT_IMAGES=1 npm run test:electron` | `docs/images/项目-*.png` |
| 3D 投影对照 | `MOBUILD_PROJECTION_IMAGES=1 npm run test:electron` | 同一处林间喷泉的[正交视角](images/项目-正交视角.png)和[透视视角](images/项目-透视视角.png) |
| 圆形工具截图与施工图 | `MOBUILD_CIRCLE_IMAGES=1 npm run test:electron` | [画圆](images/项目-圆形-画圆.png)、[三维](images/项目-圆形-三维.png)、[小窗口](images/项目-圆形-小窗口.png)、[逐行](images/项目-圆形-出图.png)、[四连通](images/项目-圆形-外圈图.png)与[八连通](images/项目-圆形-八连通外圈图.png) |
| 分步建设器截图及导出样张 | `MOBUILD_BUILDER_IMAGES=1 npm run test:electron` | [林湾岛](images/项目-分步建设-林湾岛.png)、[用地参考](images/项目-分步建设-用地参考.png)、[木坡道](images/项目-分步建设-木坡道.png)、[易学](images/项目-分步建设-易学.png)、[高效](images/项目-分步建设-高效宽笔.png)、[分区](images/项目-分步建设-分区.png)、[小窗口](images/项目-分步建设-小窗口.png)与[导出 PNG](images/项目-分步建设-出图.png) |
| 实景核对截图 | `MOBUILD_COMPARE_IMAGES=1 npm run test:electron` | [模拟岛的实景与施工目标](images/项目-核对实景.png) |
| 禾夏地形导出截图 | `MOBUILD_PETITMAKER_IMAGES=1 npm run test:electron` | [林湾岛导出预览](images/项目-谷地工坊地形.png) |
| 剩余施工、实测和导入截图 | `MOBUILD_REMAINING_IMAGES=1 npm run test:electron` | [剩余施工](images/项目-剩余施工.png) · [水体生态](images/项目-水体生态.png) · [水体变化](images/项目-水体变化.png) · [导入禾夏地形](images/项目-导入谷地工坊.png) |
| 画布快捷菜单截图 | `MOBUILD_MENU_IMAGES=1 npm run test:electron` | [蔷薇水庭放置预览](images/项目-画布快捷菜单.png) |
| 新建和地形导入截图（macOS） | `MOBUILD_IMPORT_IMAGES=1 npm run test:electron` | [新建项目](images/项目-新建.png)、[导入地形](images/项目-导入地形.png)、[提取缓存](images/项目-提取缓存.png)、[内陆校准](images/项目-内陆校准.png) |
| 导入器 V3 截图（macOS） | `MOBUILD_V3_IMAGES=1 npm run test:electron` | [缓存预览](images/项目-导入器V3.png)、[花田核对](images/项目-布局核对.png)、[逐块确认](images/项目-逐块核对.png)，使用程序生成的[模拟岛屿](../tests/fixtures/garden.js) |
| 模拟住宅导入截图（macOS） | `MOBUILD_HOUSE_IMAGES=1 npm run test:electron` | [导入选项](images/项目-住宅导入.png)、[逐栋核对](images/项目-核对住宅.png) |
| 底图标记截图（macOS） | `MOBUILD_TERRAIN_IMAGES=1 npm run test:electron` | [2D 层高标记](images/项目-层高标记.png)、[3D 层高标记](images/项目-三维层高标记.png) |
| 修边截图（macOS） | `MOBUILD_TRIM_IMAGES=1 npm run test:electron` | [2D 路面](images/项目-路面修边.png)、[3D 山体](images/项目-山体修边.png) |

这些截图来自 Electron 窗口测试。可以同时设置多个截图变量。更新文档请用内置示例和模拟缓存，发布前核对截图中的项目名、路径和账号信息。

### 更新底图和示例图

变更底图样本后，先运行 `npm run images` 更新空白蓝图、格网对照图、小镇示例、V2 参考地面与层高图、层高来源图、实测对照图、东河复核图、缩略图和两份 CSV。再运行 `npm run check`，由 [terrain.test.js](../tests/terrain.test.js) 逐格核对表格、角点和环岛线。实机分区记录维护在 [terrain-field-v2.csv](../data/terrain-field-v2.csv)，无寻路面处的水格记录维护在 [terrain-water-v2.csv](../data/terrain-water-v2.csv)。生成脚本不会改动这两份记录。底图改动的对照点见[校准清单](terrain-calibration.md)。`scripts/calibration-chart.js` 中的实测断面只用于对照图。

### 离线工具包

工具包有 11 个文件，包括项目许可、离线编辑器、CLI、使用说明、3 份 Agent 示例 JSON、林湾岛项目、2 个独立示例组件和一份[暖沙主题](../examples/暖沙主题.json)。主题通过与界面相同的校验后写入 ZIP。36 张小栖地图纸内置于工作台，可在组件库逐个导出。项目及组件由生成器直接写入 ZIP 的 `示例/`，不扫描个人文件。修改源码后需要重新运行 `bundle` 才会刷新 ZIP。桌面包仅装入主进程文件、预加载脚本、构建好的 HTML、许可和精简的应用元数据。构建检查模块依赖和分发内容，拒绝夹带物品表。不要将本机生成的数据库或查询导出放入源码和分发目录。CLI 随离线工具包单独分发。

### 清理构建产物

`npm run clean` 只清理离线页、网页版、CLI、随包示例、使用说明和工具包 ZIP。它保留 `release/`、依赖和其他文件。把个人方案存在项目外，以免文件名与构建目标冲突。遇到无法识别的同名 HTML 或内容不同的站点许可时，先移出原件，再重新构建。

## macOS 启动台约束

桌面打包时把 `src/main/workbench.cjs` 及其引用的文件处理、物品库读写和地形解析模块构建为主进程使用的单文件，随主进程白名单放入临时包。游戏缓存读取只在点击「从游戏读取」后触发。[缓存格式测试](../tests/game-cache.test.js)、[文件及 ZIP 测试](../tests/cache-files.test.js)、[目录查找测试](../tests/game-desktop.test.js)和 [Electron 导入测试](../tests/terrain-electron.cjs)使用程序生成的模拟文件及临时主目录，不依赖本机游戏或个人数据。

开发和测试使用临时运行时，避免在启动台留下应用。

1. 安装依赖、日常构建和 Node 测试都不生成 MoBuild.app。macOS 运行脚本只复用校验过的 Electron ZIP，每次在系统临时目录新建隐藏目录，解压到其中的 `work.noindex/`，直接启动可执行文件。
2. 退出后，脚本尝试仅注销本次临时的 Electron.app，随后删除本次工作目录。运行中 Dock 显示图标是正常的。不要直接用 `npx electron .`，以免把运行时解压到仓库中。
3. 仅在需要时执行 `npm run package:mac`。脚本在临时目录内通过 Electron Packager 组装应用、做本机临时签名并验证，随后压为 ZIP。它不会打开、注册或安装生成的应用。该包没有 Developer ID 签名和公证，面向本机验证。
4. 不要把调试包复制到应用程序目录，也不要在桌面或项目里解压测试。进程被强杀、断电或系统索引缓存可能妨碍清理。排查时先退出开发进程，只检查当前项目和本次创建的临时目录。不要重置用户启动台或系统索引。

检查项目中有无展开的应用包，正常结果为空。

```sh
find . -name '*.app' -prune -print
```

## 验证

尚未完成的实机测试见[待验证事项](../TODO.md#跨平台与分发)。

- `npm run format` 统一 JS、CJS、CSS 和 HTML 排版。不格式化生成文件。
- [提取测试](../tests/cache-export.test.js)在临时主目录模拟游戏缓存和桌面。macOS 默认执行 PlayCover 命令。要同时验证 PowerShell，先把 `MOBUILD_TEST_PWSH` 指向已安装的 `pwsh` 或 `powershell.exe`，再运行 `npm run check`。测试用实际导入器读回 ZIP，并检查重复运行、缺少文件和混合玩家等情况。Electron 另核对两套命令的展示、复制、选中备用操作与预览保留。
- `npm run check` 执行 ESLint、构建和 Node 测试。只跑回归用 `npm test`。测试覆盖地图数据、固定边界、编辑历史、四种模式的升降、铺装、修边、占地冲突、3D 笔画、项目和组件文件、组件旋转与底稿恢复、Agent 校验和 CLI。
- [实景核对](../tests/builder-compare.test.js)和[禾夏导出](../tests/petitmaker.test.js)均随 `npm run check` 执行。运行 `npm run test:electron` 时，[建设器核对](../tests/builder-compare-electron.cjs)会先临时打开其他目标，随后[地形导出](../tests/petitmaker-electron.cjs)核实仍导出当前蓝图，并检查取消、下载、原地形开关、风险提示和窄屏。外部读取器的版本及另存结果见[兼容性验证](petitmaker.md#兼容性验证)。
- [物品库测试](../tests/item-setup.test.js)默认使用模拟数据和临时主目录，无需个人数据库。可用 `MOBUILD_TEST_ITEMS=/path/to/本地物品库.json npm run check` 复核真实备份。桌面测试默认模拟两个来源，`MOBUILD_LIVE_ITEMS=1 npm run test:electron` 会分别从桌面版和单文件 HTML 真实联网生成并检查离线重开。
- [住宅识别测试](../tests/houses.test.js)使用带有分块接缝的模拟寻路网格，覆盖四种门向、轮廓冲突、半格定位、地基筛选、图层和 Agent。桌面测试核对取消选择、部分导入、保存重开及仅地形导入。
- [V3 测量测试](../tests/survey.test.js)覆盖地形支撑点、同片区水陆、山角三态、岸角、桥位、双面轮廓、花田。[导入测试](../tests/import-v3.test.js)核对固定区、占地、层高、区域负荷、分层、差分还原、重开和两份缓存对比。[桌面核对流程](../tests/import-v3-electron.cjs)用模拟 ZIP 检查筛选、分页、取消、切换缓存和保存。个人缓存不参与自动测试。
- [区域负荷](area-load.md)的单元测试见 [loads.test.js](../tests/loads.test.js)。[桌面测试](../tests/loads-electron.cjs)核对 2D 和 3D 区号定位、明细、摆放预览、满额拦截、撤销与台面。
- [修边规则](../tests/trim.test.js)核对四角循环、河岸、图层回放、组件旋转和建设步骤。[视图测试](../tests/trim-views.test.js)检查圆弧轮廓、支撑面和崖壁接缝。[交互测试](../tests/trim-electron.cjs)在离线页打开[三态修边](../examples/三态修边.mobuild)，逐点检查 2D 和 WebGL 的颜色、拾取层高及点击结果。
- [施工检查](construction-rules.md)的回归用例位于 `tests/rules.test.js`、`tests/editor.test.js` 和 `tests/agent.test.js`。改动规则时核对已有冲突的增量修复、八层双圈地基、跨选区拆支撑、整笔撤回、两侧落水、种植和组件边缘的落点。
- [直坡测试](../tests/inclines.test.js)检查四个朝向、七个可上坡的起始层、断崖、反向、缺测与噪声。结合 [V3 导入测试](../tests/import-v3.test.js)核对双网格和 V2 CSV 的位置、待核选择、确认与对比。
- [桥坡数据](../tests/structures.test.js)检查全宽支撑、组件边界、AI 和历史记录。[校准测试](../tests/crossing-calibration.test.js)覆盖四向搭接、固定区保护、不同水位、干沟和并排桥的独立回看。[模型测试](../tests/structure-model.test.js)检查水平放置框、庭院柚木桥的踏步和半格高差、拱底、圆木和桥桩、坡面高度、台阶、广场半格搭接、四向预览轮廓和射线拾取，在三档高度比例下逐块抽查两侧与中线的木板表面，检查落点是否悬空。[桌面测试](../tests/structures-electron.cjs)按 X 425、Z 276 放置水庭，验证 3D 拾取、2D 和 3D 单件收回、桥面和水面的 PNG 像素以及撤销。在林湾岛两张蓝图切换原地形时核对连续坡道，另在「干沟双桥」和「友邻中心东河」中逐座点选。[导入交互测试](../tests/terrain-electron.cjs)检查 V2 桥位、标记转换、取消、撤销、型号选择与模拟坡道。
- [建设器测试](../tests/builder.test.js)覆盖从最终布局生成、导入平台四角、显式削平、独立组件、回放、种植位和双向落点。[施工模式测试](../tests/builder-modes.test.js)在组件的四个朝向核对三种编排的操作一致性，逐笔检查 1×1、2×2、3×3 方形笔刷的覆盖范围、空洞、起笔坐标和地基依赖，验证切换模式、改变笔宽和读取超出上限的笔宽时保留进度。[桌面测试](../tests/builder-electron.cjs)在三种模式下逐步完成导入的梯田，核对用地提示的跳过与重开、现场核对和施工按钮、分区点选、按进度续建、编号定位、坐标切换、只读文件载入、PNG 及 800 × 560 窗口。可选的截图在最后的独立页面执行，避免隐藏窗口截图影响后续交互。
- [图层测试](../tests/layers.test.js)覆盖两张林湾岛蓝图各 8 种显隐组合、回看、跨层依赖、组件覆盖和非法历史数据。[编辑器测试](../tests/editor.test.js)覆盖混合锁定笔画回滚、两种视图共用图层、复制蓝图和超过撤销上限的步骤保存。
- [图层桌面测试](../tests/layers-electron.cjs)随 `npm run test:electron` 运行。核对 F7、快捷键、长名称、拖动、多选、锁定、步骤右键菜单、2D 和 3D 悬停前后像素、预览退出、保存重开。手动检查可从「项目 → 打开林湾岛示例」开始，对照[图层](images/项目-图层.png)、[范围高亮](images/项目-图层高亮.png)和[隐藏水庭](images/项目-图层预览.png)。
- `npm run test:electron` 需要有图形会话并支持 WebGL 2。测试使用隐藏窗口和临时用户目录，以测试路径替代系统保存对话框。检查最小窗口和常用宽度下的工具栏、窄面板中的施工检查摘要和按类别定位，通过四角像素取样核对半格偏移，并验证跨视图摆放和收回、修边、共用笔宽、菜单消息、快捷键、定位、面板拖动、右键菜单、撤销、提案预览、2D 与 3D 出图、CSV 选择与拖放、导入前预览与取消、跨岛切换和重开、多项目标签、蓝图隔离、框选、跨项目复制、成组拖动、导入导出、最近打开、拖入项目和离线页重开。
- [主题测试](../tests/theme.test.js)核对导入边界、明暗和选色对比度。[命令测试](../tests/commands.test.js)检查平台组合键和检索。[工作区测试](../tests/workspace-electron.cjs)核对主题预览与取消、导入导出、重开、面板调宽、列表、帮助、2D 标尺和出图隔离。还用实际鼠标事件检查收起侧栏后的组件点选，核对工具提示与笔画、面板键盘导航、展开检查时的工具位置、窗口缩小时的比例尺和放置操作。截图在交互测试结束后用独立测试窗口生成。
- [放置测试](../tests/part-placement-electron.cjs)用林间喷泉和座椅休闲地核对 2D、正交、透视三种视图下的鼠标跟随、单击落点、重叠拦截、撤销和双指导航。
- [3D 手势测试](../tests/navigation-electron.cjs)覆盖正交和透视下的组件拖放、原址恢复、取消与撤销、指南针拖动和单击、家具放置与框选后的旋转，以及窄窗口提示。
- [画布菜单测试](../tests/canvas-menu-electron.cjs)覆盖右键单击和拖动、键盘选项、放置预览、锁定、组件拆开和底稿恢复、半格物品和跨视图操作。
- [圆形测试](../tests/circle.test.js)逐个检查直径与环宽的对称、四连通共边、八连通邻居与斜角闭合、逐层加宽和按指令复画。[编辑测试](../tests/editor.test.js)核对预览收回、切换连通方式后的图层保护、撤销重开及三种施工模式回放。[窗口测试](../tests/circle-electron.cjs)实画圆池和同心环路，核对小窗口、键盘、两类 PNG、3D 及用普通画笔复画两种外圈。
- [浏览器存储测试](../tests/browser-projects-electron.cjs)在独立 HTML 中使用真实 IndexedDB，核对首次选择、手动保存、导出菜单、同名项目、窗口间保护、强制关窗后恢复、主动放弃、移除与写入失败。手动验收时用临时浏览器配置打开 `dist/莫建.html`，关闭自动保存并按 `⌘S`，确认没有下载文件，重启后从「最近打开」核对项目。再开启自动保存，编辑并等底栏显示「草稿已保存」后退出浏览器，再次打开并核对当前蓝图。
- 上线前人工确认系统文件选择框、放弃未保存修改的提示、键盘和触控操作。重新出图需要可用的中文字体，可通过 `ISLAND_FONT` 指定字体路径。
