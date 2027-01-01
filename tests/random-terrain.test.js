import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { page } from '../scripts/paths.js';
import { createProject, readMap, readProject, writeProject } from '../src/core/project.js';
import { heightMarker, heightSource, W, N } from '../src/core/island.js';
import { randomTerrain } from '../src/core/random-terrain.js';

test('随机地形保留海岸和固定区，预览独立，重开得到相同的丘陵和水系', () => {
  const reference = readMap(readFileSync(page, 'utf8'));
  const original = new Uint8Array(reference.shapes);
  const sources = new Uint8Array(reference.sources);
  const one = randomTerrain(reference, () => 0.1);
  const other = randomTerrain(reference, () => 0.85);
  assert.notDeepEqual(one.shapes, other.shapes);
  assert.deepEqual(reference.shapes, original);
  assert.deepEqual(reference.sources, sources);
  for (const terrain of [one, other]) {
    let hills = 0,
      water = 0;
    for (let i = 0; i < N; i++) {
      const k = i * 3;
      const { shapes } = terrain;
      assert.equal(shapes[k], original[k]);
      if (shapes[k] !== 3) {
        assert.equal(shapes[k + 1], original[k + 1]);
        assert.equal(shapes[k + 2], original[k + 2]);
        assert.equal(terrain.sources[i], sources[i]);
        continue;
      }
      assert.equal(terrain.sources[i], heightSource.generated);
      assert.equal(heightMarker(terrain.sources[i]), 0);
      const h = shapes[k + 2],
        material = shapes[k + 1];
      if (reference.fixedAt(321 + (i % W), 310 - Math.floor(i / W))) {
        assert.equal(h, 0);
        assert.equal(material, 0);
      }
      if (material === 3) {
        assert.equal(h, 0);
        water++;
      } else if (h) hills++;
      for (const j of [i - W - 1, i - W, i - W + 1, i - 1]) {
        if (shapes[j * 3] === 3) assert.ok(Math.abs(h - shapes[j * 3 + 2]) <= 3);
      }
    }
    assert.ok(water > 200 && hills > 400);
    const project = createProject(terrain, '晴屿', 'import');
    const restored = readProject(writeProject(project), original);
    assert.deepEqual(restored.terrain, terrain);
    assert.ok(restored.settings.original);
  }
});
