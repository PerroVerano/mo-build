import test from 'node:test';
import assert from 'node:assert/strict';
import * as picking from '../src/renderer/preview/items.js';
import { projection } from '../src/renderer/preview/projection.js';
import { structurePoint } from '../src/core/structures.js';
import { dimensions } from '../src/core/construction.js';

const sample = { x: 375, z: 246.5, w: 2, d: 3, style: 'wood', kind: 'ramp', turn: 0 };
test('桥坡网格有实体厚度，四向缩放后坡顶、坡脚、桥面和栏杆仍能分别拾取', async () => {
  assert.equal(typeof picking.firstStructure, 'function');
  const { addStructureMesh } = await import('../src/renderer/structure-model.js');
  for (const kind of ['ramp', 'bridge'])
    for (const turn of [0, 1, 2, 3]) {
      const s = { ...sample, kind, turn, d: kind === 'ramp' ? 3 : 5 };
      const base = () => 2;
      const mesh = addStructureMesh([s], base);
      assert.ok(mesh.length > 24 * 100);
      assert.equal(mesh.length % 24, 0);
      const [w, d] = dimensions(s);
      let min = 1,
        max = 0;
      for (let i = 0; i < mesh.length; i += 8) {
        const [x, y, z, h, tag, ...color] = mesh.slice(i, i + 8);
        assert.ok(x + 420 >= s.x + 0.5 - 0.0001 && x + 420 <= s.x + 0.5 + w + 0.0001);
        assert.ok(z + 220 >= s.z - 0.5 - 0.0001 && z + 220 <= s.z - 0.5 + d + 0.0001);
        assert.ok(y >= 2 && y <= (kind === 'ramp' ? 3 : 2));
        assert.equal(tag, -2);
        assert.ok(color.every((c) => c >= 0 && c <= 1));
        min = Math.min(min, h);
        max = Math.max(max, h);
      }
      assert.ok(min < 0 && max > 0.5);
      for (const gain of [0.5, 1, 2, 4]) {
        const drop = (u, t) => {
          const [x, z] = structurePoint(s, u, t);
          const hit = picking.firstStructure(
            [s],
            base,
            { x, z, h: 5, dx: 0, dz: 0, dh: -1 / gain, near: 0 },
            gain,
          );
          if (!hit) return null;
          assert.equal(hit.structure, s);
          return (5 - 2) * gain - hit.t;
        };
        assert.equal(drop(1.2, 1), null);
        const start = drop(0, 0.002);
        assert.ok(start >= 0 && start < 0.08);
        assert.ok(drop(0.89, 0.13) > start + 0.4);
        if (kind === 'ramp') {
          assert.ok(Math.abs(drop(0, 1) - gain / 2) < 0.08);
          assert.ok(Math.abs(drop(0, 2.1) - gain) < 0.08);
          assert.ok(Math.abs(drop(0, 2.98) - gain) < 0.08);
        } else {
          assert.ok(drop(0, 2.5) > 0.25);
          assert.ok(drop(0, 4.99) < 0.08);
        }
      }
    }
  assert.equal(addStructureMesh([], () => 0).length, 0);
});
test('正交和透视视角能点中悬空桥面，射线不会穿过近裁剪面', () => {
  const bridge = { ...sample, kind: 'bridge', z: 251, d: 6 };
  const [x, z] = structurePoint(bridge, 0, 3);
  for (const perspective of [false, true]) {
    const lens = projection({
      cam: { x, z, h: 1, p: 0.8, a: 0.3, s: 54 },
      W: 850,
      H: 620,
      perspective,
      gain: 2,
    });
    const [u, v] = lens.project(x, z, 1, 0.38);
    const ray = lens.ray(u, v);
    const hit = picking.firstStructure([bridge], () => 1, ray, 2);
    assert.equal(hit.structure, bridge);
    assert.ok(Math.abs(hit.x - x) < 0.1 && Math.abs(hit.z - z) < 0.1);
    assert.equal(
      picking.firstStructure([bridge], () => 1, { ...ray, near: 10 }, 2),
      null,
    );
  }
});

test('平面出图的桥面遮住桥下水面，旋转后的坡道箭头始终朝向高地', async () => {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { drawObjects } = await import('../src/renderer/map/decorations.js');
  const { fresh } = await import('../src/core/island.js');
  const c = createCanvas(200, 200).getContext('2d'),
    page = fresh();
  const pixel = (x, y) => [...c.getImageData(x, y, 1, 1).data];
  for (const kind of ['bridge', 'ramp'])
    for (const turn of [0, 1, 2, 3]) {
      c.clearRect(0, 0, 200, 200);
      c.fillStyle = '#40b8df';
      c.fillRect(30, 30, 159, 159);
      page.structures = [{ ...sample, kind, x: 0, z: 0, turn }];
      drawObjects(
        c,
        page,
        null,
        40,
        (x) => 40 + x * 40,
        (z) => 120 - z * 40,
        [-1, 4, -1, 4],
      );
      const [w, d] = dimensions(page.structures[0]),
        x = 40 + w * 20,
        y = 160 - d * 20;
      const [r, , b] = pixel(x, y);
      if (kind === 'bridge') assert.ok(r > b + 40);
      else assert.ok(r < b);
      assert.deepEqual(pixel(32, 32), [64, 184, 223, 255]);
      if (kind === 'bridge') continue;
      const sampleColor = (u, v) => pixel(x + [u, -v, -u, v][turn], y + [v, u, -v, -u][turn]);
      assert.ok(sampleColor(6, -5)[0] < sampleColor(6, 7)[0]);
    }
});

