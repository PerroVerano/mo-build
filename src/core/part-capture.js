import { overlaps, contains } from './components.js';
import { itemPosition } from './construction.js';
import { creditsOf } from './credits.js';
import { fresh } from './island.js';
import { changes, eachChange, eachClaim } from './steps.js';

// A larger or partial selection must not turn a placed design into a new
// original. An exact selection uses partOf instead and keeps its identity.
export function checkNewPart({ plan, stack }, area, owns) {
  const shared = (box) => box && overlaps(box, area) && !owns(box);
  if (plan.instances.some(shared))
    throw Error('选区包含导入或内置组件。要保留原名和署名，请选中该组件，点「存入组件库」。');

  // Detaching still permits ordinary editing. Follow remaining content back
  // through the steps, so removing it and building here again is allowed.
  const { steps } = stack;
  const detached = (step) =>
    step.kind === 'detach' && step.delta.instances?.some(([, , box]) => shared(box));
  if (!steps.some((s) => detached(s) || s.kind === 'terrainImport')) return;
  let source;
  const remaining = new Set();
  eachChange(changes(fresh(), plan)?.delta ?? {}, (key, i) => remaining.add(key + '/' + i));
  for (let n = steps.length - 1; n >= 0 && remaining.size; n--) {
    const step = steps[n];
    if (detached(step)) {
      for (const [, , box] of step.delta.instances) {
        if (!shared(box)) continue;
        const x = Math.max(area.x, box.x),
          z = Math.min(area.z, box.z);
        const w = Math.min(area.x + area.w, box.x + box.w) - x;
        const d = z - Math.max(area.z - area.d, box.z - box.d);
        eachClaim({}, [{ x, z, w, d }], (key, i) => {
          if (remaining.has(key + '/' + i))
            throw Error('选区里还有从「' + box.name + '」拆出的内容，请避开这些位置。');
        });
      }
    }
    eachChange(step.delta, (key, i) => {
      if (!remaining.delete(key + '/' + i) || step.kind !== 'terrainImport') return;
      const { x, z } = itemPosition(i);
      if (!contains(area, x, z)) return;
      const credit = { name: step.origin.name, ...creditsOf(step.origin) };
      if (source && JSON.stringify(source) !== JSON.stringify(credit))
        throw Error('选区来自多份导入地图。请分开框选，保留各自的原名和署名。');
      source = credit;
    });
  }
  return source;
}
