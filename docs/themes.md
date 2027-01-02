# 外观与主题

点右下角的调色板打开「外观与主题」。快捷键是 `Ctrl+,`，Mac 上用 `⌘,`。桌面版也可以从「视图」菜单进入。

![外观与主题对话框](images/项目-外观与主题.png)

## 调整工作台

1. 选择深色、浅色或跟随系统。面板底色可选蓝灰、石墨或暖沙。
2. 从色板选强调色，点吸管打开系统取色器，或输入六位十六进制色值。工作台会按当前明暗调整显示亮度，使文字和选中状态保持可辨。输入框和导出文件保留原始选色。
3. 选择标准或紧凑间距。所有改动都能即时预览。点「应用」保存，按 `Esc`、点关闭或「取消」返回上一次应用的外观。「恢复默认」也需要点「应用」才会保存。

拖动左右面板靠近画布的边缘调整宽度，双击恢复默认。分隔条获得焦点后可用左右方向键调节，`Home` 和 `End` 切换到最窄和最宽，回车复位。在「图层」和「已放置」之间切换可查看步骤与组件。组件库标题旁的展开按钮可暂时收起图层，列表按钮可切换缩略图和列表。

[默认深色](images/项目-工作区.png) · [浅色工作台](images/项目-浅色工作区.png) · [暖沙底色与紧凑列表](images/项目-紧凑列表.png)

## 导入与分享

- 点「导出主题」保存当前预览，文件名为 `莫建-主题.json`。导出不会应用设置。
- 点右上角「导入 → 外观主题」，选择 JSON 文件，预览后再应用。可先试用[暖沙主题](../examples/暖沙主题.json)，离线工具包中同一份文件位于 `示例/暖沙主题.json`。
- 主题、面板宽度和组件库视图分别记在本机。主题文件只携带明暗、底色、强调色和间距。换设备或在另一浏览器中使用时，导入主题即可。离线页面的存储可能受文件位置和浏览器隐私设置影响。
- 主题不会修改项目、组件、撤销记录或 AI 任务。2D 标尺和导航图选框随界面变色，岛屿、材质、层高图例和出图沿用设计本身的颜色。

## 主题文件

使用 UTF-8 JSON，上限 8 KiB（8192 字节）。下面是完整的默认设置。

```json
{
  "format": "mobuild.theme/1",
  "appearance": "dark",
  "tone": "slate",
  "accent": "#67d9bc",
  "density": "standard"
}
```

| 字段 | 可用值 | 作用 |
| --- | --- | --- |
| `format` | `mobuild.theme/1` | 标识当前主题格式 |
| `appearance` | `dark`、`light`、`system` | 明暗模式 |
| `tone` | `slate`、`graphite`、`sand` | 蓝灰、石墨、暖沙 |
| `accent` | `#RRGGBB` | 六位十六进制 RGB，字母不分大小写 |
| `density` | `standard`、`compact` | 标准或紧凑间距 |

五个字段都必须填写。导入时会拒绝其他字段、未知枚举值、非法颜色和过大的文件。读取失败时保留当前预览。文件不包含 CSS、脚本、资源地址或文件路径。

## 维护入口

| 要修改的内容 | 入口 |
| --- | --- |
| 默认主题、预设色、导入校验和颜色亮度 | [theme/model.js](../src/renderer/theme/model.js) |
| 启动时应用、预览、撤销预览、导入导出 | [theme/index.js](../src/renderer/theme/index.js) |
| 颜色、字号、圆角、间距、控件尺寸 | [theme/tokens.css](../src/renderer/theme/tokens.css) |
| 主题设置窗口 | [theme/dialog.html](../src/renderer/theme/dialog.html)、[theme/style.css](../src/renderer/theme/style.css) |
| 面板、组件库视图与本机存储 | [ui/panels.js](../src/renderer/ui/panels.js)、[ui/panel-tabs.js](../src/renderer/ui/panel-tabs.js)、[ui/preferences.js](../src/renderer/ui/preferences.js) |
| 样式入口和单文件构建 | [editor.css](../src/renderer/editor.css)、[build.js](../scripts/build.js) |

[main.js](../src/renderer/main.js) 在编辑器测量画布前安装主题。根元素的 `data-scheme`、`data-tone`、`data-density` 和 `--accent` 驱动样式。切换主题时同步一次画布界面用色，拖动和绘制时复用。桌面版和离线页共享这套入口。

新增面板时，优先选用已有的语义变量。面板和文字使用 `--panel`、`--ink`、`--dim`，选中状态使用 `--tint` 和 `--accent`，实色主按钮配 `--on-accent`。提示和错误分别使用 `--warning` 和 `--danger`。控件尺寸和面板留白使用 `--row-height`、`--section-pad`、`--section-gap`。模块样式在 `editor.css` 中本地导入，构建时打入离线页。

新增底色时，在主题模型和设置窗口增加选项，再在颜色表中补齐深浅两套值。新增可导出字段时同步更新校验、示例与测试。运行 `npm run check` 和 `npm run test:electron`，检查深浅切换、导入失败、取消预览、重开、窄窗口和 PNG。出包前再运行 `npm run bundle` 核对示例。
