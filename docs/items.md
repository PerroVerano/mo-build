# 物品数据库

## 在本机生成

在桌面版或网页版打开「物品 → 搜索家具和建筑」，点「一键生成」。莫建从 CozyGameData 和星布谷地 BWIKI 下载资料，在本机合并并检查，完成后就能离线搜索。中途可以取消。

工作台和工具包都不附完整的物品库。没有网络时，可以先试用示意物品和[小栖地](habitats.md)内置的参考布景。

![首次打开物品库](images/项目-生成物品库.png)

| 使用环境 | 保存位置与操作 |
| --- | --- |
| 桌面版与 CLI | 共用主目录下的 `.mobuild/items-1911420-33817-v2.json`。macOS 为 `~/.mobuild/`，Windows 为 `%USERPROFILE%\.mobuild\`。同一账号下建一次即可，已打开的其他窗口可保存项目后重开。 |
| 网页版和本地 HTML | 保存在当前页面的浏览器本地存储。移动或重命名 HTML、换浏览器、使用隐私窗口、清除站点数据均可能需要重新导入或生成。禁止写入时会提示仅本次可用。 |
| 备份和换机 | 在「管理物品库」点「导出备份」。另一台设备首次使用时选「导入本地库」，选择相同版本的备份 JSON。已有库时也可在管理窗口导入。请只使用自己生成的备份。 |

- 如果旧库没有单件负荷，点「一键生成」更新。已有项目仍按原物品编号查找。
- 读取量约 17 MB，受网络压缩影响。程序只请求固定地址，不传项目、缓存、账号或本地路径。原始表在内存中解析，最终只保留规划字段。新建或更新失败时检查网络和来源提示，重试或导入备份。可继续离线使用原库、示意物和自定义占地。
- 项目和组件只记录已摆放的物品及尺寸。缺库时界面会提示生成或导入，完成后继续打开。取消不会改动当前蓝图。若本地库缺少新型号，工作台会显示缺失的编号并提示更新。更新后仍会检查编号、尺寸与放置条件。
- 两处来源均为社区资料。按非商业参考用途使用，个人物品库、查询结果和 SQLite 请留在本地。分享工作台时只使用构建产物，勿另附本地库。

## 搜索和摆放

在「物品 → 搜索家具和建筑」中查名称、系列、屋主、编号或未旋转宽深。输入 `云果 4×5` 能找到两级住房。点「开始摆放」将当前朝向带到画布。已摆放的物品可以用「从物品库替换」预览另一个型号，按 `F` 确认。导入的估算住宅保留 `house` 编号，只有手动替换后才会采用数据库里的尺寸。

![物品库和格网尺寸](images/项目-物品数据库.png)

## 收录范围

下表是 2026-12-31 实际建库结果。BWIKI 的页面修订固定，表格引用的条目仍可变化。以本机生成结果为准。

| 类别 | 配置数 | 可按矩形规划 | 仅查询 |
| --- | ---: | ---: | ---: |
| 家具，每个中文名选一个主要编号 | 978 | 738 | 240 |
| 同名家具的特殊编号 | 6 | 0 | 6 |
| 友邻住房、玩家住房、公共建筑 | 35 | 30 | 5 |
| 合计 | 1,019 | 768 | 251 |

「可规划」表示 MoBuild 可以按等高干地上的矩形预留位置。它不保证游戏已开放该物品、允许在户外摆放或允许角色通过。挂墙、悬吊、水域、地毯和室内饰面等条目可查尺寸，详情会说明限制。能辨认出类型的桥和坡道标为「木制示意」。选中后按[桥坡设施](editing.md#木桥和木坡道)检查支撑，使用通用木制外观，保留所选编号和负荷。桥的总长可按现场调整。建筑本体宽深不含门前净空、固定地块和广场。友邻中心本体的 10 × 6 格不改变现有固定用地。

| 建筑 | 编号举例 | 原始朝向宽 × 深 |
| --- | --- | --- |
| 友邻住房 | 80022 竹果丰年小屋，80045 原野落日小屋 | 4 × 5 |
| 玩家住房 | 80073 温馨小别墅 | 5 × 5 |
| 格连商店小屋 | 80039 | 7 × 7 |
| 万象馆、生态屋 | 80007、80008 | 4 × 6 |

## 来源与核对

数据来自 [CozyGameData](https://github.com/devilr33f/CozyGameData/tree/df1d6317b480dd78602cbd6dda2c53c62f93e292) 的 `live_1.0` 快照，客户端构建 6985807，数据修订 1911420，以及 [BWIKI 家具筛选第 33817 版](https://wiki.biligame.com/xbgd/家具筛选?oldid=33817)。两者均为社区资料。按[来源说明](https://github.com/devilr33f/CozyGameData/blob/df1d6317b480dd78602cbd6dda2c53c62f93e292/README.md)用于非商业参考、研究和社区工具。BWIKI 编者贡献的文本按 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans) 共享，本地工具对分类、系列和尺寸进行筛选与合并。游戏名称等素材归原权利人。MoBuild 的许可仅覆盖项目自身的内容。图形由 MoBuild 绘制，按类别示意。

- 家具按中文名称关联 `BFurnitureCfg` 和 `BEntityCfg` 中的摆放实体，排除包装实体。游彩陶瓷地板 1381 缺少家具行，按名称和实体单列为室内饰面。BWIKI 共 1,010 行，跳过 31 条未列尺寸的记录和 1 条无对应家具实体的记录。表外配置、测试物品、码头及未明确对应的建筑未纳入。
- 同名配置按类型、编号排序选择主记录。其余编号用 `variantOf` 标出。即使地面宽深相同，也独立保留放置配置和附属平面，例如得闲茶几 2286 与 152028。
- 住宅按 `BHouseBuildingCfg` 中的等级、房屋类型和建筑包名称匹配屋主。友邻中心的 80047、80059 和野咖啡小屋 80034 仅有建筑实体依据。幻雪的两条住房记录仍待核对。以上五项均只供查询。
- 取 `BEntityCfg.sizex`、`sizez` 各除以 2 得到未旋转的宽和深。978 个家具名称中有 973 个与 BWIKI 一致。69 条记录含非整数尺寸，其中 56 条可规划。5 处差异保留双值，蓝图采用实体配置。

| 名称 | 编号 | 配置宽 × 深 | BWIKI |
| --- | ---: | ---: | ---: |
| 风静听溪流水车 | 1592 | 2 × 3 | 3 × 4 |
| 牧流云霞布帷幔 | 1632 | 3 × 1 | 2 × 1 |
| 云霞帷幔 | 11106 | 3 × 1 | 2 × 1 |
| 田园木隔板 | 1767 | 1 × 0.5 | 1 × 1 |
| 洞洞木隔板 | 1768 | 1 × 0.5 | 1 × 1 |

家具尺寸差异、建筑型号和碰撞范围的实机复核进度见[物品与建筑待办](../TODO.md#物品与建筑)。

## 区域负荷

[区域负荷](area-load.md)取自 `BinOutput/Json/ArtAssetCostTiering.json`。按摆放实体的类型和编号关联 `loadValue`，同编号的包装实体不参与计算。当前快照中 924 条记录有值，覆盖全部 768 条可规划记录。仅供查询的条目可为 `null`，物品库显示「未收录」。建库时检查是否出现合并计费。更新时如原有型号的单件负荷有变，保留当前库并提示复核。

在「物品」里点选型号可以查单件负荷。区内合计会另加台面摆件，跨区物品按实际占地分摊。框选一组家具时，选中合计与各区负荷分开显示。

## 格网与碰撞

物品以 `game:<实体类型>:<实体编号>` 为键。项目记录编号、初始宽深、地板格锚点和朝向，有编组或台面摆件时还会保存 `groupId` 或 `top`。顺时针旋转 `turn` 次，每次 90°，奇数次时交换宽深。重开时核对编号、尺寸和放置资格。路面仍用整格，物品的坐标与宽深可为半格。贴边可以放置，两个矩形不能占用同一块 0.5 × 0.5 的区域。支撑范围计算见[架构说明](architecture.md#编辑视图和导出)。

附属平面独立取自 `entityplanecfg.json`。107 条实体记录引用 45 组配置，共 46 个不同平面。温馨小别墅有两块平面，可分别查看。映央小圆桌占地 1 × 1 格，附属面为 6 × 6 小格，扣除 12 格后剩 24 格。排除格使用原表的小格坐标，无须映射到地板格。

![映央小圆桌的附属平面和排除格](images/项目-物品附属平面.png)

[布置台面](editing.md#布置家具台面)和小栖地按 `fineRaw` 核对摆件的小格占地。更新时保留已有摆件尺寸和第一承载面。本版快照中，82 条家具配置带附属平面，其中 80 条可规划，另有 181 条家具配置带摆件尺寸。建筑的附属平面只供查询。未建库可用内置圆桌、茶壶及小栖地常用摆件。`collideCheck` 仅保留来源字段。当前只检查第一承载面上的一层摆件。高度、人物碰撞、穿行孔洞和游戏内额外的叠放限制仍需实测。规划器的矩形检查和下方 SQLite 的半格清单都按地面投影计算。

摆件坐标以家具未旋转时的台面左下角为原点，向右、向上各增加一小格。扣除禁放格后，还需找到能容纳整块矩形的连续空间。例如空的映央大圆桌有 88 个可用小格，4 × 4 的橘子茶壶组有 37 个可选落点。空的映央小圆桌只有 (1, 1) 一个落点。落点数表示同一件摆件可以选择的位置。

[家具编组](editing.md#框选与编组)保存在蓝图里，无须重新生成物品库。台面的编组只对这一件家具生效。复制整组时分配新的组号，保留各件的相对位置、朝向和随附摆件。

## 离线查询与导出

在项目根目录用 `npm run items:build` 生成或更新用户目录下的物品库。已在桌面版生成的可跳过。使用工具包时进入 `莫建Agent/`，运行 `node island.cjs items-build` 即可。每个显式输出文件都必须是新路径。

**区分备份与查询结果**　`items-build --out` 联网生成可导入的紧凑备份，保留 `sources`、`planes` 和 `records`，此时不会改动默认库。普通 `items --out` 输出展开的查询报告。以下示例从已安装的本地库查询。

```sh
npm run build
node dist/莫建Agent/island.cjs items "施工围栏"
node dist/莫建Agent/island.cjs items "1.5x2.5"
node dist/莫建Agent/island.cjs items --out 物品.json
npm run items:sqlite -- 物品.sqlite
```

如需另存一份可导入的库，或直接查询从浏览器导出的备份，可使用以下命令。指定 `--items-file` 也适用于 `task`、`check` 和 `apply`。

```sh
node dist/莫建Agent/island.cjs items-build --out 莫建-物品库.json
node dist/莫建Agent/island.cjs items 1516 --items-file 莫建-物品库.json
npm run items:sqlite -- 另存.sqlite 莫建-物品库.json
```

网页可直接调用 `window.MoBuild.items('game:35:80022')`，返回独立副本。未加载物品库时 `ready` 为 `false`，`items` 为空数组。查询不读写个人蓝图。名称和系列支持部分匹配，编号和宽深精确匹配。宽深分隔符可以用 `×`、`x` 或 `*`。搜索多个条件时用空格分隔。完整 JSON 的 `items` 包含单件区域负荷 `loadValue`、计算后的 `w,d`、`wikiMatch`、`restriction` 和展开的附属平面。

### SQLite

建库命令通过项目开发环境的 `node:sqlite` 生成独立文件。桌面版、离线页和已构建的 CLI 不依赖 SQLite。当前 `PRAGMA user_version = 2`。`items` 表和 `orientations` 视图都有 `load_value`，空值表示缺少计费数据。详见[表和视图定义](../scripts/items.sql)。

| 表或视图 | 说明 |
| --- | --- |
| `sources` | 来源版本、地址、单位和适用范围 |
| `items` | 用 `id` 连接蓝图。数字编号为 `entity_id`。`half_w,half_d` 单位为半格，`w,d` 单位为地板格。`can_plan=0` 时查 `restriction`。此字段仅表示能否按平地矩形规划，桥坡另走设施放置流程 |
| `orientations` | 4,076 条记录，每个实体有 0–3 四种朝向的宽深，包括仅供查询的条目 |
| `ground_cells` | 仅列可规划记录的矩形，四向共 27,936 个半格。左下角为 `(0,0)`，列向东、行向北，每步 0.5 格 |
| `planes`、`surfaces`、`excluded_cells` | 通过 `plane_id` 连接实体。平面序号 `plane_no` 从 1 开始，平面内的 `x,y` 从 0 开始 |

```sql
-- 查看云果两级住房和所有来源差异
SELECT id, name, level, w, d FROM items WHERE owner = '云果' ORDER BY level;
SELECT entity_id, name, w, d, wiki FROM items WHERE wiki_match = 0;

