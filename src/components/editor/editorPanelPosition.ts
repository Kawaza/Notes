/** Keep floating panels inside the visible editor and off the caret line. */

export type AnchorBox = { top: number; bottom: number; left: number; right: number };

export type PanelPlacement = {
  top: number;
  left: number;
  maxHeight: number;
  maxWidth: number;
  placement: 'above' | 'below';
};

function visibleFrame() {
  const vv = window.visualViewport;
  const top = vv?.offsetTop ?? 0;
  const left = vv?.offsetLeft ?? 0;
  const width = vv?.width ?? window.innerWidth;
  const height = vv?.height ?? window.innerHeight;
  return { top, left, right: left + width, bottom: top + height };
}

/** Visible editor canvas, clipped to the on-screen viewport (including the mobile keyboard). */
export function getEditorBounds(): DOMRect | null {
  const shell =
    document.querySelector('.mobile-editor-scroll') ??
    document.querySelector('.editor-shell');
  return shell?.getBoundingClientRect() ?? null;
}

export function editorCanvasBounds(anchor?: AnchorBox): { top: number; left: number; right: number; bottom: number } {
  const pad = 8;
  const view = visibleFrame();
  const frame = {
    top: view.top + pad,
    left: view.left + pad,
    right: view.right - pad,
    bottom: view.bottom - pad,
  };
  const editor = getEditorBounds();
  const anchorInEditor =
    !!anchor &&
    !!editor &&
    anchor.bottom > editor.top &&
    anchor.top < editor.bottom &&
    anchor.right > editor.left &&
    anchor.left < editor.right;
  const top = anchorInEditor ? Math.max(frame.top, editor.top + pad) : frame.top;
  const left = anchorInEditor ? Math.max(frame.left, editor.left + pad) : frame.left;
  const right = anchorInEditor ? Math.min(frame.right, editor.right - pad) : frame.right;
  const bottom = anchorInEditor ? Math.min(frame.bottom, editor.bottom - pad) : frame.bottom;
  if (right - left < 48 || bottom - top < 48) return frame;
  return { top, left, right, bottom };
}

function prefersAboveCaret(): boolean {
  return window.matchMedia('(max-width: 767px), (pointer: coarse)').matches;
}

/**
 * Put a panel above or below an anchor without covering it and without leaving the editor.
 * Phones prefer above the caret so the line being typed stays visible.
 */
export function placeBesideAnchor(
  anchor: AnchorBox,
  panelWidth: number,
  panelHeight: number,
): PanelPlacement {
  const bounds = editorCanvasBounds(anchor);
  const gap = 6;
  const spaceAbove = Math.max(0, anchor.top - gap - bounds.top);
  const spaceBelow = Math.max(0, bounds.bottom - (anchor.bottom + gap));
  const canvasW = Math.max(0, bounds.right - bounds.left);
  const canvasH = Math.max(0, bounds.bottom - bounds.top);

  let placement: 'above' | 'below';
  if (prefersAboveCaret() && spaceAbove >= 120) {
    placement = 'above';
  } else if (spaceBelow >= spaceAbove) {
    placement = 'below';
  } else {
    placement = 'above';
  }

  const chosen = placement === 'above' ? spaceAbove : spaceBelow;
  const other = placement === 'above' ? spaceBelow : spaceAbove;
  if (chosen < 96 && other > chosen) {
    placement = placement === 'above' ? 'below' : 'above';
  }

  const room = Math.max(0, placement === 'above' ? spaceAbove : spaceBelow);
  const maxHeight = Math.min(Math.max(panelHeight, 0), canvasH, room > 0 ? room : canvasH);
  const maxWidth = Math.min(Math.max(panelWidth, 0), canvasW);

  let top = placement === 'above' ? anchor.top - gap - maxHeight : anchor.bottom + gap;
  const minTop = bounds.top;
  const maxTop = Math.max(bounds.top, bounds.bottom - maxHeight);
  top = Math.min(Math.max(top, minTop), maxTop);

  if (placement === 'above' && top + maxHeight > anchor.top - gap && spaceAbove > 0) {
    top = Math.max(bounds.top, anchor.top - gap - maxHeight);
  }
  if (placement === 'below' && top < anchor.bottom + gap && spaceBelow > 0) {
    top = anchor.bottom + gap;
  }
  if (top + maxHeight > bounds.bottom) top = Math.max(bounds.top, bounds.bottom - maxHeight);
  if (top < bounds.top) top = bounds.top;

  const fitted = Math.min(maxHeight, Math.max(0, bounds.bottom - top));

  let left = anchor.left;
  const minLeft = bounds.left;
  const maxLeft = Math.max(bounds.left, bounds.right - maxWidth);
  left = Math.min(Math.max(left, minLeft), maxLeft);

  return { top, left, maxHeight: fitted, maxWidth, placement };
}

export function clampPanelToEditor(
  anchorRect: DOMRect,
  panelWidth: number,
  panelHeight: number,
  _preferAbove = true,
): { top: number; left: number } {
  const placed = placeBesideAnchor(
    {
      top: anchorRect.top,
      bottom: anchorRect.bottom,
      left: anchorRect.left,
      right: anchorRect.right,
    },
    panelWidth,
    panelHeight,
  );
  return { top: placed.top, left: placed.left };
}
