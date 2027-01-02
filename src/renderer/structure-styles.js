// Surface coordinates are (lateral, longitudinal, terrain rise, fixed lift).
// Keep the two elevations separate so rescaling the terrain never tilts a
// stair tread or stretches the capstones of the arch.
const paving = [0xdad9ca, 0xc7cecc, 0xe9e4d4, 0xd0d4cd, 0xdddcca];
const granite = [0x99a9b5, 0xb0bfc5, 0xc5cec9, 0xa6b4bf, 0xbac5c8];

const curve = (t) => 4 * t * (1 - t);
const stoneHeight = 0.045;
const grassRise = (t) => (t >= 2 ? 1 : t / 2 - Math.sin(t * Math.PI) * 0.052);
export const woodHeight = 0.041;
const stepCount = { stone: 8, fluorite: 6 };

// Placement outline. Bridges sit in the bank plane, even with a raised
// deck. Stairs include both sides of each riser.
export function deckProfile({ kind, style, d }) {
  const line = [];
  if (kind === 'bridge') {
    line.push([0, 0, woodHeight], [d, 0, woodHeight]);
  } else if (stepCount[style]) {
    const n = stepCount[style],
      lift = style === 'stone' ? 0.043 : 0.051;
    line.push([0, 0, lift]);
    for (let i = 1; i <= n; i++) {
      const t = (2 * i - 1) / n;
      line.push([t, (i - 1) / n, lift], [t, i / n, lift]);
    }
    line.push([2, 1, lift], [3, 1, lift]);
  } else {
    const lift = style === 'log' ? 0.11 : style === 'grass' ? 0.033 : 0.041;
    for (let i = 0; i <= 12; i++)
      line.push([i / 6, style === 'grass' ? grassRise(i / 6) : i / 12, lift]);
    line.push([3, 1, lift]);
  }
  return line;
}

// The two banks stay level. Three short treads at either end lead to a
// long, flat deck. The rise scales with the terrain, the timber does not.
export function teakBridge({ w, d }, { vertex, solid, face }) {
  const edge = w / 2;
  const plank = [0xeba456, 0xe79b4c, 0xf1af60, 0xeaa052];
  const level = (rise, lift) => (u, t) => vertex(u, t, rise, lift);
  function board(a, b, rise, shade) {
    const walk = level(rise, woodHeight);
    solid(0.12 - edge, edge - 0.12, a, b, walk, level(rise, -0.024), plank[shade % 4]);
    // A bevel at the leading edge distinguishes the steps in a side view.
    const rim = level(rise, woodHeight + 0.003);
    face(
      walk(0.12 - edge, a),
      walk(edge - 0.12, a),
      rim(edge - 0.12, a + 0.018),
      rim(0.12 - edge, a + 0.018),
      0xffca80,
    );
  }
  const inner = edge - 0.17;
  const backing = (u, t) => vertex(u, t, Math.max(0, Math.min(t, d - t) - 1 / 3) / 2, -0.058);
  solid(-inner, inner, 1.055, d - 1.055, level(0.5, 0), level(0.5, -0.066), 0x844722);
  // Close the last riser on each approach, including at exaggerated terrain heights.
  for (const a of [1, d - 1.055])
    solid(-inner, inner, a, a + 0.055, level(0.5, 0), level(1 / 3, -0.02), 0xad602e);
  for (let i = 0; i < (d - 2) * 2; i++) board(1 + i / 2 + 0.009, 1.5 + i / 2 - 0.009, 0.5, i);
  for (let i = 0; i < 3; i++) {
    const a = i / 3,
      b = (i + 1) / 3;
    for (const [l, r] of [
      [a, b],
      [d - b, d - a],
    ]) {
      board(l, r, i / 6, i + 1);
      solid(-inner, inner, l, r, level(i / 6, -0.012), backing, 0xa45b2e);
    }
  }
  const rail = (lift) => (u, t) => vertex(u, t, Math.min(t, d - t, 1) / 2, lift);
  for (const side of [-1, 1]) {
    const x = side * (edge - 0.11);
    for (const [a, b] of [
      [0, 1],
      [1, d - 1],
      [d - 1, d],
    ]) {
      const beam = a === 1 ? rail(-0.13) : (u, t) => vertex(u, t, Math.min(t, d - t) / 3, -0.079);
      solid(x - 0.1, x + 0.1, a, b, rail(-0.005), beam, 0x9b512c);
      solid(x - 0.084, x + 0.084, a, b, rail(0.656), rail(0.515), 0xa4562c, true);
      solid(x - 0.07, x + 0.07, a, b, rail(0.666), rail(0.652), 0xcb7640, true);
    }
    for (const t of [0.12, 1, d - 1, d - 0.12]) {
      const rise = Math.min(t, d - t, 1) / 2;
      solid(
        x - 0.094,
        x + 0.094,
        t - 0.095,
        t + 0.095,
        level(rise, 0.69),
        level(rise, -0.068),
        0xb56433,
      );
      solid(
        x - 0.087,
        x + 0.087,
        t - 0.088,
        t + 0.088,
        level(rise, 0.704),
        level(rise, 0.683),
        0xde8b4a,
      );
    }
    // Side braces stop at the bank line and never extend to the riverbed.
    const brace = (lift) => (u, t) => {
      const distance = Math.min(t, d - t) - 0.5;
      return vertex(u, t, distance / 2, lift - 0.064 * distance);
    };
    for (const [l, r] of [
      [0.5, 1.5],
      [d - 1.5, d - 0.5],
    ])
      solid(x - 0.078, x + 0.078, l, r, brace(0.044), brace(-0.083), 0x864524);
  }
}