test('关闭原地形后失去支撑的设施只显示定位菱形，不再生成穿过地面的桥板或可拾取栏杆', async () => {
  const { createIsland, idx, N, fresh } = await import('../src/core/island.js');
  const { structureScene, addStructureMesh } = await import('../src/renderer/structure-model.js');
  const shapes = new Uint8Array(N * 3);
  for (let x = 375; x <= 377; x++)
    for (let z = 245; z <= 247; z++) shapes.set([3, 0, Number(z === 247)], 3 * idx(x, z));
  const island = createIsland(shapes),
    plan = fresh();
  plan.structures.push({ ...sample, z: 245.5 });
  const ref = structureScene(island, plan, true);
  assert.equal(ref.models.length, 1);
  assert.equal(ref.invalid.length, 0);
  const flat = structureScene(island, plan, false);
  assert.equal(flat.models.length, 0);
  assert.deepEqual(flat.invalid, plan.structures);
  const mesh = addStructureMesh([], () => 0, [{ x: 375, z: 246 }]);
  assert(mesh.length > 0 && mesh.length < 500);
  for (let i = 0; i < mesh.length; i += 8) assert(mesh[i + 3] > 0 && mesh[i + 3] < 0.1);
});

test('林湾岛两岸与导入项目在各档高度下每块木板的中线、两侧和落点都露出地表', async () => {
  const { readFileSync } = await import('node:fs');
  const { terrainSnapshot } = await import('../scripts/terrain.js');
  const { exampleProject } = await import('../src/core/example.js');
  const { createIsland, fresh, idx } = await import('../src/core/island.js');
  const { heightAt } = await import('../src/core/construction.js');
  const { structureScene } = await import('../src/renderer/structure-model.js');
  const { terrainFile } = await import('./fixtures/terrain.js');
  const { importSnapshot } = await import('../src/core/terrain.js');
  const { createProject, writeProject, readProject } = await import('../src/core/project.js');
  const { importFeatures, defaultChoices } = await import('../src/core/import/features.js');
  const { assessImport } = await import('../src/core/import/layout.js');

  const reference = terrainSnapshot();
  function check(island, plan, ref, expected) {
    const scene = structureScene(island, plan, ref);
    assert.equal(scene.invalid.length, 0);
    assert.equal(scene.models.length, expected);
    const height = (x, z) => heightAt(plan, island.shapes, ref, idx(x, z));
    // Use the actual timber triangles. Both ends must touch a landing.
    // The centre line and both outer plank tracks must clear the terrain,
    // including the upper lip of each individual cliff in a series.
    for (const s of scene.models) {
      const planks = Array.from({ length: s.d * 4 }, (_, i) => i / 4 + 0.12);
      for (const gain of [0.5, 2, 4])
        for (const u of [-s.w / 4, 0, s.w / 4])
          for (const t of [0.002, ...planks, s.d - 0.02]) {
            const [x, z] = structurePoint(s, u, t);
            const hit = picking.firstStructure(
              scene.models,
              height,
              { x, z, h: 10, dx: 0, dz: 0, dh: -1 / gain, near: 0 },
              gain,
            );
            assert.equal(hit?.structure, s);
            const gap = (10 - height(Math.floor(x), Math.floor(z))) * gain - hit.t;
            assert.ok(gap > 0.01, '木板穿入地面 ' + [x, z, gain, gap]);
            if (t < 0.01 || t > s.d - 0.03) assert.ok(gap < 0.08, '落点悬空 ' + [x, z, gain, gap]);
          }
    }
  }
  const island = createIsland(reference.shapes, reference.sources);
  for (const board of exampleProject(reference.shapes).boards)
    for (const ref of [false, true]) check(island, board.plan, ref, 20);
  const { cacheTable } = await import('../src/core/cache/read.js');
  const { gardenFiles } = await import('./fixtures/garden.js');
  for (const [table, count] of [
    [{ csv: readFileSync(new URL('../data/岛屿层高-V2.csv', import.meta.url), 'utf8') }, 3],
    [{ csv: terrainFile({ ramp: true }) }, 1],
    [cacheTable(Object.values(gardenFiles({ incline: true }))), 2],
  ]) {
    const { terrain, survey } = await importSnapshot(table, reference);
    const map = createIsland(terrain.shapes, terrain.sources);
    const { entries } = importFeatures(map, survey);
    const { accepted } = assessImport(map, fresh(), entries, defaultChoices(entries));
    const project = createProject(terrain, '桥坡实测', 'import', [], accepted);
    const [board] = readProject(writeProject(project)).boards;
    check(map, board.plan, true, count);
    assert.equal(structureScene(map, board.plan, false).models.length, 0);
  }
});
