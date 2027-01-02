import test from 'node:test';
import assert from 'node:assert/strict';
import * as picking from '../src/renderer/preview/items.js';
import { riverDepth } from '../src/renderer/preview/water.js';
import { projection } from '../src/renderer/preview/projection.js';
import { structurePoint } from '../src/core/structures.js';
import { dimensions } from '../src/core/construction.js';

const sample = { x: 375, z: 246, w: 2, d: 3, style: 'wood', kind: 'ramp', turn: 0 };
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
          assert.ok(Math.abs(drop(0, 1) - gain / 2.5) < 0.08);
          assert.ok(Math.abs(drop(0, 2.6) - gain) < 0.08);
          assert.ok(Math.abs(drop(0, 2.98) - gain) < 0.08);
        } else {
          assert.ok(Math.abs(drop(0, 2.5) - start) < 0.02);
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
    const [u, v] = lens.project(x, z, 1, 0.041);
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

test('自动桥长匹配失败只画透明红色斜纹，不用实体桥面挡住河岸，轮廓外保持透明', async () => {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { drawObjects } = await import('../src/renderer/map/decorations.js');
  const { fresh } = await import('../src/core/island.js');
  const c = createCanvas(200, 200).getContext('2d');
  const item = { ...sample, kind: 'bridge', style: 'teak', x: 0, z: 0, d: 4 };
  drawObjects(
    c,
    fresh(),
    { item, index: -1, problem: '桥头无支撑' },
    40,
    (x) => 60 + 40 * x,
    (z) => 140 - 40 * z,
    [-1, 5, -1, 5],
  );
  const alpha = new Set();
  for (let x = 70; x < 130; x++) {
    const [r, g, b, a] = c.getImageData(x, 84, 1, 1).data;
    assert.ok(r > 2 * g && r > 2 * b && a > 0 && a < 180);
    alpha.add(a);
  }
  assert.ok(alpha.size > 1);
  assert.equal(c.getImageData(55, 84, 1, 1).data[3], 0);
});

test('关闭原地形后失去支撑的设施只显示定位菱形，不再生成穿过地面的桥板或可拾取栏杆', async () => {
  const { createIsland, idx, N, fresh } = await import('../src/core/island.js');
  const { structureScene, addStructureMesh } = await import('../src/renderer/structure-model.js');
  const shapes = new Uint8Array(N * 3);
  for (let x = 375; x <= 377; x++)
    for (let z = 244; z <= 247; z++) shapes.set([3, 0, Number(z === 247)], 3 * idx(x, z));
  const island = createIsland(shapes),
    plan = fresh();
  plan.structures.push({ ...sample, z: 245 });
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
    [{ csv: readFileSync(new URL('../data/岛屿层高-V2.csv', import.meta.url), 'utf8') }, 4],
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
    const without = structureScene(map, board.plan, false);
    assert.equal(without.models.length, count === 4 ? 1 : 0);
    if (count === 4) assert.deepEqual(without.models[0], board.plan.structures[3]);
  }
});

