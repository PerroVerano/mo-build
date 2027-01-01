// Resolve the pointer once, before any hit test can grab an object or start a stroke.
export function pointerTool(e, right, state) {
  if (right) return 'pan';
  if (e.button === 1 || (e.button === 0 && e.altKey)) return 'orbit';
  if (e.button !== 0 || state.space) return 'pan';
  if (state.draft) return 'part';
  if (e.shiftKey && (state.orbit || (state.mode !== 'items' && state.action !== 'move')))
    return 'pan';
  return state.orbit ? 'orbit' : 'paint';
}

// Dragging the compass uses the same axes and sensitivity as the canvas.
// A click still points +Z up, including keyboard activation after a drag.
export function attachCompass(dial, blocked, turn, reset) {
  let drag, moved;
  dial.onpointerdown = (e) => {
    if (e.button !== 0 || drag || blocked()) return;
    dial.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    moved = false;
  };
  function move(e) {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if ((!moved && Math.hypot(dx, dy) < 4) || !(dx || dy)) return;
    moved = true;
    dial.classList.toggle('turning', true);
    turn(dx, dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
  }
  function cancel() {
    if (!drag) return;
    drag = null;
    dial.classList.remove('turning');
  }
  dial.onpointermove = move;
  dial.onpointerup = (e) => {
    if (drag?.id !== e.pointerId) return;
    move(e);
    cancel();
  };
  dial.onpointercancel = dial.onlostpointercapture = (e) => {
    if (drag?.id === e.pointerId) cancel();
  };
  dial.onclick = (e) => {
    if (!blocked() && (!moved || !e?.detail)) reset();
  };
  return { active: () => !!drag, cancel };
}
