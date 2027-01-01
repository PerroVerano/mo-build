export function gardenProposal(reply) {
  return {
    ...reply,
    title: '西北水庭 · 蔷薇回廊',
    ops: [
      { rect: [363, 239, 40, 32], ground: 'lawn', height: 1 },
      { ellipse: [364, 240, 38, 30], ground: 'road' },
      // The four quarters touching the bank cannot carry road tiles.
      ...[
        [365, 242],
        [365, 243],
        [366, 243],
      ].map(([x, z]) => ({ ellipse: [x, z, 34, 26], ground: 'lawn' })),
      { ellipse: [366, 242, 34, 26], ground: 'water' },
      { ellipse: [371, 246, 24, 18], ground: 'garden' },
      { ellipse: [373, 248, 20, 14], ground: 'lawn' },
      { rect: [376, 250, 14, 10], ground: 'plaza', height: 2 },
      {
        path: [
          [382, 237],
          [382, 271],
        ],
        ground: 'road',
        width: 2,
      },
      {
        path: [
          [361, 254],
          [403, 254],
        ],
        ground: 'road',
        width: 2,
      },
      ...[
        [382, 242, 2, 5],
        [382, 264, 2, 5],
        [365, 254, 6, 2],
        [394, 254, 6, 2],
        [382, 249, 2, 2],
        [382, 259, 2, 2],
        [375, 254, 2, 2],
        [389, 254, 2, 2],
      ].map((rect) => ({ rect, ground: 'bridge' })),
      ...[
        [382, 237, 2, 3],
        [382, 271, 2, 2],
        [361, 254, 2, 2],
        [402, 254, 3, 2],
      ].map((rect) => ({ rect, ground: 'bridge', height: 1 })),
      { rect: [379, 252, 7, 7], ground: 'plaza' },
      { ellipse: [380, 252, 6, 6], ground: 'water' },
      ...[
        [364, 240],
        [398, 240],
        [364, 266],
        [398, 266],
      ].map(([x, z]) => ({ rect: [x, z, 4, 4], ground: 'forest', height: 2 })),
      { label: [382, 255], text: '蔷薇水庭' },
    ],
  };
}
