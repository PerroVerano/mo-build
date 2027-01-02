import { heightAt, occupiedCells } from '../../core/construction.js';
import { habitats } from '../../core/habitats/catalog.js';
import { idx } from '../../core/island.js';
import { overlaps } from '../../core/components.js';

// Probe cheap site properties before asking placePart to clone and check a
// complete plan. Prefer a nearby empty site. A matching bank can be reused.
export function habitatSites(island, plan, part, center, allowed, ref) {
  const beach = habitats.get(part.habitat).site === '沙滩';
  const [left, right, bottom, top] = island.bounds[beach ? 0 : 1];
  const { w, d } = part;
  const occupied = occupiedCells([...plan.items, ...plan.structures]);
  for (const label of plan.labels) occupied.add(idx(label.x, label.z));
  const choices = [];
  for (let z = top; z >= bottom + d - 1; z--) {
    next: for (let x = left; x <= right - w + 1; x++) {
      const level = heightAt(plan, island.shapes, ref, idx(x, z));
      if (beach && level) continue;
      let wet = 0;
      for (let v = 0; v < d; v++)
        for (let u = 0; u < w; u++) {
          const i = idx(x + u, z - v);
          if (
            island.shapes[i * 3] !== (beach ? 2 : 3) ||
            !allowed(x + u, z - v) ||
            occupied.has(i) ||
            plan.ridge[i] ||
            plan.notch[i] ||
            level !== heightAt(plan, island.shapes, ref, i)
          )
            continue next;
          if (plan.ground[i] === 3) {
            if (!part.terrain[3 * (u + w * v) + 2] || plan.cut[i]) continue next;
            wet++;
          }
        }
      const distance = Math.hypot(x + (w - 1) / 2 - center.x, z - (d - 1) / 2 - center.z);
      choices.push({ x, z, score: distance - wet * 3 });
    }
  }
  const result = [];
  for (const { x, z } of choices.sort((a, b) => a.score - b.score)) {
    const box = { x, z, w, d };
    if (plan.instances.some((b) => overlaps(b, box)) || result.some((b) => overlaps(b, box)))
      continue;
    let fixed = false;
    for (let v = 0; v < d; v++)
      for (let u = 0; u < w; u++) if (island.fixedAt(x + u, z - v)) fixed = true;
    if (!fixed) result.push(box);
    if (result.length === 5) break;
  }
  return result;
}
