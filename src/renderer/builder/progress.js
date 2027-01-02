import { cellFields } from '../../core/construction.js';
import { remaining, strategies } from '../../core/builder/sequence.js';
import { maxBrush, validBrush } from '../../core/builder/sweeps.js';

// Keep one bit per operation. A second lift of the same cell has its own
// bit. A waterfall check counts once even if it has two landing strips.
export async function progressFor(window, identity, guide) {
  const { ref, baseline, island, box, initial, plan, totalUnits } = guide;
  const bits = new Uint8Array(Math.ceil(totalUnits / 8));
  const done = new Set(),
    partial = new Map();
  let storage, key, steps;
  const checked = (id) => !!(bits[id >> 3] & (1 << (id & 7)));
  function refresh(i) {
    const step = steps[i];
    done.delete(i);
    partial.delete(i);
    if (step.units.every(checked)) done.add(i);
    else if (step.units.some(checked)) partial.set(i, remaining(step, status, checked));
  }
  const status = {
    done,
    partial,
    covered: (units) => units.every(checked),
    mode: guide.mode,
    brush: guide.brush,
    persistent: false,
    revision: 0,
    bind(current) {
      steps = current.steps;
      status.mode = current.mode;
      status.brush = current.brush;
      done.clear();
      partial.clear();
      for (let i = 0; i < steps.length; i++) refresh(i);
    },
    toggle(i, units = steps[i].units) {
      status.revision++;
      const remove = status.covered(units);
      for (const id of units) {
        if (remove) bits[id >> 3] &= ~(1 << (id & 7));
        else bits[id >> 3] |= 1 << (id & 7);
      }
      refresh(i);
      status.save();
    },
    reset() {
      status.revision++;
      bits.fill(0);
      done.clear();
      partial.clear();
      status.save();
    },
    save() {
      if (!status.persistent) return;
      try {
        const data = window.btoa(String.fromCharCode(...bits));
        storage.setItem(key, JSON.stringify({ mode: status.mode, brush: status.brush, data }));
      } catch {
        status.persistent = false;
      }
    },
  };
  // A field survey is private to this builder session. Its checklist has
  // no storage key and cannot overwrite the design's manual progress.
  if (guide.review) return status;
  try {
    // Hash the input and ordinal schema, never a mode's presentation or
    // order. Do not write coordinates or project data to the storage key.
    const data = JSON.stringify([
      'operations-1',
      identity,
      baseline,
      totalUnits,
      box && [box.x, box.z, box.w, box.d],
      island.lots,
      plan.items,
      ...(plan.structures.length ? [plan.structures] : []),
    ]);
    const payload = new Blob([
      data,
      ...cellFields.map((k) => plan[k]),
      initial.h,
      initial.ground,
      initial.paving,
      ...(ref ? [island.shapes, island.sources] : []),
    ]);
    const bytes = await window.crypto.subtle.digest('SHA-256', await payload.arrayBuffer());
    key = 'mobuild.builder.' + window.btoa(String.fromCharCode(...new Uint8Array(bytes)));
    storage = window.localStorage;
    const saved = JSON.parse(storage.getItem(key));
    if (
      saved &&
      typeof saved.mode === 'string' &&
      Object.hasOwn(strategies, saved.mode) &&
      typeof saved.data === 'string'
    ) {
      const raw = window.atob(saved.data);
      if (raw.length === bits.length) {
        status.mode = saved.mode;
        // Completion bits describe cells, independent of the brush used to reach them.
        status.brush = validBrush(saved.brush) ? saved.brush : maxBrush;
        for (let i = 0; i < bits.length; i++) bits[i] = raw.charCodeAt(i);
      }
    }
    status.persistent = true;
  } catch {
    /* Private browsing can disallow local storage. Keep the checklist in memory. */
  }
  return status;
}
