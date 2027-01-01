export function selectionBounds(items, size, axis) {
  let x = Infinity,
    z = Infinity,
    right = -Infinity,
    north = -Infinity;
  for (const item of items) {
    const [w, d] = size(item);
    x = Math.min(x, item.x);
    z = Math.min(z, item[axis]);
    right = Math.max(right, item.x + w);
    north = Math.max(north, item[axis] + d);
  }
  return { x, [axis]: z, w: right - x, d: north - z };
}

// Both lattices grow north from the lower-left corner. Round centre
// offsets towards zero on each turn so even a mixed-size arrangement
// returns to exactly its original anchors after four quarter turns.
export function transformSelection(items, size, axis, step, dx, dz, turn) {
  const box = selectionBounds(items, size, axis);
  const q = ((turn % 4) + 4) % 4;
  const shift = q % 2 ? Math.trunc((box.w - box.d) / (2 * step)) * step : 0;
  return items.map((item) => {
    const [w, d] = size(item);
    const u = item.x - box.x,
      v = item[axis] - box[axis];
    const east = box.w - w - u,
      north = box.d - d - v;
    const [a, b] = [
      [u, v],
      [v, east],
      [east, north],
      [north, u],
    ][q];
    return {
      ...item,
      x: box.x + dx + shift + a,
      [axis]: box[axis] + dz - shift + b,
      turn: (item.turn + q) % 4,
    };
  });
}