export function stoneBridge({ w, d }, { vertex, solid, face }) {
  const edge = w / 2;
  const deck = (lift) => (u, t) => vertex(u, t, 0, stoneHeight + lift);
  // The arch is on the underside only. Even at minimum terrain gain
  // it stays above same-level water, with no pillars in the channel.
  const soffit = (u, t) => {
    const v = Math.max(0, Math.min(1, (t - 0.5) / (d - 1)));
    return vertex(u, t, 0, -0.075 + 0.07 * curve(v));
  };
  const blocks = d * 4;
  const bed = deck(-0.016),
    walk = deck(0);
  for (let i = 0; i < blocks; i++) {
    const a = i / 4,
      b = a + 0.25;
    solid(-edge, edge, a, b, bed, soffit, granite[i % 5], true, false);
    // The staggered joints all follow the same chord as the roadbed.
    const joint = i % 2 ? -0.11 : 0.11;
    for (const [left, right, tint] of [
      [-edge + 0.08, joint - 0.008, paving[i % 5]],
      [joint + 0.008, edge - 0.08, paving[(i + 2) % 5]],
    ])
      solid(left, right, a + 0.006, b - 0.006, walk, deck(-0.021), tint);
    for (const side of [-1, 1]) {
      const x = side * (edge - 0.085);
      // Blocks on the ring, a low parapet, and a continuous pale coping.
      const outside = side * edge;
      const ring = (t, top) => {
        const v = soffit(outside, t);
        if (top) v[3] += (stoneHeight - 0.016 - v[3]) * 0.78;
        return v;
      };
      // Split the fascia at the ring so the arch stones never coincide
      // with a hidden side wall at the same depth.
      face(
        bed(outside, a),
        bed(outside, b),
        ring(b, true),
        ring(a, true),
        granite[i % 5],
        side > 0 ? 0.64 : 0.77,
      );
      face(
        ring(a, false),
        ring(b, false),
        ring(b, true),
        ring(a, true),
        i === blocks / 2 || i === blocks / 2 - 1 ? 0xe7bf80 : paving[(i + 1) % 5],
        side > 0 ? 0.87 : 0.95,
      );
      solid(x - 0.075, x + 0.075, a, b, deck(0.185), deck(-0.024), granite[(i + 3) % 5], true);
      solid(x - 0.085, x + 0.085, a, b, deck(0.25), deck(0.184), 0xf6efd6, true);
    }
  }
  const spans = Math.ceil(d / 1.7);
  for (let i = 0; i <= spans; i++) {
    const t = 0.116 + ((d - 0.232) * i) / spans;
    for (const side of [-1, 1]) {
      const x = side * (edge - 0.11);
      const block = (r, lo, hi, color) => {
        solid(x - r, x + r, t - r, t + r, deck(hi), deck(lo), color);
      };
      block(0.093, 0.01, 0.366, 0xb3c4c9);
      block(0.106, 0.34, 0.395, 0x57737f);
      block(0.095, 0.395, 0.443, 0xffefc8);
      block(0.064, 0.443, 0.485, 0xdfa451);
    }
  }
}