test('相同尺寸切换款式会刷新实体，石拱留洞、石阶有踏面、草坡连续且不越过两端地面', async () => {
  const { structureTemplate, addStructureMesh } =
    await import('../src/renderer/structure-model.js');
  const base = () => 1;
  function cast(s, gain, u, t) {
    const [x, z] = structurePoint(s, u, t);
    const hit = picking.firstStructure(
      [s],
      base,
      { x, z, h: 1 + 7 / gain, dx: 0, dz: 0, dh: -1 / gain, near: 0 },
      gain,
    );
    return hit ? 7 - hit.t : null;
  }
  for (const turn of [0, 1, 2, 3])
    for (const w of [1, 2]) {
      const wood = { ...sample, turn, w };
      const stairs = { ...wood, style: 'stone' },
        grass = { ...wood, style: 'grass' };
      const arch = { ...stairs, kind: 'bridge', d: 5 };
      for (const s of [stairs, grass, arch]) {
        const mesh = addStructureMesh([s], base);
        assert.notDeepEqual(
          mesh,
          addStructureMesh([{ ...s, style: 'wood' }], base),
          '不能复用木制模型',
        );
        const [wide, deep] = dimensions(s);
        assert.equal(mesh.length % 24, 0);
        for (let j = 0; j < mesh.length; j += 8) {
          const [x, h, z, lift, tag, r, g, b] = mesh.subarray(j, j + 8);
          assert.ok(x + 420 >= s.x + 0.5 - 0.0001 && x + 420 <= s.x + 0.5 + wide + 0.0001);
          assert.ok(z + 220 >= s.z - 0.5 - 0.0001 && z + 220 <= s.z - 0.5 + deep + 0.0001);
          assert.ok(h >= 1 && h <= (s.kind === 'bridge' ? 1 : 2) && Number.isFinite(lift));
          assert.equal(tag, -2);
          assert.ok([r, g, b].every((c) => c >= 0 && c <= 1));
        }
        for (const gain of [0.5, 1, 2, 4]) {
          const at = (t) => cast(s, gain, 0, t);
          assert.equal(cast(s, gain, w / 2 + 0.02, 1), null);
          assert.ok(at(0.003) > 0 && at(0.003) < 0.08, '坡脚或桥头');
          for (const u of [-w * 0.28, 0, w * 0.28]) {
            for (let n = 0; n < s.d * 8; n++) {
              const t = (n + 0.52) / 8;
              const floor = s.kind === 'ramp' && t >= 2.5 ? gain : 0;
              const y = cast(s, gain, u, t);
              assert.ok(y > floor && (floor === 0 || y < floor + 0.09), '表面完整且坡顶贴地');
            }
          }
          if (s.kind === 'bridge') {
            // Compare like surfaces away from the shallow joints between stones.
            assert.ok(
              Math.abs(at(2.625) - at(1.125)) < 0.001 && Math.abs(at(2.625) - at(4.875)) < 0.001,
            );
            assert.ok(cast(s, gain, w / 2 - 0.085, 2.5) > at(2.5) + 0.15, '石栏');
          } else {
            assert.ok(at(2.499) >= gain && Math.abs(at(2.99) - gain) < 0.08);
            if (s.style === 'stone') {
              assert.ok(Math.abs(at(1.2) - at(1.3)) < 0.01, '同级踏面水平');
              assert.ok(at(1.56) - at(1.25) > 0.08 * gain, '相邻两级有高度差');
            } else {
              assert.ok(at(1.31) - at(1.19) > 0.04 * gain, '草坡中段连续上升');
              assert.ok(Math.abs(at(1.25) - gain / 2) < 0.08);
            }
          }
        }
      }
      const [x, z] = structurePoint(arch, -2, 2.5),
        [a, b] = structurePoint(arch, -1, 2.5);
      const side = (h) =>
        picking.firstStructure(
          [arch],
          base,
          { x, z, h: 1 + h, dx: a - x, dz: b - z, dh: 0, near: 0 },
          1,
        );
      assert.equal(side(-0.05), null, '拱底应能透过，不能封成石墙');
      assert.ok(side(-0.002), '拱券有厚度');
      assert.equal(
        structureTemplate(arch),
        structureTemplate({ ...arch, x: 401, z: 260 }),
        '移动复用同款缓存',
      );
    }
});
test('各款桥在最小高度比例下都不穿入同层水面或低一层的干沟', async () => {
  const { structureTemplate } = await import('../src/renderer/structure-model.js');
  const { bridgeLengths, structureStyles, measuredWidth } =
    await import('../src/core/structures.js');
  for (const style of Object.keys(structureStyles.bridge))
    for (const w of [1, 2]) {
      if (measuredWidth(style) && w !== measuredWidth(style)) continue;
      for (const d of bridgeLengths)
        for (const turn of [0, 1, 2, 3]) {
          const s = { ...sample, kind: 'bridge', style, d, turn, w };
          const mesh = structureTemplate(s);
          let lowest = Infinity;
          for (let j = 0; j < mesh.length; j += 8) {
            const height = mesh[j + 1] * 0.5 + mesh[j + 3];
            lowest = Math.min(lowest, height);
          }
          assert.ok(lowest > -riverDepth * 0.5, [style, w, d, turn, lowest, '同层水面'].join('/'));
          assert.ok(lowest > -0.5, [style, w, d, turn, lowest, '干沟底'].join('/'));
        }
    }
});

