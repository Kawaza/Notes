import { Plugin, PluginKey, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/core';

export const blockMarqueeKey = new PluginKey<BlockMarqueeState>('blockMarquee');

export type BlockMarqueeState = {
  selected: number[];
  marquee: { x0: number; y0: number; x1: number; y1: number } | null;
};

const TOP_LEVEL_BLOCKS = new Set([
  'paragraph',
  'heading',
  'codeBlock',
  'blockquote',
  'bulletList',
  'orderedList',
  'taskList',
  'horizontalRule',
  'image',
  'callout',
  'table',
]);

function topLevelBlockPositions(doc: Editor['state']['doc']): { pos: number; node: PmNode }[] {
  const out: { pos: number; node: PmNode }[] = [];
  doc.forEach((node, offset) => {
    if (TOP_LEVEL_BLOCKS.has(node.type.name)) {
      out.push({ pos: offset, node });
    }
  });
  return out;
}

/** Skip empty lines (placeholder "Type / for commands") and other non-content blocks. */
function isMarqueeSelectableBlock(node: PmNode, dom: HTMLElement | null): boolean {
  if (dom?.classList.contains('is-empty')) return false;
  if (dom?.closest('.is-empty')) return false;

  const text = node.textContent.replace(/\u200b/g, '').trim();
  if (node.type.name === 'paragraph' || node.type.name === 'heading') {
    return text.length > 0;
  }
  if (node.type.name === 'bulletList' || node.type.name === 'orderedList' || node.type.name === 'taskList') {
    return text.length > 0;
  }
  if (node.type.name === 'blockquote' || node.type.name === 'callout') {
    return text.length > 0;
  }
  return true;
}

function blocksInRect(view: EditorView, rect: DOMRect): number[] {
  const positions = topLevelBlockPositions(view.state.doc);
  const hits: number[] = [];
  for (const { pos, node } of positions) {
    const dom = view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement)) continue;
    if (!isMarqueeSelectableBlock(node, dom)) continue;
    const r = dom.getBoundingClientRect();
    const intersects =
      r.bottom >= rect.top && r.top <= rect.bottom && r.right >= rect.left && r.left <= rect.right;
    if (intersects) hits.push(pos);
  }
  return hits;
}

function clearMarqueeSelection(view: EditorView) {
  const st = blockMarqueeKey.getState(view.state);
  if (!st?.selected.length && !st?.marquee) return;
  view.dispatch(
    view.state.tr.setMeta(blockMarqueeKey, { selected: [], marquee: null }),
  );
}

function marqueeStartTarget(view: EditorView, target: Element, clientX: number): boolean {
  if (target.closest('.dino-table-add, .dino-table-delete, .editor-gutter-btn, button, a, input')) {
    return false;
  }
  if (target.closest('td, th')) return false;
  if (target.closest('.editor-drag-gutter, .editor-block-gutter, .editor-gutter-drag')) {
    return true;
  }
  if (target === view.dom) return true;

  const textBlock = target.closest('p, h1, h2, h3, li, pre, blockquote');
  if (textBlock instanceof HTMLElement) {
    if (textBlock.classList.contains('is-empty')) return false;
    const rect = textBlock.getBoundingClientRect();
    if (clientX - rect.left <= 24) return true;
    return false;
  }

  if (
    target.closest(
      '.editor-callout-wrapper, hr, .dino-table-wrapper, .editor-image, .dino-code-block, [data-type="callout"]',
    )
  ) {
    return true;
  }

  return false;
}