// Eight risers, level bearing surfaces, and a half-tile landing. The first
// and last half-treads place the last riser just in front of the cliff.
export function stoneSteps({ w }, { vertex, solid, face }) {
  const edge = w / 2;
  const at =
    (rise, lift = 0) =>
    (u, t) =>
      vertex(u, t, rise, lift);
  const n = stepCount.stone;
  for (let i = 0; i <= n; i++) {
    const a = Math.max(0, (2 * i - 1) / n),
      b = Math.min(2, (2 * i + 1) / n);
    const rise = i / n,
      top = at(rise, 0.027);
    solid(-edge, edge, a, b, top, at(0), granite[(i + 1) % 5]);
    // Projecting, lighter nosing and a dark joint between masonry blocks.
    const nose = at(rise, 0.046);
    solid(-edge + 0.066, edge - 0.066, a, b, at(rise, 0.043), at(rise, 0.026), paving[(i + 1) % 5]);
    face(
      nose(-edge + 0.066, a),
      nose(edge - 0.066, a),
      nose(edge - 0.066, a + 0.035),
      nose(-edge + 0.066, a + 0.035),
      0xfff1d4,
    );
    const seam = w === 1 ? 0 : i % 2 ? 0.22 : -0.22;
    face(
      nose(seam - 0.007, a + 0.035),
      nose(seam + 0.007, a + 0.035),
      nose(seam + 0.007, b),
      nose(seam - 0.007, b),
      0xabb6b7,
    );
    for (const side of [-1, 1]) {
      const x = side * (edge - 0.063);
      solid(x - 0.063, x + 0.063, a, b, at(rise, 0.102), at(rise, 0.026), 0x889fab);
      solid(x - 0.063, x + 0.063, a, b, at(rise, 0.129), at(rise, 0.101), 0xd9dece);
    }
  }
  for (let i = 0; i < 3; i++) {
    const a = 2 + i / 3,
      b = 2 + (i + 1) / 3;
    solid(-edge, edge, a, b, at(1, 0.028), at(1), 0x8194a3);
    solid(-edge + 0.013, edge - 0.013, a + 0.008, b - 0.008, at(1, 0.043), at(1, 0.027), paving[i]);
  }
}

export function grassRamp({ w }, { vertex, face, solid }) {
  const edge = w / 2;
  // A shallow easing at each end blends into the flat approach and summit.
  const rise = grassRise;
  const turf = (lift) => (u, t) => vertex(u, t, rise(t), lift);
  const path = (t) => 0.22 * w + 0.025 * Math.sin(5 * t);
  const grass = [0x8ec85f, 0x92c961, 0x8bc45c, 0x91c960];
  for (let i = 0; i < 18; i++) {
    const a = i / 6,
      b = (i + 1) / 6;
    // The earth stops at the cliff, so the high landing never covers its wall.
    const ground = (u, t) => vertex(u, t, i < 12 ? 0 : 1, 0);
    const soil = (u, t) => vertex(u, t, rise(t) * 0.88 + (i < 12 ? 0 : 0.12), 0.009);
    solid(-edge, edge, a, b, soil, ground, 0xba8859, true);
    solid(-edge, edge, a, b, turf(0.031), soil, grass[i % 4], true);
    const track = turf(0.033);
    face(
      track(-path(a), a),
      track(path(a), a),
      track(path(b), b),
      track(-path(b), b),
      i % 3 === 0 ? 0xb2d971 : 0xb8dc76,
    );
    // Small clusters of blades grow vertically, independent of terrain gain.
    if (i % 3 === 0) continue;
    const side = i % 2 ? -1 : 1,
      t = (a + b) / 2;
    const u = side * (edge - 0.094 - 0.025 * Math.cos(i * 8));
    const blade = (x, h, dx, tint) => {
      const tip = vertex(x + dx, t, rise(t), 0.031 + h);
      face(turf(0.029)(x - 0.021, t), turf(0.029)(x + 0.021, t), tip, null, tint);
    };
    blade(u, 0.104, 0.028, 0x4f9149);
    blade(u - 0.038, 0.083, -0.01, 0xd1e980);
  }
}

