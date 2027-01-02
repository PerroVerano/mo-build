// The HTML build and Electron's external-link allowlist use the same exact URLs.
const version = require('../../package.json').version.replace(/\.0(?=-)/, '');
const importVersion = 'V3';
const repository = 'https://github.com/PerroVerano/mo-build';
const feedback = `<!-- 反馈会公开显示。请勿上传游戏缓存、地形导入包或含个人信息的截图。 -->

### 遇到了什么问题，或想改进什么？


### 希望看到什么结果？


### 如何复现（提建议可删掉这段）
1.
2.

### 使用环境
- 莫建 ${version}
- <!-- 填写系统和浏览器，例如 Windows 11 / Edge，或 macOS / 桌面版 -->`;

const importFeedback = `<!-- 反馈公开，请勿附 UID、游戏缓存、导入包或项目文件。 -->

### 导入信息
- 莫建 ${version} · 地形导入器 ${importVersion}
- 初始星系（可填「未知」）：
- 游戏版本（选填）：
- 系统及浏览器 / 桌面版：
- 导入方式（从游戏读取 / 缓存文件 / ZIP / CSV）：

### 位置与差异
<!-- 导入失败可跳过坐标。 -->
- 问题区域坐标（底栏，如地形格 X 452–455，Z 225–228）：
- 游戏中的实际情况：
- 导入结果或报错：
- 复现步骤：

### 同一位置的局部截图（选填）
<!-- 隐去 UID、昵称、聊天和路径。 -->
- 莫建 2D：
- 莫建 3D：
- 游戏实景：`;

const links = {
  repository,
  license: repository + '/blob/main/LICENSE',
  feedback: repository + '/issues/new?body=' + encodeURIComponent(feedback),
  importFeedback:
    repository +
    '/issues/new?' +
    new URLSearchParams({ title: '[地形导入] ', body: importFeedback }),
};

module.exports = { version, importVersion, links };
