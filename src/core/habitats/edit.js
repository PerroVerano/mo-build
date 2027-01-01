import { definitions } from '../construction.js';
import { matches, habitats } from './catalog.js';
import { entries, fitsSize } from './check.js';
import { fitTop } from './surface.js';

// Identify a slot from its actual contents so the same logic works after
// rotation, export, history replay or a change in the ordering of objects.
export function roleFor(part, index, slot) {
  const current = definitions.get(
    (slot === undefined ? part.items[index] : part.items[index].top[slot]).id,
  );
  const { requirements } = habitats.get(part.habitat);
  const fixed = requirements.find((r) => typeof r.match === 'number' && matches(current, r.match));
  if (fixed) {
    const copies = entries(part).filter((e) => matches(e.spec, fixed.match));
    if (copies.slice(0, fixed.quantity).some((e) => e.index === index && e.slot === slot))
      return fixed;
  }
  // White, purple and red are checked across the whole planting. A spare
  // flower can still be changed to any colour, including a fourth one.
  if (part.habitat === 2005) return { label: '花株', match: '花株' };
  return (
    requirements.find((r) => typeof r.match === 'string' && matches(current, r.match)) ?? fixed
  );
}

export function alternatives(part, index, slot) {
  const rule = roleFor(part, index, slot);
  if (!rule || typeof rule.match === 'number') return [];
  const seen = new Set(),
    result = [];
  for (const spec of definitions.values()) {
    if (!matches(spec, rule.match)) continue;
    if (slot === undefined ? spec.topOnly : !spec.fineRaw) continue;
    const number = spec.number ?? spec.entityId;
    if (seen.has(number)) continue;
    seen.add(number);
    result.push(spec);
  }
  return result.sort((a, b) => Number(fitsSize(b, rule.size)) - Number(fitsSize(a, rule.size)));
}

// Edits may temporarily fail geometry checks. Never discard the original
// surface contents: the user can choose another carrier or change the layout.
export function replaceInHabitat(part, index, slot, id) {
  const role = roleFor(part, index, slot);
  const spec = definitions.get(id);
  if (!role || typeof role.match === 'number') throw Error('清单指定了这件物品');
  if (!matches(spec, role.match) || (slot === undefined ? spec.topOnly : !spec.fineRaw))
    throw Error('请从同类物品中选择');
  const copy = structuredClone(part);
  const host = copy.items[index];
  if (slot === undefined) Object.assign(host, { id, w: spec.w, d: spec.d });
  else host.top[slot].id = id;
  if (host.top) fitTop(host, definitions);
  return copy;
}