-- 施工围栏顺时针旋转 90 度，结果是 (0,0) 和 (0,1) 两个半格
SELECT col, row FROM ground_cells WHERE id = 'game:9:2353' AND turn = 1 ORDER BY row, col;

-- 按平面查询桌面可用小格数
SELECT s.plane_no, s.width, s.height, s.width * s.height - count(e.x) AS usable
FROM items AS i JOIN surfaces AS s USING (plane_id)
LEFT JOIN excluded_cells AS e USING (plane_id, plane_no)
WHERE i.id = 'game:9:1516'
GROUP BY s.plane_id, s.plane_no;
```

## 离线重建与更新数据源

[导入脚本](../scripts/items.js)单独运行。除常规在线生成，也可以用本地上游快照目录和 BWIKI 静态页面离线复现。所需文件为 `version.json`、`TextMap/TextMapCHS.json`、`BinOutput/Json/entityplanecfg.json`、`BinOutput/Json/ArtAssetCostTiering.json` 和 `ExcelBinOutput/` 下的 `BEntityCfg.json`、`BFurnitureCfg.json`、`BHouseBuildingCfg.json`、`BWaterAreaFurnitureCfg.json`。不需要个人游戏缓存。

```sh
node scripts/items.js /path/to/CozyGameData /path/to/家具筛选.html --check
```

`--check` 在内存中重建，与当前用户目录中的紧凑库对照，省略时写入本地库。与联网入口共用[转换器](../src/core/item-source.js)和[格式检查](../src/core/item-data.js)。切换上游提交或页面模板时，复核版本、名称映射、实体类型、特殊编号、附属平面、区域负荷、差异表与存档尺寸。更新版本和完整性检查，再执行 `npm run check`、`npm run test:electron` 和 `npm run bundle`。SQLite 为导出的独立快照，需另行生成。
