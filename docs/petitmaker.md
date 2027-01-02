# 把禾夏地形导出到谷地工坊

想把莫建里设计的山水带到谷地工坊，可以导出当前蓝图的 **PetitMaker v3 地图 JSON**。文件包含陆地高度、水域位置和水面高度。请另存一份 `.mobuild` 项目，保留铺装、物品、组件、署名和施工步骤。

## 操作

1. 切到想带走的蓝图。要保留没画过的山水，打开「使用原地形」。关闭时，未画区域从平地开始。手绘高度和明确削平的格子始终优先。
2. 在右上角点「导出 → 谷地工坊地形 (.json)」。桌面版也能从「文件」打开。确认窗口顶部的项目、蓝图和底图开关。
3. 先看「需近似」，再看「将跳过」。用下拉框筛选原因，点坐标放大对应位置，点「全岛」返回。取消勾选地图下的彩色标记，可以看清实际写入的山水。
4. 确认后点「导出 JSON」。出现红色风险提示时，建议先回编辑器检查地基、河岸和瀑布落点。要保留设计高度继续导出，点「按原高度导出」。
5. 桌面版请选择新文件名。浏览器通过下载保存。把这个 JSON 作为地图文件交给谷地工坊，在另存前复核红色区域。

![林湾岛的西岸水庭，紫色标明未写入的铺装、分区等内容](images/项目-谷地工坊地形.png)

## 读懂预览

| 分类 | 统计方式 | 在文件里的结果 |
| --- | --- | --- |
| 可还原 | 每个可改造地形格只计一次，包含平地 | 按当前蓝图写入高度和水陆 |
| 需近似 | 按格去重，同一格可有多个原因 | 山角和岸角按直角写入。瀑布保留高低水面，由接收方按邻格还原。底图推算值、待核高度及疑似水面按当前值写入 |
| 将跳过 | 按内容计数，同一位置可有多项 | 省略路面、印花、用地提示、物品、台面摆件、桥梁、坡道和标注。保留下方可导出的地形。海岸保护范围和固定用地遵循禾夏模板 |

红色表示**载入时可能变化**。例如一座孤立的第 8 层山峰缺少地基，文件仍写第 8 层，谷地工坊载入时可能把它降到第 4 层。修复外圈也可能波及内层。预览会连同依赖这块地基的高台、相连的高地水及邻接河岸一起提示。风险数是保守估计。

在 BetterPP 里核对时留意两处差别。

