import { fresh, idx } from './island.js';
import { floorProblem, nearShore } from './rules.js';
export function town(island) {
  const { shapes, fixedAt } = island;
  const s = fresh();
  function box(k, x, z, w, d, h) {
    for (let i = x; i < x + w; i++)
      for (let j = z; j < z + d; j++) {
        let p = idx(i, j);
        if (shapes[3 * p] !== 3) throw Error('示例越界 ' + i + ' ' + j);
        if (fixedAt(i, j)) continue;
        s.ground[p] = k;
        if (h !== undefined && !nearShore(shapes, p)) s.h[p] = h;
      }
  }
  const wood = (kind, x, z, d, turn) =>
    s.structures.push({ kind, style: 'wood', x, z, w: 2, d, turn });
  const label = (x, z, t) => s.labels.push({ x, z, t });
  box(4, 353, 175, 133, 113, 1);
  // West residential quarter. Two rows of six courtyards with a shared avenue.
  box(1, 356, 195, 60, 2);
  box(1, 356, 222, 60, 2);
  for (let i = 0; i < 6; i++) {
    let x = 356 + i * 9;
    for (let z of [197, 213]) {
      box(5, x, z, 8, 9);
      box(8, x + 1, z + 2, 6, 5);
      box(1, x + 3, z === 197 ? z + 7 : z, 2, 2);
    }
  }
  box(1, 355, 207, 122, 4);
  box(5, 355, 208, 48, 2);
  for (let x of [359, 377, 395]) box(1, x, 207, 3, 4);
  // Leave both public lots untouched. Connect the west / east bypasses.
  box(2, 411, 192, 26, 13);
  box(1, 418, 175, 3, 33);
  box(1, 418, 238, 3, 40);
  box(1, 358, 226, 56, 3);
  box(1, 435, 226, 41, 3);
  box(1, 410, 195, 3, 44);
  box(1, 435, 195, 3, 44);
  box(1, 410, 202, 28, 3);
  box(1, 410, 236, 28, 3);
  for (let x of [414, 427]) for (let z of [193, 199]) box(9, x, z, 4, 3);
  box(1, 414, 196, 20, 3);
  label(381, 209, '双排庭院');
  label(423, 198, '拱廊市集');
  // Kitchen garden with 3 measured 6x5 plots and a free slot.
  box(1, 425, 238, 21, 19);
  box(1, 420, 246, 7, 3);
  for (let x of [428, 437])
    for (let z of [241, 249]) box(x === 428 && z === 249 ? 5 : 6, x, z, 6, 5);
  box(9, 447, 242, 5, 5);
  label(435, 247, '花房农场');
  // Cross the two dry banks without overwriting the channel below.
  box(1, 362, 236, 44, 38);
  box(3, 365, 239, 38, 32);
  box(4, 371, 245, 26, 20);
  for (let x of [373, 386]) for (let z of [247, 257]) box(5, x, z, 9, 6);
  box(1, 382, 245, 3, 20);
  box(1, 371, 254, 26, 2);
  box(1, 382, 227, 3, 12);
  wood('bridge', 382, 239, 7, 0);
  box(1, 403, 254, 17, 2);
  wood('bridge', 396, 254, 7, 1);
  box(2, 380, 252, 7, 6);
  label(383, 255, '蔷薇水庭');
  // Terrace garden and east promenade
  box(7, 454, 233, 29, 47, 2);
  box(5, 457, 243, 23, 32, 3);
  box(4, 460, 248, 17, 22, 4);
  box(2, 462, 256, 13, 10);
  box(9, 466, 260, 5, 4);
  // Pave the approaches and the walks between climbs. A continuous
  // stripe underneath would leave isolated bricks below the sloping deck.
  box(1, 467, 208, 3, 24);
  for (const [z, walk] of [
    [233, 8],
    [243, 3],
    [248, 7],
  ]) {
    wood('ramp', 467, z - 1.5, 3, 0);
    box(1, 467, z + 1, 2, walk);
  }
  box(1, 446, 254, 6, 2);
  for (const x of [454, 457, 460]) wood('ramp', x - 2.5, 254, 3, 1);
  box(1, 460, 254, 9, 2);
  label(468, 263, '山顶花园');
  box(3, 448, 184, 5, 40);
  box(3, 451, 184, 24, 4);
  box(3, 474, 184, 4, 32);
  box(1, 444, 186, 3, 42);
  box(1, 455, 190, 17, 2);
  wood('bridge', 447, 208, 6, 1);
  wood('bridge', 473, 208, 5, 1);
  for (let x of [455, 464]) box(9, x, 195, 6, 8);
  label(462, 200, '运河咖啡街');
  box(2, 408, 177, 23, 13);
  box(1, 418, 175, 3, 21);
  for (let x of [410, 424]) box(5, x, 179, 5, 8);
  label(419, 184, '迎宾花园');
  for (let x of [357, 368, 379, 390]) box(7, x, 178, 7, 12);
  for (let x of [366, 380, 394, 408, 422, 436]) box(7, x, 278, 10, 6);
  // Keep the four supports of each floor, including coloured zones, on
  // the same dry terrace. Do not replace edge tiles with a new floor zone.
  for (let x = 353; x <= 485; x++)
    for (let z = 175; z <= 287; z++) {
      const i = idx(x, z);
      if (s.ground[i] && s.ground[i] !== 3 && floorProblem(island, s, false, x, z)) s.ground[i] = 0;
    }
  return s;
}
