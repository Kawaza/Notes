import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { placeBesideAnchor } from './editorPanelPosition';

export function EditorAnchoredPanel({
  open,
  anchorRef,
  onClose,
  children,
  preferAbove = true,
  width = 168,
  className = '',
}: {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
  preferAbove?: boolean;
  width?: number;
  className?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return;

    const place = () => {
      const anchorRect = anchor.getBoundingClientRect();
      const h = Math.max(panel.scrollHeight, panel.offsetHeight, 160);
      const w = panel.offsetWidth || width;
      const placed = placeBesideAnchor(
        {
          top: anchorRect.top,
          bottom: anchorRect.bottom,
          left: anchorRect.left,
          right: anchorRect.right,
        },
        w,
        h,
      );
      panel.style.top = `${placed.top}px`;
      panel.style.left = `${placed.left}px`;
      panel.style.maxHeight = `${placed.maxHeight}px`;
      panel.style.maxWidth = `${placed.maxWidth}px`;
    };

    place();
    const ro = new ResizeObserver(place);
    ro.observe(panel);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', place);
    vv?.addEventListener('scroll', place);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      ro.disconnect();
      vv?.removeEventListener('resize', place);
      vv?.removeEventListener('scroll', place);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, anchorRef, preferAbove, width]);

  useLayoutEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const t = e.target;
      if (!(t instanceof Node)) return;
      if (panelRef.current?.contains(t)) return;
      if (anchorRef.current?.contains(t)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open, onClose, anchorRef]);

  if (!open) return null;

  return createPortal(
    <div
      ref={panelRef}
      className={`editor-anchored-panel fixed z-[140] rounded-lg border border-border bg-background shadow-xl py-1 overflow-y-auto overscroll-contain ${className}`.trim()}
      style={{ width }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {children}
    </div>,
    document.body,
  );
}