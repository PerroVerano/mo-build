import {
  itemCacheName,
  itemLimit,
  itemSources,
  parseItemData,
  wikiRevision,
} from '../../core/item-data.js';
import { definitions } from '../../core/construction.js';
import { gameItems, prepareItems } from '../../core/items.js';
import { generateItems } from '../../items/download.js';
import { fileMessage } from '../files.js';

const key = 'mobuild.' + itemCacheName;

export function attachItemSetup(editor, sync) {
  const { $, window, download, flash } = editor;
  const native = window.moDesktop?.items;
  const dialog = $('dbSetup'),
    file = $('dbFile'),
    status = $('dbSetupStatus');
  const generate = $('dbGenerate'),
    cancel = $('dbCancel'),
    progress = $('dbProgress');
  let current,
    job,
    pending,
    saving = false,
    temporary = false,
    warning = '';

  // Startup only consults the local cache. A corrupt cache cannot block the workspace.
  async function restore() {
    try {
      const cached = native ? await native.read() : window.localStorage?.getItem(key);
      if (!cached) return;
      const data = native ? cached : parseItemData(cached);
      prepareItems(data)();
      current = data;
    } catch {
      warning = '未能读取已保存的物品库，请重新生成或导入备份。';
    }
  }
  const ready = restore().then(() => sync(false));

  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle('danger', error);
  }
  function resetSources() {
    $('dbCozy').textContent = '版本 ' + itemSources.revision;
    $('dbWiki').textContent = '修订 ' + wikiRevision;
  }
  async function manage(missingId, backup) {
    await ready;
    if (pending) return pending;
    if (backup && (editor.projects.blocked() || editor.document.querySelector('dialog[open]')))
      return;
    resetSources();
    $('dbSetupTitle').textContent = current ? '管理本地物品库' : '在本机生成物品库';
    const previous = current;
    $('dbSetupInfo').textContent = missingId
      ? current
        ? '本地库缺少型号 ' + missingId + '。重新生成或导入更新的备份后会继续打开文件。'
        : '此文件使用了物品库中的型号。生成或导入后会继续打开文件。'
      : current
        ? '当前有 ' + current.records.length + ' 条记录。重新生成时会核对原有型号、占地和负荷。'
        : '生成后可离线查询家具和建筑的占地、负荷，在蓝图中预览摆放。';
    generate.textContent = current ? '重新生成' : '一键生成';
    $('dbExport').hidden = !current;
    // A file waiting for a missing model cannot reach the toolbar behind this dialog.
    $('dbChooseBackup').hidden = !!current && !missingId && !backup;
    message(
      warning ||
        '仅生成时联网，读取约 17 MB。' +
          (native ? '与本机命令行工具共用。' : '保存在当前浏览器中。'),
      !!warning,
    );
    dialog.showModal();
    pending = new Promise((resolve) => {
      dialog.onclose = () => {
        job?.abort();
        pending = null;
        resolve(current !== previous);
      };
    });
    if (backup) return install(backup);
    return pending;
  }
  function busy(value) {
    generate.hidden = value;
    cancel.hidden = !value;
    $('dbChooseBackup').disabled = $('dbExport').disabled = value;
    dialog.setAttribute('aria-busy', String(value));
    if (!value) progress.hidden = true;
  }
  async function install(source) {
    if (job || !dialog.open) return;
    const controller = new AbortController();
    job = controller;
    busy(true);
    resetSources();
    try {
      let data;
      if (source) {
        message('正在检查备份文件…');
        if (source.size > itemLimit) throw Error('请选择 1 MiB 以内的物品库 JSON');
        data = parseItemData(await source.text());
      } else {
        message('正在读取公开资料，可随时取消。');
        progress.hidden = false;
        const counts = { cozy: 0, wiki: 0 };
        data = await generateItems({
          signal: controller.signal,
          progress: (name, n, total) => {
            if (controller.signal.aborted) return;
            counts[name] = n;
            $(name === 'cozy' ? 'dbCozy' : 'dbWiki').textContent =
              n === total ? '已读取' : name === 'cozy' ? n + ' / ' + total + ' 份' : '读取中…';
            if (name === 'cozy') progress.max = total + 1;
            progress.value = counts.cozy + counts.wiki;
          },
        });
      }
      controller.signal.throwIfAborted();
      if (!dialog.open) return;
      const activate = prepareItems(data);
      const text = JSON.stringify(data);
      saving = true;
      cancel.disabled = $('dbSetupClose').disabled = true;
      message('正在保存物品库…');
      if (native) await native.write(text);
      else {
        try {
          window.localStorage.setItem(key, text);
          temporary = false;
        } catch {
          if (current && !temporary) throw Error('浏览器无法保存新物品库，请检查可用空间。');
          temporary = true;
        }
      }
      activate();
      current = data;
      warning = temporary ? '浏览器未能保存。本次可用，请导出备份以便下次导入。' : '';
      sync(temporary);
      dialog.close();
      flash(warning || '物品库已就绪，共 ' + gameItems.length + ' 条记录');
    } catch (err) {
      const aborted = controller.signal.aborted;
      message(
        (aborted ? '已取消。' : fileMessage(err)) + (current ? ' 已保留当前物品库。' : ''),
        !aborted,
      );
      if (!aborted && !source) generate.textContent = '重试生成';
      resetSources();
    } finally {
      job = null;
      saving = false;
      cancel.disabled = $('dbSetupClose').disabled = false;
      busy(false);
    }
  }
  dialog.oncancel = (e) => {
    if (saving) e.preventDefault();
    else job?.abort();
  };
  $('dbSetupClose').onclick = () => {
    if (saving) return;
    job?.abort();
    dialog.close();
  };
  cancel.onclick = () => job?.abort();
  generate.onclick = () => install();
  $('dbImport').onclick = $('dbChooseBackup').onclick = () => file.click();
  file.onchange = () => {
    const chosen = file.files[0];
    file.value = '';
    if (chosen) return dialog.open ? install(chosen) : manage(null, chosen);
  };
  $('dbExport').onclick = async () => {
    if (!current || job) return;
    const blob = new Blob([JSON.stringify(current)], { type: 'application/json' });
    if (await download(blob, '莫建-物品库-' + itemSources.revision + '-v2.json'))
      message('已导出物品库备份，仅供个人使用。');
  };
  async function ensure(missingId) {
    await ready;
    if (missingId ? definitions.has(missingId) : gameItems.length) return true;
    return manage(missingId);
  }
  return { manage, ensure };
}
