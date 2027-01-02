import { supportedHeight } from '../core/grid.js';
import { structureSupport } from '../core/rules.js';
import { structureLevel, structurePoint, RAMP_RUN } from '../core/structures.js';
import {
  woodHeight,
  deckProfile,
  stoneBridge,
  teakBridge,
  stoneSteps,
  grassRamp,
  roundwood,
  fluoriteSteps,
} from './structure-styles.js';

// Original models, shared by WebGL and ray picking. In each vertex
// the rise is in terrain levels and the surface offset in world units.
// Changing the height slider only scales the former, even on sloping faces.
const templates = new Map();
const boards = [0xe6aa68, 0xf2be7b, 0xeeb46d, 0xeab171];
const beam = 0x955839,
  post = 0x29695f,
  cap = 0xf5c572;

// All ramp templates use 0..2 for the climb and 2..3 for the landing.
// Convert both mesh and preview to the measured 2.5 + 0.5 footprint.
function station(s, t) {
  if (s.kind === 'bridge') return t;
  return t <= 2 ? (t * RAMP_RUN) / 2 : RAMP_RUN + (t - 2) * (3 - RAMP_RUN);
}
export function structureOutline(s) {
  const profile = deckProfile(s);
  const edge = (u) =>
    profile.map(([t, rise, lift]) => [...structurePoint(s, u, station(s, t)), rise, lift + 0.02]);
  return [...edge(-s.w / 2), ...edge(s.w / 2).reverse()];
}

export function structureTemplate(s) {
  const key = [s.kind, s.style, s.w, s.d, s.turn].join('/');
  if (templates.has(key)) return templates.get(key);
  const local = { ...s, x: 0, z: 0 };
  const vertices = [];
  function vertex(u, t, rise, lift) {
    const [x, z] = structurePoint(local, u, station(s, t));
    return [x, rise, z, lift];
  }
  function face(a, b, c, d, color, light = 1) {
    const rgb = [color >> 16, (color >> 8) & 255, color & 255].map((v) => (v * light) / 255);
    for (const p of d ? [a, b, c, a, c, d] : [a, b, c]) vertices.push(...p, -2, ...rgb);
  }
  // Top and bottom can follow different profiles, e.g. the arch soffit
  // under a paved deck, or level ground under a grassy bank.
  function solid(left, right, start, end, top, bottom, color, continuous = false, sides = true) {
    const rim = (at) => [at(left, start), at(right, start), at(right, end), at(left, end)];
    const high = rim(top),
      low = rim(bottom);
    face(...high, color, 1);
    face(...low, color, 0.49);
    for (let i = 0; i < 4; i++) {
      if (!sides && i % 2) continue;
      if (continuous && ((i === 0 && start > 0) || (i === 2 && end < s.d))) continue;
      const j = (i + 1) % 4;
      face(high[i], high[j], low[j], low[i], color, [0.77, 0.62, 0.68, 0.86][(i + s.turn) % 4]);
    }
  }
  const shape = {
    wood,
    log: roundwood,
    teak: teakBridge,
    stone: s.kind === 'bridge' ? stoneBridge : stoneSteps,
    fluorite: fluoriteSteps,
    grass: grassRamp,
  }[s.style];
  shape(s, { vertex, face, solid });
  const result = new Float32Array(vertices);
  templates.set(key, result);
  return result;
}

