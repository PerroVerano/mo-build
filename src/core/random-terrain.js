import { heightSource, idx, inlandBounds } from './island.js';

// Keep the bundled coastline and civic lots. Only the generated inland grid
// is saved, so reopening a project never depends on the random number stream.
export function randomTerrain(reference, random = Math.random) {
  const shapes = new Uint8Array(reference.shapes);
  const sources = new Uint8Array(reference.sources);
  const [west, east, south, north] = inlandBounds;
  const between = (a, b) => a + random() * (b - a);
  const phase = between(0, Math.PI * 2);
  const riverX = random() < 0.5 ? west + 42 : east - 33;
  const lakeZ = between(south + 20, north - 20);
  const hills = Array.from({ length: 8 }, (_, i) => ({
    x: between(west + 17, east - 17),
    z: (i % 2 ? south : north) + (i % 2 ? 1 : -1) * between(14, 48),
    width: between(13, 30),
    depth: between(10, 23),
    height: between(2, 3.8),
  }));
  for (let z = south; z <= north; z++) {
    const bend = z / 13 + phase;
    const center = riverX + 10 * Math.sin(bend) + 4 * Math.sin(bend * 2.4);
    const width = 2.8 + Math.cos(bend * 2) + 9 * Math.exp(-(((z - lakeZ) / 9) ** 2));
    for (let x = west; x <= east; x++) {
      const i = idx(x, z),
        k = i * 3;
      if (shapes[k] !== 3) continue;
      sources[i] = heightSource.generated;
      shapes[k + 1] = shapes[k + 2] = 0;
      if (reference.fixedAt(x, z)) continue;
      const bank = Math.abs(x - center) - width;
      if (bank < 0) {
        shapes[k + 1] = 3;
        continue;
      }
      // Warp the contours, keep a flat bank and limit each rise to three tiers.
      const u = x + 3 * Math.sin(z / 5 + phase);
      const v = z + 3 * Math.cos(x / 6 + phase);
      let peak = 0;
      for (const hill of hills) {
        const d = ((u - hill.x) / hill.width) ** 2 + ((v - hill.z) / hill.depth) ** 2;
        peak = Math.max(peak, hill.height * (1 - d));
      }
      shapes[k + 2] = Math.floor(Math.min(peak, bank / 2));
    }
  }
  return { shapes, sources };
}
