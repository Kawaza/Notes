import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { clampPanelToEditor } from './editorPanelPosition';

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
      const h = panel.offsetHeight || 200;
      const w = panel.offsetWidth || width;
      const { top, left } = clampPanelToEditor(anchorRect, w, h, preferAbove);
      panel.style.top = `${top}px`;
      panel.style.left = `${left}px`;
    };

    place();
    const ro = new ResizeObserver(place);
    ro.observe(panel);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      ro.disconnect();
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
      className={`editor-anchored-panel fixed z-[140] rounded-lg border border-border bg-background shadow-xl py-1 max-h-[min(320px,50vh)] overflow-y-auto overscroll-contain ${className}`.trim()}
      style={{ width }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {children}
    </div>,
    document.body,
  );
}