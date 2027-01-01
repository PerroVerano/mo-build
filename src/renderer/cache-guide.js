import windows from './cache-commands/windows.ps1';
import playcover from './cache-commands/playcover.zsh';

export function attachCacheGuide({ $, window }) {
  const dialog = $('cacheGuideDialog'),
    command = $('cacheCommand'),
    status = $('cacheCopyStatus');
  const onMac = window.navigator.platform.includes('Mac');
  let mac = onMac,
    revision = 0;

  function show(isMac) {
    revision++;
    mac = isMac;
    $('cacheMac').setAttribute('aria-pressed', String(mac));
    $('cacheWindows').setAttribute('aria-pressed', String(!mac));
    $('cacheHow').textContent = mac
      ? '按 ⌘ 空格搜索并打开「终端」。点「复制命令」，用 ⌘V 粘贴后按回车。'
      : '从开始菜单打开 Windows PowerShell。点「复制命令」，粘贴后按回车。';
    command.value = (mac ? playcover : windows).trim();
    command.setSelectionRange(0, 0);
    command.scrollTop = 0;
    status.textContent = '';
  }

  $('cacheGuide').onclick = () => {
    show(mac);
    dialog.showModal();
  };
  $('cacheMac').onclick = () => show(true);
  $('cacheWindows').onclick = () => show(false);
  $('copyCacheCommand').onclick = async () => {
    const ticket = ++revision;
    try {
      await window.navigator.clipboard.writeText(command.value);
      if (dialog.open && ticket === revision)
        status.textContent = mac ? '已复制，请粘贴到终端。' : '已复制，请粘贴到 PowerShell。';
    } catch {
      if (!dialog.open || ticket !== revision) return;
      command.focus();
      command.select();
      status.textContent = '已选中命令，请按 ' + (onMac ? '⌘C' : 'Ctrl+C') + ' 复制。';
    }
  };
}