test('短跨与长跨石拱桥都保留两端落点，桥下跨水区不下穿水面', async () => {
  const { structureTemplate } = await import('../src/renderer/structure-model.js');
  for (const d of [2, 3, 4, 7, 8, 16, 32]) {
    const s = { ...sample, kind: 'bridge', style: 'stone', d };
    const a = structureTemplate(s);
    for (let j = 0; j < a.length; j += 8) {
      const t = a[j + 2] + 0.5;
      if (t > 0.5 && t < d - 0.5)
        assert.ok(a[j + 3] > -riverDepth * 0.5, '离岸后拱底应留在水面以上');
    }
    const ends = [0.001, d - 0.001].map((t) => {
      const [x, z] = structurePoint(s, 0, t);
      return (
        3 - picking.firstStructure([s], () => 0, { x, z, h: 3, dx: 0, dz: 0, dh: -1, near: 0 }, 1).t
      );
    });
    assert.ok(ends.every((y) => y > 0 && y < 0.07));
  }
});
test('平面图能区分九种款式，同样保留坡道朝上标记和占地外的水面', async () => {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { drawStructure } = await import('../src/renderer/map/structures.js');
  const c = createCanvas(140, 200).getContext('2d');
  const drawings = new Set();
  for (const [kind, style] of [
    ['bridge', 'wood'],
    ['bridge', 'stone'],
    ['ramp', 'wood'],
    ['ramp', 'stone'],
    ['ramp', 'grass'],
    ['ramp', 'fluorite'],
    ['ramp', 'log'],
    ['bridge', 'log'],
    ['bridge', 'teak'],
  ]) {
    c.clearRect(0, 0, 140, 200);
    drawStructure(c, { ...sample, style, kind }, 10, 10, 60);
    const pixel = (x, y) => [...c.getImageData(x, y, 1, 1).data];
    assert.equal(pixel(6, 78)[3], 0);
    assert.equal(pixel(134, 78)[3], 0);
    if (kind === 'ramp') assert.ok(pixel(70, 90)[0] < pixel(90, 136)[0], '保留深色上坡标记');
    const [r, g, b] = pixel(39, 123);
    if (style === 'grass') assert.ok(g > r && g > b);
    if (style === 'stone') assert.ok(Math.abs(r - b) < 45);
    drawings.add(c.canvas.toDataURL());
  }
  assert.equal(drawings.size, 9);
});

function drop(s, u, t, gain) {
  const [x, z] = structurePoint(s, u, t);
  const hit = picking.firstStructure(
    [s],
    () => 0,
    { x, z, h: 8 / gain, dx: 0, dz: 0, dh: -1 / gain, near: 0 },
    gain,
  );
  return hit ? 8 - hit.t : null;
}

test('庭院柚木桥占地与普通桥齐平，实体两端有踏步，宽两格的中段实际抬高半格', async () => {
  const { structureOutline, structureTemplate } =
    await import('../src/renderer/structure-model.js');
  for (const d of [4, 5, 6, 7])
    for (const turn of [0, 1, 2, 3]) {
      const s = { ...sample, kind: 'bridge', style: 'teak', w: 2, d, turn };
      assert.deepEqual(structureOutline(s), structureOutline({ ...s, style: 'wood' }));
      const [w, depth] = dimensions(s);
      const mesh = structureTemplate(s);
      for (let i = 0; i < mesh.length; i += 8) {
        assert.ok(mesh[i] >= 0.5 && mesh[i] <= w + 0.5);
        assert.ok(mesh[i + 2] >= -0.5 && mesh[i + 2] <= depth - 0.5);
      }
      for (const gain of [0.5, 1, 2, 4]) {
        for (const u of [-0.54, 0, 0.54]) {
          const foot = drop(s, u, 0.14, gain);
          assert.ok(foot > 0 && foot < 0.07);
          assert.ok(Math.abs(drop(s, u, d - 0.14, gain) - foot) < 1e-5);
          for (const t of [1.2, d / 2 + 0.16, d - 1.2]) {
            const top = drop(s, u, t, gain);
            assert.ok(
              Math.abs(top - foot - 0.5 * gain) < 1e-5,
              [turn, d, u, t, gain, top].join('/'),
            );
          }
          for (const t of [0.52, d - 0.52]) {
            const step = drop(s, u, t, gain);
            assert.ok(step > foot && step < foot + 0.5 * gain);
          }
        }
        for (const [start, sign] of [
          [0, 1],
          [d, -1],
        ]) {
          const [x, z] = structurePoint(s, 0, start),
            [a, b] = structurePoint(s, 0, start + sign);
          const hit = picking.firstStructure(
            [s],
            () => 0,
            { x, z, h: 0.44, dx: a - x, dz: b - z, dh: 0, near: 0 },
            gain,
          );
          assert.ok(hit && Math.abs(hit.t - 1) < 1e-4, '桥面与两端最后一级台阶之间不能透空');
        }
        // The side fascia meets the underside of the second step.
        for (const t of [0.52, d - 0.52]) {
          const [x, z] = structurePoint(s, -1.1, t),
            [a, b] = structurePoint(s, -0.1, t);
          const hit = picking.firstStructure(
            [s],
            () => 0,
            { x, z, h: 0.11, dx: a - x, dz: b - z, dh: 0, near: 0 },
            gain,
          );
          assert.ok(hit && hit.t < 0.35, '踏步侧面不能透空');
        }
        assert.ok(drop(s, 0.9, d / 2, gain) > 0.5 * gain + 0.4, '护栏随桥面升高');
        assert.equal(drop(s, 1.01, d / 2, gain), null);
      }
    }
});

