// A group belongs to the furniture itself. It has no terrain rectangle,
// floor, underlay or separate instance. A group may have gaps inside it.
export function expandGroups(items, indices) {
  const selected = new Set(indices);
  const groups = new Set();
  for (const i of selected) {
    if (!items[i]) throw Error('家具清单已变化，请重新选择');
    if (items[i].groupId) groups.add(items[i].groupId);
  }
  if (groups.size)
    items.forEach((item, i) => {
      if (groups.has(item.groupId)) selected.add(i);
    });
  return selected;
}

export const validGroupId = (id) =>
  id === undefined || (Number.isSafeInteger(id) && id > 0 && id < Number.MAX_SAFE_INTEGER);

export function toggleGroups(items, base, indices, extend) {
  const hits = expandGroups(items, indices);
  if (!extend) return hits;
  const result = new Set(base);
  for (const i of hits) {
    if (result.has(i)) result.delete(i);
    else result.add(i);
  }
  return result;
}

export function assignGroup(items, indices, groupId) {
  if (groupId && indices.size < 2) throw Error('请至少选择两件家具');
  return items.map((item, i) => {
    if (!indices.has(i)) return item;
    const next = { ...item };
    if (groupId) next.groupId = groupId;
    else delete next.groupId;
    return next;
  });
}

export function checkGroups(items, owner = () => 0, used) {
  const found = new Map();
  for (const item of items) {
    if (item.groupId === undefined) continue;
    const key = item.groupId;
    if (!validGroupId(key)) throw Error('家具组编号无效');
    if (used?.has(key)) throw Error('组件底稿与其他家具组的编号重复');
    const record = found.get(key);
    const site = owner(item);
    if (!record) found.set(key, { site, count: 1 });
    else {
      if (record.site !== site) throw Error('家具组跨越组件边界，请先取消编组');
      record.count++;
    }
  }
  for (const [key, record] of found) {
    if (record.count < 2) throw Error('家具组至少需要两件物品');
    used?.add(key);
  }
}

// Do not reuse numbers that a layer rollback or a removed component can
// bring back. Independent boards and portable parts each have their own IDs.
export function lastGroupId(plan, stack) {
  let last = 0;
  const visit = (item) => {
    if (item?.groupId) last = Math.max(last, item.groupId);
  };
  plan.items.forEach(visit);
  for (const box of plan.instances) box.under.items.forEach(visit);
  if (stack)
    for (const { delta } of stack.steps) {
      for (const [, , old] of delta.items ?? []) visit(old);
      for (const [, , old] of delta.instances ?? []) old?.under.items.forEach(visit);
    }
  return last;
}

export function nextGroupId(last) {
  if (!Number.isSafeInteger(last + 1) || last + 1 >= Number.MAX_SAFE_INTEGER)
    throw Error('无法分配家具组编号');
  return last + 1;
}

// Assign one new number per original group, leaving loose objects loose.
export function copyGroups(items, last) {
  const ids = new Map();
  return items.map((item) => {
    if (!item.groupId) return item;
    if (!ids.has(item.groupId)) ids.set(item.groupId, (last = nextGroupId(last)));
    return { ...item, groupId: ids.get(item.groupId) };
  });
}
