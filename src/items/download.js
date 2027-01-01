import { commit, wikiRevision } from '../core/item-data.js';
import { buildItemData, checkVersion, itemTables } from '../core/item-source.js';

const github = 'https://raw.githubusercontent.com/devilr33f/CozyGameData/' + commit + '/';
const wiki = 'https://wiki.biligame.com/xbgd/api.php';
export const itemEndpoints = [...itemTables.map((path) => github + path + '.json'), wiki];
const api =
  wiki + '?action=parse&oldid=' + wikiRevision + '&prop=text&format=json&formatversion=2&origin=*';

// Limit the decoded response too. Content-Length may be absent or reflect compressed bytes.
async function json(url, limit, signal) {
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw Error('HTTP ' + response.status);
  if (!response.body || Number(response.headers.get('Content-Length')) > limit)
    throw Error('响应为空或超过大小限制');
  const reader = response.body.getReader(),
    decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0,
    text = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) throw Error('响应超过大小限制');
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

// One queue per source. Stop the other queue on error and never persist the raw inputs.
export async function generateItems({ signal, progress = () => {} } = {}) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', stop, { once: true });
  async function load(label, url, mib) {
    const timer = setTimeout(stop, 90000);
    try {
      return await json(url, mib * 1024 * 1024, controller.signal);
    } catch (e) {
      signal?.throwIfAborted();
      const reason = controller.signal.aborted
        ? '请求超时'
        : e instanceof SyntaxError
          ? '未返回有效 JSON'
          : e instanceof TypeError
            ? '无法连接，请检查网络'
            : e.message;
      throw Error(label + ' 读取失败，' + reason, { cause: e });
    } finally {
      clearTimeout(timer);
    }
  }
  async function tables() {
    const inputs = {};
    for (const [i, path] of itemTables.entries()) {
      progress('cozy', i, itemTables.length);
      inputs[path] = await load(
        'CozyGameData · ' + path.split('/').at(-1),
        itemEndpoints[i],
        path.startsWith('TextMap/') ? 16 : path.endsWith('BEntityCfg') ? 4 : 1,
      );
      if (i === 0) checkVersion(inputs.version);
    }
    progress('cozy', itemTables.length, itemTables.length);
    return inputs;
  }
  async function furniture() {
    progress('wiki', 0, 1);
    const { parse } = await load('BWIKI', api, 5);
    if (
      parse?.title !== '家具筛选' ||
      parse.revid !== wikiRevision ||
      typeof parse.text !== 'string'
    )
      throw Error('BWIKI 未返回指定版本的家具筛选页，请稍后重试');
    progress('wiki', 1, 1);
    return parse;
  }
  try {
    const [inputs, { text, revid }] = await Promise.all([tables(), furniture()]);
    signal?.throwIfAborted();
    try {
      return buildItemData(inputs, text, revid);
    } catch (error) {
      if (error instanceof TypeError)
        throw Error('数据源的表格结构已变化，无法生成物品库', { cause: error });
      throw error;
    }
  } finally {
    signal?.removeEventListener('abort', stop);
    stop();
  }
}
