// Credits are optional, single-line text. Reading a file never opens its source.
const controls = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u;

function sourceAddress(value) {
  if (!/^https?:\/\/[^/\\?#\s][^\\\s]*$/i.test(value)) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export function creditsOf({ author, sourceUrl }) {
  const result = {};
  if (author !== undefined) {
    if (typeof author !== 'string' || controls.test(author) || author.trim().length > 64)
      throw Error('作者名请用单行文字，最多 64 个字符');
    if (author.trim()) result.author = author.trim();
  }
  if (sourceUrl !== undefined) {
    const value = typeof sourceUrl === 'string' ? sourceUrl.trim() : null;
    if (value === null || controls.test(sourceUrl) || value.length > 2048)
      throw Error('来源地址请用单行网址，最多 2048 个字符');
    if (value) {
      const url = sourceAddress(value);
      if (!url) throw Error('请填写以 https:// 或 http:// 开头的完整来源地址');
      if (url.username || url.password) throw Error('来源地址不能包含账号或密码');
      result.sourceUrl = value;
    }
  }
  return result;
}

// Source titles belong to the imported map. A board or layer title is
// editable independently, so neither can serve as the attribution record.
export function mapCredit(raw) {
  const name = raw?.name;
  if (typeof name !== 'string' || !name.trim() || name.length > 64 || controls.test(name))
    throw Error('导入地图的原名无效');
  const value = { name: name.trim(), ...creditsOf(raw) };
  if (raw.description !== undefined) {
    const text = raw.description;
    if (typeof text !== 'string' || text.length > 400 || controls.test(text))
      throw Error('导入地图的说明无效');
    if (text.trim()) value.description = text.trim();
  }
  return value;
}

// A project can refer to a local creation record. The ID alone does not
// establish authorship, and a shareable component never carries this field.
export function partIdentity(part) {
  const details = creditsOf(part);
  if (part.creationId !== undefined) {
    if (
      typeof part.creationId !== 'string' ||
      !/^(?:[0-9]{1,10}-){3}[0-9]{1,10}$/.test(part.creationId)
    )
      throw Error('组件创建编号无效');
    if (!details.author && !details.sourceUrl && !part.habitat)
      details.creationId = part.creationId;
  }
  return details;
}
