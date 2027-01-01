import { planWithout } from '../../core/project.js';
import { layerOf } from '../../core/layers.js';

// Reuse the workspace's read-only comparison mode. It already owns the sheet
// used by the map, the WebGL view and PNG export, and blocks all edit paths.
export function layerPreview(editor, render, tree) {
  const { state, document, $, island, flash, projects } = editor;
  function display(hidden, at = null) {
    if (state.drag || state.preview?.busy() || (projects.blocked() && !state.review?.layers))
      return;
    const { stack } = state.board;
    if (!hidden.size && at === null) return exitPreview();
    const omit = new Set(
      stack.steps
        .filter((step, i) => (at !== null ? i >= at : hidden.has(step.layer)))
        .map((s) => s.id),
    );
    let plan;
    try {
      plan = planWithout(island, state.board, omit, $('original').checked);
    } catch (error) {
      flash('无法预览。' + error.message);
      return;
    }
    $('msg').hidden = true;
    const previousLayer = state.review?.previousLayer ?? state.layer;
    if (!state.review) {
      editor.dockSections?.reveal('layers');
      editor.placement.reset();
      if (state.in3D) state.preview.edit(false);
    }
    // Following playback can open a folded group or reveal older steps.
    // Keep those tree changes local to the preview.
    const expanded = state.review?.layers?.expanded ?? new Set(tree.expanded);
    const limits = state.review?.layers?.limits ?? new Map(tree.limits);
    state.review = { layers: { hidden, at, expanded, limits }, previousLayer, plan, after: true };
    state.layer = 0;
    state.hover = state.measure = null;
    document.body.classList.add('reviewing', 'layer-preview');
    $('layerPreviewBar').hidden = false;
    $('base3').disabled = true;
    $('drawer').classList.remove('open');
    $('timelineArrows').hidden = at === null;
    $('earlierStep').disabled = at === 0;
    $('laterStep').disabled = at === stack.steps.length;
    $('layerPreviewName').lastChild.textContent = at === null ? '图层预览' : '步骤回看';
    const visible = stack.layers.filter((l) => !hidden.has(l.id));
    const step = stack.steps[at - 1];
    const summary =
      at !== null
        ? at +
          ' / ' +
          stack.steps.length +
          '　' +
          (step ? layerOf(stack, step.layer).name + ' · ' + step.title : '编辑前')
        : visible.length === 1
          ? '只看「' + visible[0].name + '」'
          : hidden.size === 1
            ? '已隐藏「' + layerOf(stack, [...hidden][0]).name + '」'
            : '已隐藏 ' + hidden.size + ' 个图层';
    $('layerPreviewInfo').textContent = $('layerPreviewInfo').title = summary;
    render(true, step);
    editor.resize();
    if (state.in3D) state.preview.sync(false);
    editor.refresh();
  }
  function eye(id, solo = false) {
    const hidden = new Set(state.review?.layers?.hidden);
    if (solo) {
      const other = state.board.stack.layers.filter((l) => l.id !== id).map((l) => l.id);
      if (hidden.size === other.length && !hidden.has(id)) return exitPreview();
      return display(new Set(other));
    }
    if (hidden.has(id)) hidden.delete(id);
    else hidden.add(id);
    display(hidden);
  }
  function timeline(n) {
    display(new Set(), Math.max(0, Math.min(n, state.board.stack.steps.length)));
  }
  function exitPreview() {
    if (!state.review?.layers || state.drag || state.preview?.busy()) return;
    state.layer = state.review.previousLayer;
    state.review = null;
    state.hover = null;
    $('msg').hidden = true;
    $('base3').disabled = false;
    $('layerPreviewBar').hidden = true;
    document.body.classList.remove('layer-preview', 'reviewing');
    render(true);
    editor.resize();
    editor.tools();
    if (state.in3D) state.preview.sync(false);
    editor.refresh();
  }
  $('exitLayerPreview').onclick = exitPreview;
  $('earlierStep').onclick = () => timeline(state.review.layers.at - 1);
  $('laterStep').onclick = () => timeline(state.review.layers.at + 1);
  return { eye, timeline, exitPreview };
}