export function createBlockMarqueePlugin(_editor: Editor) {
  let dragStart: { x: number; y: number } | null = null;
  let activeView: EditorView | null = null;
  let didDrag = false;
  let onMove: ((e: PointerEvent) => void) | null = null;
  let onUp: ((e: PointerEvent) => void) | null = null;

  const endDrag = () => {
    if (onMove) document.removeEventListener('pointermove', onMove);
    if (onUp) document.removeEventListener('pointerup', onUp);
    onMove = null;
    onUp = null;
    dragStart = null;
    activeView = null;
    didDrag = false;
  };

  return new Plugin<BlockMarqueeState>({
    key: blockMarqueeKey,
    state: {
      init: () => ({ selected: [], marquee: null }),
      apply(tr, value) {
        const meta = tr.getMeta(blockMarqueeKey) as Partial<BlockMarqueeState> | undefined;
        if (meta) return { ...value, ...meta };
        if (tr.docChanged && value.selected.length > 0) {
          return { ...value, selected: [] };
        }
        return value;
      },
    },
    props: {
      decorations(state) {
        const pluginState = blockMarqueeKey.getState(state);
        if (!pluginState?.selected.length) return DecorationSet.empty;
        const decos: Decoration[] = [];
        for (const pos of pluginState.selected) {
          const node = state.doc.nodeAt(pos);
          if (!node) continue;
          decos.push(
            Decoration.node(pos, pos + node.nodeSize, {
              class: 'editor-block-marquee-selected',
            }),
          );
        }
        return DecorationSet.create(state.doc, decos);
      },
      handleDOMEvents: {
        pointerdown(view, event) {
          if (event.button !== 0) return false;
          const target = event.target;
          if (!(target instanceof Element)) return false;
          const shell = view.dom.closest('.editor-shell');
          if (!shell?.contains(target)) return false;

          const inEditor = view.dom.contains(target);

          if (!marqueeStartTarget(view, target, event.clientX)) {
            if (inEditor) {
              clearMarqueeSelection(view);
            }
            return false;
          }

          dragStart = { x: event.clientX, y: event.clientY };
          activeView = view;
          didDrag = false;
          event.preventDefault();

          onMove = (e: PointerEvent) => {
            if (!dragStart || !activeView) return;
            const rect = new DOMRect(
              Math.min(dragStart.x, e.clientX),
              Math.min(dragStart.y, e.clientY),
              Math.abs(e.clientX - dragStart.x),
              Math.abs(e.clientY - dragStart.y),
            );
            if (rect.width < 8 && rect.height < 8) return;
            didDrag = true;
            const selected = blocksInRect(activeView, rect);
            activeView.dispatch(
              activeView.state.tr.setMeta(blockMarqueeKey, {
                selected,
                marquee: { x0: rect.left, y0: rect.top, x1: rect.right, y1: rect.bottom },
              }),
            );
          };

          onUp = () => {
            if (activeView && dragStart) {
              activeView.dispatch(
                activeView.state.tr.setMeta(blockMarqueeKey, { marquee: null }),
              );
              if (didDrag) {
                const state = blockMarqueeKey.getState(activeView.state);
                const count = state?.selected.length ?? 0;
                if (count === 1) {
                  const pos = state!.selected[0]!;
                  const node = activeView.state.doc.nodeAt(pos);
                  if (node) {
                    activeView.dispatch(
                      activeView.state.tr.setSelection(NodeSelection.create(activeView.state.doc, pos)),
                    );
                  }
                } else if (count > 1) {
                  activeView.dispatch(
                    activeView.state.tr.setSelection(
                      TextSelection.create(activeView.state.doc, 0, 0),
                    ),
                  );
                }
              }
            }
            endDrag();
          };

          document.addEventListener('pointermove', onMove);
          document.addEventListener('pointerup', onUp, { once: true });
          return true;
        },
      },
    },
    view(editorView) {
      const overlay = document.createElement('div');
      overlay.className = 'editor-block-marquee-overlay';
      overlay.style.display = 'none';
      overlay.style.pointerEvents = 'none';
      document.body.appendChild(overlay);

      const onDocPointerDown = (event: PointerEvent) => {
        const t = event.target;
        if (!(t instanceof Element)) return;
        if (editorView.dom.contains(t)) return;
        clearMarqueeSelection(editorView);
      };
      document.addEventListener('pointerdown', onDocPointerDown);

      return {
        update(v) {
          const st = blockMarqueeKey.getState(v.state);
          const m = st?.marquee;
          if (!m) {
            overlay.style.display = 'none';
            return;
          }
          overlay.style.display = 'block';
          overlay.style.left = `${m.x0}px`;
          overlay.style.top = `${m.y0}px`;
          overlay.style.width = `${m.x1 - m.x0}px`;
          overlay.style.height = `${m.y1 - m.y0}px`;
        },
        destroy() {
          document.removeEventListener('pointerdown', onDocPointerDown);
          overlay.remove();
          endDrag();
        },
      };
    },
  });
}

export function toggleBlockInMarqueeSelection(editor: Editor, blockPos: number, extend: boolean) {
  const plugin = blockMarqueeKey.getState(editor.state);
  const current = plugin?.selected ?? [];
  let next: number[];
  if (extend) {
    next = current.includes(blockPos)
      ? current.filter((p) => p !== blockPos)
      : [...current, blockPos];
  } else {
    next = [blockPos];
  }
  editor.view.dispatch(editor.state.tr.setMeta(blockMarqueeKey, { selected: next, marquee: null }));
}