function wood(s, { vertex, face, solid }) {
  const bridge = s.kind === 'bridge',
    half = s.w / 2,
    rail = bridge ? 0.57 : 0.49;
  function point(u, t, height, station = t) {
    const rise = bridge ? 0 : Math.min(1, station / (s.d - 1));
    return vertex(u, t, rise, woodHeight + height);
  }
  function timber(left, right, start, end, top, depth, color, station, continuous = false) {
    const rim = (h) => (u, t) => point(u, t, h, station);
    solid(left, right, start, end, rim(top), rim(top - depth), color, continuous);
  }
  const offset = half - 0.11;
  const segments = bridge ? s.d * 2 : s.d;
  for (let n = 0; n < segments; n++) {
    const a = (n * s.d) / segments,
      b = ((n + 1) * s.d) / segments;
    const strip = (x, r, top, depth, color) =>
      timber(x - r, x + r, a, b, top, depth, color, undefined, true);
    strip(0, half - 0.025, -0.024, 0.075, 0x74402d);
    for (const x of [-offset, offset]) {
      strip(x, 0.086, 0.055, bridge ? 0.17 : 0.205, beam);
      strip(x, 0.027, rail * 0.51, 0.047, post);
      strip(x, 0.057, rail, 0.088, post);
      strip(x, 0.064, rail + 0.022, 0.029, 0x83baab);
    }
  }
  for (let n = 0; n < s.d * 4; n++) {
    const a = n / 4,
      b = a + 0.238;
    timber(-half, half, a, b, 0, 0.052, boards[n % boards.length]);
    // End grain catches the light. Inset pegs stay parallel to each plank.
    face(
      point(-half, a, 0),
      point(half, a, 0),
      point(half, a + 0.014, 0.004),
      point(-half, a + 0.014, 0.004),
      0xffd399,
      1,
    );
    for (const x of [half - 0.275, 0.275 - half]) {
      const t = a + 0.119,
        r = 0.025;
      face(
        point(x - r, t, 0.006),
        point(x, t - r, 0.006),
        point(x + r, t, 0.006),
        point(x, t + r, 0.006),
        0x98623e,
        1,
      );
    }
  }
  const spans = bridge ? Math.ceil(s.d / 1.35) : 3;
  for (let i = 0; i <= spans; i++) {
    const t = 0.12 + ((s.d - 0.24) * i) / spans;
    for (const x of [-offset, offset]) {
      const upright = (r, top, depth, color) =>
        timber(x - r, x + r, t - r, t + r, top, depth, color, t);
      upright(0.078, rail + 0.054, rail + (bridge ? 0.165 : 0.19), post);
      upright(0.095, rail + 0.065, 0.056, 0x194d4a);
      upright(0.102, rail + 0.122, 0.06, cap);
    }
  }
}

// Losing the original terrain, a layer or a landing must never leave a
// solid model through the cliff. Keep the blueprint intact for repair.
export function structureScene(island, plan, ref) {
  const models = [],
    invalid = [];
  for (const s of plan.structures)
    (structureSupport(island, plan, ref, s) ? invalid : models).push(s);
  return { models, invalid };
}

export function addStructureMesh(structures, height, hints = []) {
  const models = structures.map(structureTemplate);
  const mesh = new Float32Array(models.reduce((n, m) => n + m.length, hints.length * 4 * 6 * 8));
  let at = 0;
  for (const [i, s] of structures.entries()) {
    const data = models[i],
      level = structureLevel(s, height);
    mesh.set(data, at);
    for (let j = at; j < at + data.length; j += 8) {
      mesh[j] += s.x - 420;
      mesh[j + 1] += level;
      mesh[j + 2] += s.z - 220;
    }
    at += data.length;
  }
  // Separate hollow diamonds, lifted just above the highest support.
  // These are location hints only. Depth testing still hides occluded hints.
  for (const { x, z, invalid } of hints) {
    const h = supportedHeight(x, z, 1, 1, height);
    const corners = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ];
    for (let i = 0; i < 4; i++) {
      const a = corners[i],
        b = corners[(i + 1) % 4];
      for (const [p, r] of [
        [a, 0.34],
        [b, 0.34],
        [b, 0.18],
        [a, 0.34],
        [b, 0.18],
        [a, 0.18],
      ]) {
        mesh.set(
          [
            x + 1 - 420 + p[0] * r,
            h,
            z - 220 + p[1] * r,
            0.055,
            -2,
            0.96,
            invalid ? 0.27 : 0.61,
            0.09,
          ],
          at,
        );
        at += 8;
      }
    }
  }
  return mesh;
}
