// The HTML build and Electron's external-link allowlist use the same exact URLs.
const version = require('../../package.json').version.replace(/\.0(?=-)/, '');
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

const links = {
  repository,
  license: repository + '/blob/main/LICENSE',
  feedback: repository + '/issues/new?body=' + encodeURIComponent(feedback),
};

module.exports = { version, links };
