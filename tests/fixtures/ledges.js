// Synthetic local contours in twelfths of a tile. Each row is [summit, foot] on
// one surface, in the outward frame of the tested corner. No world coordinates.
export const ledges = {
  leftEnd: [
    [[[-21, 22], [2, 1], [2, -4]], [[-14, 24], [9, 4]]],
    [[[-22, 22], [1, 1], [1, -4]], [[-13, 24], [10, 4]]],
  ],
  rightPair: [
    [[[-2, 4], [3, 0], [3, -2]], [[4, 8], [10, 3]]],
    [[[-3, 4], [2, 0], [2, -2]], [[4, 9], [5, 8], [11, 3]]],
  ],
  middleArc: [
    [[[-4, 4], [2, 2], [2, -2]], [[5, 9], [9, 4]]],
    [[[-3, 1], [1, 1], [6, -6]], [[5, 10], [10, 4]]],
  ],
  endArc: [
    [[[-2, 3], [2, 2], [3, -2]], [[5, 9], [9, 3]]],
    [[[-4, 5], [0, 2], [17, -17]], [[5, 10], [12, 0]]],
  ],
  obstructedArc: [
    [[[-4, 4], [2, 2], [2, -2]], [[5, 9], [9, 5]]],
    [[[-3, 1], [1, 1], [6, -6]], [[5, 10], [10, 5]]],
  ],
  straightWall: [
    [[[-5, 3], [0, 3], [5, -4]], [[-12, 10], [4, 10], [12, 0]]],
    [[[-5, 2], [0, 2], [4, -4]], [[-12, 11], [4, 11], [12, 1]]],
  ],
  // Perpendicular walls with the same turns on both surfaces. One
  // straight edge joins them, reflected from the measured south ledge.
  pairedWalls: [
    [[[-8, 2], [2, 2], [2, -8]], [[-12, 9], [5, 9], [9, 4], [9, -12]]],
    [[[-8, 1], [1, 1], [1, -8]], [[-12, 10], [5, 10], [10, 4], [10, -12]]],
  ],
};