// A low deck of round timbers. The vertical offset of the bark is fixed,
// while the centres follow the slope at every point along a cross-section.
// This keeps the logs joined when the terrain gain changes.
export function roundwood({ kind, w, d }, { vertex, face, solid }) {
  const bridge = kind === 'bridge',
    half = w / 2;
  const rise = (t) => (bridge ? 0 : Math.min(1, t / 2));
  const surface = (lift) => (u, t) => vertex(u, t, rise(t), lift);
  const level = (h, lift) => (u, t) => vertex(u, t, h, lift);
  const top = surface(0.021);
  const post = (u, t, r, up, down, color) => solid(u - r, u + r, t - r, t + r, up, down, color);
  for (const sign of [-1, 1]) {
    const x = sign * (half - (bridge ? 0.1 : 0.17));
    if (bridge) {
      for (const t of [0.23, d - 0.23]) {
        const ring = (i, lift) =>
          vertex(
            x + 0.093 * Math.cos((i * Math.PI) / 4),
            t + 0.093 * Math.sin((i * Math.PI) / 4),
            0,
            lift,
          );
        for (let i = 0; i < 8; i++) {
          face(
            ring(i, 0),
            ring(i + 1, 0),
            ring(i + 1, 0.25),
            ring(i, 0.25),
            0xc38a43,
            0.85 + 0.15 * Math.cos((i * Math.PI) / 4),
          );
          face(ring(i, 0.25), ring(i + 1, 0.25), vertex(x, t, 0, 0.25), null, 0xf1c674);
        }
      }
    } else {
      for (const t of [0.78, 1.86]) {
        post(x, t, 0.063, top, level(0, 0), 0x94572b);
        post(x, t, 0.07, level(0, 0.08), level(0, 0.03), 0xc98d47);
      }
    }
    for (let i = 0; i < d; i++)
      solid(
        x - 0.042,
        x + 0.042,
        i,
        i + 1,
        bridge ? surface(-0.005) : top,
        surface(-0.073),
        0x774124,
        true,
      );
  }
  const start = bridge ? 0.5 : 0,
    pitch = bridge ? 1 / 3 : 0.25;
  const centre = bridge ? 0.019 : 0.031;
  const count = bridge ? (d - 1) * 3 : d * 4;
  const tones = [0xe4a950, 0xf2bb66, 0xd99b4c, 0xeab15e];
  const facets = 10;
  for (let n = 0; n < count; n++) {
    const mid = start + (n + 0.5) * pitch;
    const bark = (u, i, band = 0) => {
      const theta = (i * 2 * Math.PI) / facets;
      const t = mid + (pitch * 0.484 + band * 0.003) * Math.cos(theta);
      return vertex(u, t, rise(t), centre + (0.11 - centre + band * 0.008) * Math.sin(theta));
    };
    const tint = tones[n % tones.length];
    for (let j = 0; j < facets; j++) {
      const light = 0.81 + 0.19 * Math.sin(((j + 0.5) * 2 * Math.PI) / facets);
      face(bark(-half, j), bark(half, j), bark(half, j + 1), bark(-half, j + 1), tint, light);
      for (const sign of [-1, 1]) {
        const x = sign * half,
          a = sign * (half - 0.14),
          b = sign * (half - 0.091);
        face(
          bark(x, j),
          bark(x, j + 1),
          vertex(x, mid, rise(mid), centre),
          null,
          0xecbd68,
          sign > 0 ? 0.97 : 0.88,
        );
        face(bark(a, j, 1), bark(b, j, 1), bark(b, j + 1, 1), bark(a, j + 1, 1), 0x996037, light);
      }
    }
    // A narrow flat strip joins the planks at the seams.
    solid(
      -half + 0.04,
      half - 0.04,
      mid - pitch / 2,
      mid + pitch / 2,
      top,
      surface(0.008),
      0x986737,
      true,
    );
  }
}

// Faceted blue-green treads. Separate vertical risers, bright nosings and
// small crystalline inclusions distinguish these from the dressed masonry.
export function fluoriteSteps({ w }, { vertex, face, solid }) {
  const edge = w / 2,
    steps = stepCount.fluorite;
  const at = (rise, lift) => (u, t) => vertex(u, t, rise, lift);
  const colors = [0x56c6bc, 0x66d0c3, 0x7adccd, 0x8fe4d2, 0x99ecdb, 0xaff4db, 0xbaf8e5];
  for (let i = 0; i <= steps; i++) {
    const a = Math.max(0, ((i - 0.5) * 2) / steps);
    const b = i === steps ? 2 : ((i + 0.5) * 2) / steps;
    const rise = i / steps;
    solid(-edge, edge, a, b, at(rise, 0.022), at(0, 0), 0x387c81);
    solid(-edge, edge, a, b, at(rise, 0.051), at(rise, 0.021), colors[i]);
    const top = at(rise, 0.052);
    face(top(-edge, a), top(edge, a), top(edge, a + 0.038), top(-edge, a + 0.038), 0xc5fff1);
    const u = (i % 2 ? 1 : -1) * (edge - 0.1 - (i % 3) * 0.11),
      t = (a + b) / 2;
    const tip = vertex(u, t, rise, 0.083);
    const gem = [
      [u - 0.052, t],
      [u - 0.005, t - 0.038],
      [u + 0.066, t],
      [u + 0.01, t + 0.043],
    ];
    for (let j = 0; j < 4; j++)
      face(
        top(...gem[j]),
        top(...gem[(j + 1) % 4]),
        tip,
        null,
        [0xcff6fc, 0x9ae8ef, 0xfff6c0, 0x95e294][(i + j) % 4],
      );
  }
  solid(-edge, edge, 2, 3, at(1, 0.045), at(1, 0), 0xb6f5e3);
}
