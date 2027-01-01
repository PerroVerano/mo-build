import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projection, fitScale, terrainHit } from '../src/renderer/preview/projection.js';
import { clipPolygon, inFront } from '../src/renderer/overlay.js';
import { firstItem, itemBounds } from '../src/renderer/preview/items.js';
import { cellAt } from '../src/core/grid.js';

const rad = Math.PI / 180;
function view(perspective, pitch = 48, yaw = 0) {
  return {
    W: 960,
    H: 720,
    gain: 2,
    perspective,
    cam: { x: 403, z: 218, h: 2, a: yaw * rad, p: pitch * rad, s: 24 },
  };
}
function close(a, b) {
  assert.ok(Math.abs(a - b) < 1e-7, a + ' ≠ ' + b);
}

test('正交保持原比例，透视近大远小，画面中心和焦点处比例相同', () => {
  for (const perspective of [false, true]) {
    const { project } = projection(view(perspective));
    const width = (z) => project(404, z, 2)[0] - project(403, z, 2)[0];
    close(width(218), 24);
    close(project(403, 218, 2)[0], 480);
    close(project(403, 218, 2)[1], 360);
    if (perspective) {
      assert.ok(width(208) > 24 && width(228) < 24);
      close(1 / width(208) + 1 / width(228), 2 / 24);
    } else {
      close(width(208), 24);
      close(width(228), 24);
      close(
        project(404, 228, 3, 1)[1],
        360 - 24 * (10 * Math.sin(48 * rad) + 3 * Math.cos(48 * rad)),
      );
    }
  }
});

test('俯视、斜视和不同比例下，标注、半格物品和山顶的投影都能反算回原位置', () => {
  for (const perspective of [false, true])
    for (const p of [12, 48, 90])
      for (const a of [-51, 0, 134])
        for (const gain of [0.5, 2, 4]) {
          const { project, plane } = projection({ ...view(perspective, p, a), gain });
          for (const [x, z, h, offset] of [
            [402.25, 221.75, 0, 0],
            [403.5, 216, 2, 1.52],
            [406, 220, 7, 0],
          ]) {
            const [u, v] = project(x, z, h, offset);
            const [i, j] = plane(u, v, h + offset / gain);
            close(x, i);
            close(z, j);
          }
        }
});

test('透视取景能容纳近侧边缘和山顶，正交取景沿用原公式', () => {
  const box = { width: 194, depth: 179, low: 0, high: 7 };
  for (const [W, H] of [
    [960, 720],
    [280, 560],
    [1680, 420],
  ]) {
    for (const a of [0, -14, 60, 135]) {
      const v = { ...view(true, 48, a), W, H };
      v.cam.s = fitScale(v, box);
      const { project } = projection(v);
      for (const x of [-97, 97])
        for (const z of [-89.5, 89.5])
          for (const h of [0, 7]) {
            const point = project(v.cam.x + x, v.cam.z + z, h);
            assert.ok(inFront(point));
            assert.ok(point[0] >= 17.99 && point[0] <= W - 17.99);
            assert.ok(point[1] >= 29.99 && point[1] <= H - 29.99);
          }
    }
  }
  close(
    fitScale(view(false), box),
    Math.min(924 / 198, 660 / (179 * Math.sin(48 * rad) + 24 * Math.cos(48 * rad) + 3)),
  );
});

test('低角度的天空和镜头背后没有地面落点，跨近裁面的轮廓会被裁开', () => {
  const camera = projection(view(true, 12));
  assert.equal(camera.plane(480, 0, 0), null);
  assert.equal(
    terrainHit(camera.ray(480, 0), () => ({ h: [0] })),
    null,
  );
  const front = camera.project(403, 218, 2);
  const behind = camera.project(403, 120, 2);
  assert.ok(!inFront(behind));
  assert.deepEqual(clipPolygon([behind, behind, behind]), []);
  const pts = clipPolygon([behind, front, camera.project(404, 218, 2)]);
  assert.equal(pts.length, 4);
  assert.ok(pts.every((pt) => inFront(pt) && pt.every(Number.isFinite)));
});

test('低视角下平行于地面的射线与朝上的射线仍能击中高处的崖壁', () => {
  const v = view(true, 12);
  v.cam.h = 0;
  const camera = projection(v);
  const eyeHeight = Math.sin(v.cam.p) / (camera.inverseDistance * v.gain);
  for (const level of [eyeHeight, eyeHeight + 1]) {
    const [u, v] = camera.project(403.7, 228, level);
    assert.equal(camera.plane(u, v, 0), null);
    let calls = 0;
    const point = terrainHit(camera.ray(u, v), (x, z) => {
      calls++;
      return { h: [z >= 228 ? 6 : 0] };
    });
    close(point.x, 403.7);
    assert.ok(point.z >= 228 && point.z < 228.001);
    assert.ok(calls < 100);
  }
});

test('模型拾取按射线交点排序，前后重叠的家具和镜头背后的物品不误选', () => {
  const lamp = { id: 'lamp', x: 402, z: 218, w: 1, d: 1, turn: 0 };
  const house = { id: 'house', x: 399.5, z: 219, w: 6, d: 5, turn: 0 };
  const hidden = { ...lamp, z: 150 };
  const level = () => 2;
  for (const perspective of [false, true]) {
    const { project, ray } = projection(view(perspective, 12));
    const [u, v] = project(403, 218, 2, 1.8);
    const r = ray(u, v);
    assert.equal(firstItem([house, lamp], level, r, 2)?.itemIndex, 1);
    assert.equal(firstItem([lamp, house], level, r, 2)?.itemIndex, 0);
    const [left, top, right, bottom] = itemBounds(lamp, 2, project);
    assert.ok(left < u && right > u && top < v && bottom > v);
    if (perspective) {
      const [a, , b] = itemBounds(hidden, 2, project);
      assert.ok(a > b);
      assert.equal(firstItem([hidden], level, r, 2), null);
    }
  }
});

test('从接近正上方擦过格线时，仍在首次撞到陡壁处命中', () => {
  const ray = { x: 403.1, z: 226.997, h: 7, dx: -0.038, dz: 0.006, dh: -1, near: -Infinity };
  const hit = terrainHit(ray, (x, z) => (cellAt(x, z).z === 227 ? { h: [7] } : null));
  assert.ok(Math.abs(hit.t - 0.5) < 1e-6);
  assert.equal(cellAt(hit.x, hit.z).z, 227);
});

test('两种投影从前到后拾取首个可见台面，保留地板格内的精确位置', () => {
  const sample = (x, z) => ({ h: [z >= 215 && z < 216 ? 4 : 0] });
  for (const perspective of [false, true]) {
    const { project, ray } = projection(view(perspective, 38));
    for (const [x, z, h] of [
      [403.125, 215.375, 4],
      [401.75, 230.875, 0],
    ]) {
      const [u, v] = project(x, z, h);
      const picked = terrainHit(ray(u, v), sample);
      close(picked.x, x);
      close(picked.z, z);
      assert.equal(picked.cell.h[0], h);
    }
    const [u, v] = project(403.5, 215, 2);
    const wall = terrainHit(ray(u, v), sample);
    assert.equal(wall.cell.h[0], 4);
    assert.ok(wall.z >= 215 && wall.z < 216);
  }
});
