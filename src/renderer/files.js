import { ItemDatabaseRequired } from '../core/items.js';
import { attachPetitMaker } from './petitmaker/index.js';
import {
  readProject,
  writeProject,
  filename,
  projectLimit,
  partLimit,
  readPart,
} from '../core/project.js';
export const exportName = (state) =>
  '莫建-' +
  filename(state.project.name) +
  '-' +
  filename(state.board.name) +
  (state.review?.layers ? '-预览' : '');

// Show the next useful action without logging the selected file or its path.
export function fileMessage(error) {
  const message = (error.message || '').replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    '',
  );
  if (/^(EACCES|EPERM|EROFS)\b/.test(message)) return '没有访问权限，请换个文件夹或检查权限。';
  if (/^ENOSPC\b/.test(message)) return '磁盘空间不足，请腾出空间后重试。';
  if (/^ENOENT\b/.test(message)) return '找不到文件或文件夹，请重新选择。';
  if (/^EBUSY\b/.test(message)) return '文件正被使用，请关闭后再试。';
  if (/^ENAMETOOLONG\b/.test(message)) return '文件名太长，请缩短后再试。';
  if (!/^E[A-Z0-9_]+\b/.test(message) && /\p{Script=Han}/u.test(message)) return message;
  return '请检查文件和所在文件夹后重试。';
}

export async function saveBlob(blob, name) {
  if (window.moDesktop) {
    try {
      return await window.moDesktop.save(name, await blob.arrayBuffer());
    } catch (error) {
      window.alert('无法保存文件。' + fileMessage(error));
      return false;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}

// Return the native write result too, so a view change never loses track of an export.
export async function saveCanvas(canvas, name, download) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw Error('无法生成 PNG，请缩小窗口后重试。');
  return download(blob, name);
}

// Keep the original text (and native handle) during setup. Only a fully validated
// file is allowed to create a tab or enter the component library.
export async function readWithItems(editor, read) {
  try {
    return read();
  } catch (error) {
    if (!(error instanceof ItemDatabaseRequired)) throw error;
    if (!(await editor.itemDatabase.ensure(error.id))) return null;
    return read();
  }
}

export function attachFiles(editor) {
  const { state, reference, map, $, download, flash, document, window, projects } = editor;
  async function readFile(file, part) {
    if (!file || projects.blocked()) return;
    const tab = state.tab;
    try {
      if (file.size > (part ? partLimit : projectLimit))
        throw Error(part ? '组件超过 4 MB' : '项目超过 32 MB');
      const text = await file.text();
      if (projects.blocked() || tab !== state.tab) throw Error('操作已中断，请重新选择文件');
      const data = await readWithItems(editor, () =>
        part ? readPart(text) : readProject(text, reference.shapes),
      );
      if (!data || projects.blocked() || tab !== state.tab) return;
      if (part) {
        const entry = projects.keepPart(data);
        editor.partUI?.imported(entry);
        flash('已导入「' + entry.name + '」到组件库');
      } else {
        const opened = projects.add(data, null, !!window.moDesktop);
        if (window.moDesktop) flash('已打开项目副本。保存时请选择新位置。');
        else {
          opened.status = '本地副本';
          // Show the project immediately, but finish the import only after
          // its local copy has committed (or reported a storage error).
          const pending = projects.browser?.remember(opened);
          projects.notify();
          await pending;
        }
      }
    } catch (err) {
      flash((part ? '无法导入组件。' : '无法打开项目。') + fileMessage(err));
    }
  }
  for (const id of ['planFile', 'partFile']) {
    $(id).onchange = () => {
      const file = $(id).files[0];
      $(id).value = '';
      return readFile(file, id === 'partFile');
    };
  }
  $('importMenu').onbeforetoggle = (event) => {
    if (event.newState === 'open' && projects.blocked()) {
      event.preventDefault();
      flash('请先结束预览或当前操作，再导入文件。');
    }
  };
  $('importPart').onclick = () => {
    if (!projects.blocked()) $('partFile').click();
  };
  const canDrop = () =>
    !projects.blocked() &&
    !document.querySelector('dialog[open]:not(#projectDialog, #welcomeDialog)');
  window.ondragover = (event) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    const accept = canDrop();
    event.dataTransfer.dropEffect = accept ? 'copy' : 'none';
    document.body.classList.toggle('dropping', accept);
  };
  window.ondragleave = (event) => {
    if (!event.relatedTarget) document.body.classList.remove('dropping');
  };
  window.ondrop = (event) => {
    event.preventDefault();
    document.body.classList.remove('dropping');
    if (!canDrop()) return;
    // DataTransfer is only readable during the drop event. Keep the selected
    // File objects while the first-run browser prompt is awaiting a choice.
    const files = Array.from(event.dataTransfer.files);
    if (!files.length) return;
    function load() {
      if (
        $('projectDialog').open ||
        files.some((f) => /\.(?:csv|zip|nav|cache|bin)$/i.test(f.name))
      )
        return editor.openTerrainFiles(files);
      if (files.length !== 1 || !/[.](mobuild|mopart)$/i.test(files[0].name))
        return flash('请拖入项目、组件、游戏缓存、ZIP 或逐格层高 CSV');
      return readFile(files[0], /[.]mopart$/i.test(files[0].name));
    }
    return $('welcomeDialog').open ? editor.leaveWelcome(load) : load();
  };
  const imageBlocked = () =>
    state.draft || state.selecting || state.drag || state.preview?.busy() || $('png').disabled;
  attachPetitMaker(editor);
  $('exportProject').hidden = !!window.moDesktop?.projects;
  $('exportMenu').onbeforetoggle = (event) => {
    $('exportPetit').disabled = event.newState === 'open' && projects.blocked();
    if (event.newState !== 'open') return;
    $('exportProject').disabled = projects.blocked();
    $('imageLabel').textContent =
      (state.in3D ? '3D 当前视角' : state.layer ? '层高图' : '地面图') + ' (PNG)';
    $('exportImage').disabled = !!imageBlocked();
    $('exportSelected').hidden = !editor.partUI.chosen();
    $('exportSelected').disabled = projects.blocked();
  };
  $('exportSelected').onclick = () => $('exportInstance').click();
  $('exportImage').onclick = exportImage;
  if (!window.moDesktop?.projects) {
    $('exportProject').onclick = async () => {
      if (projects.blocked()) return false;
      try {
        projects.capture();
        const blob = new Blob([writeProject(state.project)], { type: 'application/json' });
        const name = filename(state.project.name) + '.mobuild';
        if (!(await download(blob, name))) return false;
        flash('已开始下载 ' + name);
        return true;
      } catch (error) {
        flash('无法导出项目。' + fileMessage(error));
        return false;
      }
    };
  }
  $('png').onclick = exportImage;
  async function exportImage() {
    if (imageBlocked()) return;
    $('exportImage').disabled = $('png').disabled = true;
    try {
      if (state.in3D) return await state.preview.png();
      const c = document.createElement('canvas');
      map.printMap(c);
      const name = exportName(state) + '-' + (state.layer ? '层高' : '地面') + '.png';
      return await saveCanvas(c, name, download);
    } catch (error) {
      flash('无法导出 PNG。' + fileMessage(error));
      return false;
    } finally {
      $('exportImage').disabled = $('png').disabled = false;
    }
  }
}
