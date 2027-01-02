import { address, axes } from '../../core/builder/geometry.js';
import { rangeUnits } from '../../core/builder/sequence.js';
import { control } from '../controls.js';

export const brushSize = (width) => width + '×' + width;

// All three use the same checklist. Reading a planning note doesn't mean
// the player placed anything in the game.
export function stepLabels(step) {
  if (step.kind === 'zone')
    return { status: '已读', advance: '跳过提示', mark: '跳过此处', undo: '取消已读', unit: '处' };
  if (['estimate', 'wet', 'underlay', 'fall'].includes(step.kind))
    return {
      status: '已核对',
      advance: '已核对，继续',
      mark: '核对此处',
      undo: '取消核对',
      unit: '处',
    };
  const unit = step.items ? '处' : step.rects[0].sweep ? '笔' : '段';
  return { status: '已完成', mark: '完成此' + unit, undo: '取消此' + unit, unit };
}

function brushRange(guide, { width, from, to }) {
  const label = brushSize(width) + ' 笔刷 · ';
  if (from.x === to.x && from.z === to.z) return label + '点 ' + address(guide, from);
  const [x1, z1] = axes(guide, from);
  const [x2, z2] = axes(guide, to);
  const axis = (p, q) => (p === q ? p : p + ' → ' + q);
  return label + axis(x1, x2) + '　' + axis(z1, z2);
}

export function rangeLabel(guide, step, n) {
  const r = step.rects[n];
  if (r.sweep) return brushRange(guide, r.sweep);
  const where = address(guide, step.items ? { x: r.x, z: r.z - r.d + 1 } : r);
  const prefix = step.fall
    ? n
      ? '落点 '
      : '瀑布口 '
    : step.items && (r.w !== 1 || r.d !== 1)
      ? '左下 '
      : '';
  const size = !step.items && r.w * r.d > 1 ? ' · ' + r.w + ' × ' + r.d : '';
  return prefix + where + size;
}

export const numberedStep = (guide, step) =>
  !!step && guide.mode !== 'learn' && !!(step.items || step.rects[0].sweep);

export function attachRanges({ document, $, window }, chart, go, togglePiece) {
  const list = $('buildRanges'),
    left = $('buildPrevRange'),
    right = $('buildNextRange'),
    piece = $('buildPiece');
  let numbered = false,
    selected = -1;
  function refresh() {
    if (numbered) {
      left.hidden = right.hidden = list.children.length < 2;
      left.disabled = selected <= 0;
      right.disabled = selected + 1 >= list.children.length;
      return;
    }
    // Measure the stable outer strip. Revealing paging controls narrows
    // the scrollport, so observing the list itself would trigger a loop.
    const overflow = list.scrollWidth > list.parentElement.clientWidth + 1;
    left.hidden = right.hidden = !overflow;
    left.disabled = list.scrollLeft < 1;
    right.disabled = list.scrollLeft + list.clientWidth >= list.scrollWidth - 1;
  }
  function scroll(direction) {
    if (numbered) list.children[selected + direction]?.click();
    else list.scrollLeft += direction * Math.max(100, list.clientWidth - 60);
  }
  left.onclick = () => scroll(-1);
  right.onclick = () => scroll(1);
  list.onscroll = refresh;
  new window.ResizeObserver(refresh).observe(list.parentElement);

  return function ranges(guide, step, groups, progress, index) {
    list.replaceChildren();
    selected = -1;
    numbered = numberedStep(guide, step);
    left.hidden = right.hidden = true;
    const pieces = rangeUnits(step);
    const labels = step && stepLabels(step);
    const legend = $('buildLegend'),
      caption = legend.textContent;
    piece.hidden = true;
    piece.onclick = null;
    function showAction() {
      if (!pieces[selected]) return;
      const checked = progress.covered(pieces[selected]);
      piece.hidden = false;
      piece.textContent = checked ? labels.undo : labels.mark;
      piece.title =
        '第 ' +
        (selected + 1) +
        ' ' +
        labels.unit +
        ' · ' +
        (checked
          ? '撤销' + labels.status + '状态'
          : '仅将此' + labels.unit + '标为' + labels.status);
      piece.setAttribute('aria-pressed', String(checked));
      piece.onclick = () => togglePiece(pieces[selected]);
      if (!progress.done.has(index)) $('buildDone').textContent = labels.advance || '完成整步';
    }
    function locate(label, r, reason) {
      const n = list.children.length;
      const button = control(
        document,
        null,
        reason || '定位 ' + (numbered ? '第 ' + (n + 1) + ' ' + labels.unit + '，' : '') + label,
        () => {
          list.children[selected]?.setAttribute('aria-pressed', 'false');
          selected = n;
          button.setAttribute('aria-pressed', 'true');
          if (reason) $('buildDetail').textContent = reason;
          showAction();
          button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          chart.fit(r);
          refresh();
        },
        label,
      );
      if (numbered) button.dataset.number = n + 1;
      list.append(button);
    }
    if (guide.issues.length) {
      for (const issue of guide.issues) {
        const rect = { x: issue.x, z: issue.z, w: 1, d: 1 };
        locate(address(guide, rect), rect, issue.message);
      }
    } else if (!step) {
      for (const { phase, indices } of groups) {
        list.append(
          control(
            document,
            null,
            phase,
            () => go(indices[0]),
            phase + ' ' + indices.length + ' 步',
          ),
        );
      }
    } else step.rects.forEach((r, n) => locate(rangeLabel(guide, step, n), r));
    list.scrollLeft = 0;
    refresh();
    // Keep the current numbers stable while ticking locations. Returning
    // to this step later will use a new list of just the remaining work.
    return () => {
      if (!pieces.length) return;
      const completed = [];
      for (const [n, units] of pieces.entries()) {
        const checked = progress.covered(units);
        const b = list.children[n];
        b.classList.toggle('built', checked);
        b.setAttribute('aria-label', b.title + (checked ? '，' + labels.status : ''));
        if (checked) completed.push(n);
      }
      legend.classList.toggle('metric', !!completed.length);
      legend.textContent = completed.length
        ? labels.status + ' ' + completed.length + ' / ' + pieces.length + ' ' + labels.unit
        : caption;
      chart.completed(completed);
      showAction();
    };
  };
}