- **层号**　[BetterPP v0.8.0 的格子短标签](https://github.com/Sonder9999/better-petit-planet/blob/v0.8.0/BetterPetitPlanet/GameTask/BlueprintGuide/BlueprintModels.cs#L59-L79)直接用高度数字。比如它的平地 0 层、山体 1 层对应莫建第 1、2 层。无需手动调高蓝图。
- **进度**　纯地图里，没画过的平地和明确削平都写成 `_`。[BetterPP 的完成率](https://github.com/Sonder9999/better-petit-planet/blob/v0.8.0/BetterPetitPlanet/GameTask/BlueprintGuide/BlueprintDiffEngine.cs#L43-L105)只统计山水目标。莫建的[核对实景](builder.md#核对实景)还会检查明确指定的平地。例如 5 格山水吻合，另有 1 格要求留平却多了一格水，两边都会指出多水，BetterPP 仍显示山水完成 5/5，莫建显示 5 格吻合、1 格有差异。

导出取当前蓝图的最终布局，包括已放置组件的山水。建设器临时打开的文件、最新核对的实景、施工进度和图层回看都不会写入。只想带走施工中的某一版，可以先在莫建里复制蓝图、调整到所需状态再导出。

## 格式和坐标

- 仅支持[禾夏模板](https://github.com/Stry233/PetitMaker/blob/17e7b2399796494978a9c931af9e0a5f897afc1e/src/config/maps/hexia.json)。地板和地形相差半格，采用地板西北支撑点的地址。按行从左到右、从北到南读取 169 × 140 格，列和行从 0 起算，`X = 335 + 列`，`Z = 296 − 行`。16,340 个草地格展开四角后对应 16,625 个内陆支撑点。内陆轮廓或固定用地外框对不上时停止导出并提示坐标。
- 广场和友邻中心占 20 × 27 块地板，覆盖 21 × 28 个支撑点。按[地标基底](https://github.com/Stry233/PetitMaker/blob/17e7b2399796494978a9c931af9e0a5f897afc1e/src/core/model/planet/template.ts#L35-L53)把这 588 格单独写成第 2 层，空白岛也一样。扣除固定区和沿海保护格，剩余 15,469 个地形格归入「可还原」或「需近似」。
- [文件格式](https://github.com/Stry233/PetitMaker/blob/17e7b2399796494978a9c931af9e0a5f897afc1e/src/io/save/format/types.ts)采用 `format: "petitmaker.map"`、`version: 3`、`templateId: "hexia"`。内建模板决定尺寸。另写入 `cells`、空的 `objects` 和 `metadata.savedAt`。不附项目文件、地形缓存、原始路径或个人资料。
- [地形编码](https://github.com/Stry233/PetitMaker/blob/17e7b2399796494978a9c931af9e0a5f897afc1e/src/core/model/terrain-text.ts)中，莫建第 1–8 层对应高度 0–7。平地写 `_`，第 2 层山体写 `t1:1`，第 1 层水域写 `t2:0`，第 8 层水域写 `t2:7`。连续相同的值合成一段，如 `12*_` 表示 12 个平地格。莫建项目中表示显式削平的字节 8 只在读取布局时使用。

## 兼容性验证

使用内置 V2、林湾岛和人工构造的地形测试。按谷地工坊 2.6.1657 的[载入及自动修复](https://github.com/Stry233/PetitMaker/blob/17e7b2399796494978a9c931af9e0a5f897afc1e/src/io/save/open-save.ts)和[另存逻辑](https://github.com/Stry233/PetitMaker/blob/17e7b2399796494978a9c931af9e0a5f897afc1e/src/io/save/json-codec.ts)重新打开地图，再用 BetterPP v0.8.0 的[文件校验](https://github.com/Sonder9999/better-petit-planet/blob/v0.8.0/BetterPetitPlanet/GameTask/MapScanner/PetitMakerExporter.cs)与[蓝图读取器](https://github.com/Sonder9999/better-petit-planet/blob/v0.8.0/BetterPetitPlanet/GameTask/BlueprintGuide/PetitMakerBlueprintParser.cs#L31-L144)分别读取原导出与另存文件。

- 平地、孤峰、高地水、双向瀑布、广场边缘、斜岸、逐层样例、V2 原地形和林湾岛共 9 组。往返后逐格比较水陆和高度，结果一致。斜岸比较的是按直角写出的地形。
- 另用 11 组异常高差、缺岸、落点不平和相连地形测试自动修复。载入后发生变化的格子均在预览的红色风险范围内。
- 合计 40 份 JSON，两个读取器对每份文件的 23,660 个位置读数一致。验证使用 macOS 上的原版 TypeScript 和 C# 读写代码。C# 测试隔离了未调用的实时扫描和图像依赖。尚未在谷地工坊线上界面和 Windows 版 BetterPP 客户端复测。
- 另将同一组目标与模拟实景交给莫建和 BetterPP 的比对代码，过低、过高、缺水、水面层高不符、多水的坐标一致。林湾岛西岸水庭原文件与另存文件的 3,055 个山水目标全部吻合。

仓库内的[格式与几何测试](../tests/petitmaker.test.js)、[桌面和离线页测试](../tests/petitmaker-electron.cjs)及[另存测试](../tests/desktop.test.js)均可离线运行。第三方代码和游戏文件不参与莫建构建。
