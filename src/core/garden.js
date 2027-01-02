// Clear the half-tile rim on the lower terrace before laying a zone.
// Keep the outer rim inside the design's 40 × 32 terrain rectangle.
function terrace(x, z, w, d, height, ground) {
  const left = Math.max(363, x - 1),
    top = Math.min(270, z + d);
  return [
    { rect: [left, z, x + w - left, top - z + 1], ground: 'blank' },
    { rect: [x, z, w, d], height },
    { rect: [x, z + 1, w - 1, d - 1], ground },
  ];
}

export function gardenProposal(reply) {
  return {
    ...reply,
    title: '西北水庭 · 蔷薇回廊',
    ops: [
      ...terrace(363, 239, 40, 32, 1, 'lawn'),
      // A centred 40 × 32 terrace supports 39 × 31 whole floor tiles.
      // The water ellipse below is on the terrain grid, half a tile away.
      { ellipse: [363, 240, 39, 31], ground: 'road' },
      // The four quarters touching the bank cannot carry road tiles.
      ...[
        [365, 242],
        [365, 243],
        [366, 243],
      ].map(([x, z]) => ({ ellipse: [x, z, 34, 26], ground: 'lawn' })),
      { ellipse: [366, 242, 34, 26], ground: 'water' },
      { ellipse: [371, 246, 24, 18], ground: 'garden' },
      { ellipse: [373, 248, 20, 14], ground: 'lawn' },
      ...terrace(376, 250, 14, 10, 2, 'plaza'),
      // The four approaches are explicitly at ground level even when the
      // reference terrain is enabled. Only lay roads on dry, level supports.
      ...[
        [382, 237, 3, 3],
        [382, 270, 3, 3],
        [361, 253, 3, 3],
        [402, 253, 3, 3],
      ].map((rect) => ({ rect, height: 0 })),
      // Set back each gate by one support row. Clear only the floor
      // tiles straddling that row, leaving a continuous inner walk.
      ...[
        [381, 240, 4, 1],
        [381, 270, 4, 1],
        [363, 253, 1, 4],
        [401, 253, 1, 4],
      ].map((rect) => ({ rect, ground: 'blank' })),
      ...[
        [382, 247, 2, 2],
        [382, 251, 2, 1],
        [382, 261, 2, 3],
        [371, 254, 4, 2],
        [377, 254, 2, 2],
        [386, 254, 3, 2],
        [391, 254, 3, 2],
      ].map((rect) => ({ rect, ground: 'road' })),
      ...[
        [382, 242, 5, 0],
        [382, 264, 5, 0],
        [365, 254, 6, 1],
        [394, 254, 6, 1],
      ].map(([x, z, d, turn]) => ({
        structure: { kind: 'bridge', style: 'wood', x, z, w: 2, d, turn },
      })),
      ...[
        [382, 238, 0],
        [382, 248, 0],
        [382, 270, 2],
        [382, 260, 2],
        [361, 254, 1],
        [373, 254, 1],
        [401, 254, 3],
        [389, 254, 3],
      ].map(([x, z, turn]) => ({
        structure: { kind: 'ramp', style: 'wood', x, z, w: 2, d: 3, turn },
      })),
      { rect: [379, 252, 7, 7], ground: 'plaza' },
      { ellipse: [380, 252, 6, 6], ground: 'water' },
      ...[
        [363, 239],
        [398, 239],
        [363, 266],
        [398, 266],
      ].flatMap(([x, z]) => terrace(x, z, 5, 5, 2, 'forest')),
      { label: [382, 255], text: '蔷薇水庭' },
    ],
  };
}
