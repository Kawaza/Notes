/** Keep floating panels inside the note editor scroll area. */
export function getEditorBounds(): DOMRect | null {
  const shell =
    document.querySelector('.editor-shell .ProseMirror')?.parentElement ??
    document.querySelector('.editor-shell');
  return shell?.getBoundingClientRect() ?? null;
}

export function clampPanelToEditor(
  anchorRect: DOMRect,
  panelWidth: number,
  panelHeight: number,
  preferAbove = true,
): { top: number; left: number } {
  const pad = 10;
  const editor = getEditorBounds();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const bound = editor ?? new DOMRect(pad, pad, vw - pad * 2, vh - pad * 2);

  let top = preferAbove ? anchorRect.top - panelHeight - 6 : anchorRect.bottom + 6;
  if (top < bound.top + pad) {
    top = anchorRect.bottom + 6;
  }
  if (top + panelHeight > bound.bottom - pad) {
    top = Math.max(bound.top + pad, bound.bottom - pad - panelHeight);
  }

  let left = anchorRect.left;
  if (left + panelWidth > bound.right - pad) {
    left = bound.right - pad - panelWidth;
  }
  if (left < bound.left + pad) {
    left = bound.left + pad;
  }

  return { top, left };
}