test('广场半格草皮的五款坡面都在崖口起平，简木板桥是无高栏的窄桥，萤石台阶有独立的青色踏面', async () => {
  const { structureTemplate } = await import('../src/renderer/structure-model.js');
  for (const turn of [0, 1, 2, 3]) {
    for (const [style, w] of [
      ['wood', 2],
      ['log', 1],
      ['stone', 2],
      ['fluorite', 2],
      ['grass', 2],
    ]) {
      const s = { ...sample, turn, x: 425, z: 203, style, w };
      const other = { ...s, [turn % 2 ? 'x' : 'z']: 203.5 };
      assert.equal(structureTemplate(s), structureTemplate(other));
      const mesh = structureTemplate(s);
      if (style === 'fluorite')
        assert.ok(
          mesh.some((r, i) => i % 8 === 5 && mesh[i + 1] > r + 0.22 && mesh[i + 2] > r + 0.18),
        );
      // The bark has a fixed thickness. Compare the two gains to isolate
      // the terrain rise, even at the minimum height exaggeration.
      const rise = (drop(s, 0, 2.05, 4) - drop(s, 0, 2.05, 0.5)) / 3.5;
      assert.ok(rise > 0.7 && rise < 0.95, style + ' 不能提前半格升到坡顶');
      for (const gain of [0.5, 2, 4]) {
        for (const u of [-w * 0.28, 0, w * 0.28]) {
          for (const t of [0.01, 0.5, 1.05, 1.5, 2, 2.48, 2.501, 2.75, 2.99]) {
            const y = drop(s, u, t, gain);
            assert.ok(y > 0 && y < gain + 0.16, [style, turn, gain, t, y]);
            if (t < 0.02) assert.ok(y < 0.12);
            if (t > 2.5) assert.ok(y >= gain, [style, gain, t, y]);
          }
        }
      }
    }
    for (const d of [4, 5, 6, 7]) {
      const s = { ...sample, kind: 'bridge', style: 'log', w: 1, d, turn };
      const mesh = structureTemplate(s);
      assert.ok(mesh.every((v, i) => i % 8 !== 3 || (v > -0.2 && v < 0.48)));
      for (let i = 0; i < d * 8; i++) assert.ok(drop(s, 0, (i + 0.5) / 8, 2) > 0);
      assert.ok(drop(s, 0, d / 2, 2) < 0.18);
      for (const t of [0.1, 0.43, d - 0.43, d - 0.1])
        assert.ok(drop(s, 0, t, 2) < 0.035, '半格桥头不铺圆木');
      for (let n = 0; n < (d - 1) * 3; n++) {
        const t = 0.5 + n / 3;
        assert.ok(drop(s, 0, t + 1 / 6, 2) > 0.09, '每个净跨格三根圆木');
        assert.ok(drop(s, 0, t, 2) < 0.04, '相邻圆木间的接缝');
      }
    }
  }
});

test('悬停轮廓贴合水平桥位、各级台阶和坡顶半格搭接，四向旋转不偏移', async () => {
  const { structureOutline } = await import('../src/renderer/structure-model.js');
  for (const turn of [0, 1, 2, 3]) {
    for (const style of ['log', 'grass', 'stone', 'fluorite', 'wood']) {
      const run = 2.5;
      const s = { ...sample, x: 400, z: 210, turn, style };
      const outline = structureOutline(s);
      for (const side of [-1, 1]) {
        const check = (t, h) =>
          assert.ok(
            outline.some(([x, z, y]) => {
              const [a, b] = structurePoint(s, side, t);
              return Math.abs(x - a) + Math.abs(z - b) + Math.abs(h - y) < 1e-6;
            }),
            style + ' ' + turn + ' ' + run + ' ' + t,
          );
        check(0, 0);
        if (style === 'stone' || style === 'fluorite') {
          const steps = style === 'stone' ? 8 : 6;
          check(run / 2 - run / (2 * steps), 0.5);
          check(run / 2 + run / (2 * steps), 0.5);
        } else check(run / 2, 0.5);
        check(run, 1);
        check(3, 1);
      }
      if (['stone', 'fluorite'].includes(style))
        assert.ok(
          outline.some(
            ([x, z, h], i) =>
              i && outline[i - 1][0] === x && outline[i - 1][1] === z && outline[i - 1][2] !== h,
          ),
        );
    }
    for (const style of ['stone', 'wood', 'log', 'teak']) {
      const b = { ...sample, kind: 'bridge', style, turn, d: 5 };
      const outline = structureOutline(b);
      assert.equal(outline.length, 4);
      assert.deepEqual(outline, structureOutline({ ...b, style: 'wood' }));
      assert.ok(
        outline.every(
          ([, , rise, lift]) => rise === 0 && lift === outline[0][3] && lift > 0 && lift < 0.15,
        ),
      );
    }
  }
});
