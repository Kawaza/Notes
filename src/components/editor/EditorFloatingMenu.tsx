import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { placeBesideAnchor, type AnchorBox } from './editorPanelPosition';

export function EditorFloatingMenu({
  anchor,
  children,
  className = '',
  width,
  zIndex = 60,
  onMouseDown,
}: {
  anchor: AnchorBox;
  children: ReactNode;
  className?: string;
  width?: number;
  zIndex?: number;
  onMouseDown?: (event: React.MouseEvent) => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;

    const place = () => {
      const naturalHeight = Math.max(el.scrollHeight, el.offsetHeight, 120);
      const naturalWidth = width ?? (el.offsetWidth || 220);
      const placed = placeBesideAnchor(anchor, naturalWidth, naturalHeight);
      el.style.top = `${placed.top}px`;
      el.style.left = `${placed.left}px`;
      el.style.maxHeight = `${placed.maxHeight}px`;
      el.style.maxWidth = `${placed.maxWidth}px`;
    };

    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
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
  }, [anchor.top, anchor.bottom, anchor.left, anchor.right, width]);

  return (
    <div
      ref={panelRef as RefObject<HTMLDivElement>}
      className={`fixed overflow-y-auto overscroll-contain ${className}`}
      style={{ zIndex, width, top: anchor.bottom, left: anchor.left }}
      onMouseDown={onMouseDown}
    >
      {children}
    </div>
  );
}
