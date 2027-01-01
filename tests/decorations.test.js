import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { drawFloor } from '../src/renderer/map/decorations.js';
import { page } from '../scripts/paths.js';
import { readMap } from '../src/core/project.js';
import { idx, fresh } from '../src/core/island.js';

const html = readFileSync(page, 'utf8');

test('地板出图时星形印花的五个角都有粉色填充', () => {
  const ctx = createCanvas(100, 100).getContext('2d');
  const plan = fresh();
  plan.stamp[idx(385, 253)] = 7;
  drawFloor(
    ctx,
    plan,
    readMap(html).shapes,
    false,
    100,
    () => 0,
    () => 0,
    [385, 385, 253, 253],
  );
  for (let i = 0; i < 5; i++) {
    const angle = (2 * Math.PI * i) / 5;
    const { data } = ctx.getImageData(50 + 26 * Math.sin(angle), 50 - 26 * Math.cos(angle), 1, 1);
    assert.deepEqual([...data], [249, 82, 138, 255]);
  }
});
