// The map and WebGL use the north-west corner of the physical terrain cell,
// independent of the active tool's half-cell floor offset.
export const markColors = ['', '#2458a6', '#b64b0b'];
export const markZoom = 10;

export function drawHeightMark(c, mark, x, y, size) {
  const r = Math.min(3, size * 0.085);
  c.beginPath();
  if (mark === 1) c.arc(x, y, r, 0, Math.PI * 2);
  else {
    const d = 1.28 * r;
    c.moveTo(x, y - d);
    c.lineTo(x + d, y);
    c.lineTo(x, y + d);
    c.lineTo(x - d, y);
    c.closePath();
  }
  c.lineWidth = Math.min(1.8, size * 0.065);
  c.strokeStyle = '#ffffffdf';
  c.stroke();
  c.fillStyle = markColors[mark];
  c.fill();
}
