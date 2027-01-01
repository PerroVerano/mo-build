import { mountTools } from './ui/tools.js';
import { installTheme } from './theme/index.js';
import { createEditor } from './editor.js';
import { attachWorkspace } from './workspace.js';

const attachTheme = installTheme(window);
mountTools(document);
const editor = createEditor(document, window);
attachTheme(editor);
attachWorkspace(editor);
