import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import { ChevronDown } from 'lucide-react';
import {
  CALLOUT_BACKGROUNDS,
  calloutBackgroundStyle,
  type CalloutBackgroundId,
} from './calloutConstants';
import { EditorFloatingMenu } from './EditorFloatingMenu';

function editorIsDarkTheme(): boolean {
  return document.documentElement.classList.contains('dark');
}

function activeCalloutRect(editor: Editor): DOMRect | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name !== 'callout') continue;
    const dom = editor.view.nodeDOM($from.before(depth));
    if (!(dom instanceof HTMLElement)) return null;
    const box = dom.querySelector('.editor-callout') ?? dom;
    return box.getBoundingClientRect();
  }
  return null;
}

export function EditorCalloutColorAffix({ editor }: { editor: Editor }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dark = editorIsDarkTheme();
  const background = (editor.getAttributes('callout').background as string) || 'grey';
  const label = CALLOUT_BACKGROUNDS.find((item) => item.id === background)?.label ?? 'Color';

  const refresh = useCallback(() => {
    if (!editor.isActive('callout')) {
      setRect(null);
      setOpen(false);
      return;
    }
    setRect(activeCalloutRect(editor));
  }, [editor]);

  useEffect(() => {
    editor.on('selectionUpdate', refresh);
    editor.on('transaction', refresh);
    window.addEventListener('scroll', refresh, true);
    window.addEventListener('resize', refresh);
    refresh();
    return () => {
      editor.off('selectionUpdate', refresh);
      editor.off('transaction', refresh);
      window.removeEventListener('scroll', refresh, true);
      window.removeEventListener('resize', refresh);
    };
  }, [editor, refresh]);

  if (!rect) return null;

  return createPortal(
    <div
      className="fixed z-[60]"
      style={{ top: rect.top + 8, right: window.innerWidth - rect.right + 8 }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-1 rounded-md border border-border/80 bg-background/95 backdrop-blur-sm px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground shadow-md"
      >
        <span
          className="h-3 w-3 rounded-full border border-border"
          style={{ background: calloutBackgroundStyle(background, dark) }}
        />
        {label}
        <ChevronDown size={13} className="opacity-70" />
      </button>
      {open && buttonRef.current && (
        <EditorFloatingMenu
          anchor={buttonRef.current.getBoundingClientRect()}
          width={176}
          className="w-44 rounded-lg border border-border bg-background shadow-xl py-1"
        >
          <p className="px-3 pt-1 pb-1 text-[10px] font-medium text-muted-foreground">Color</p>
          {CALLOUT_BACKGROUNDS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted cursor-pointer ${
                background === preset.id ? 'text-primary font-medium' : 'text-foreground'
              }`}
              onClick={() => {
                editor
                  .chain()
                  .focus()
                  .updateAttributes('callout', { background: preset.id as CalloutBackgroundId })
                  .run();
                setOpen(false);
              }}
            >
              <span
                className="h-3.5 w-3.5 rounded-full border border-border"
                style={{ background: calloutBackgroundStyle(preset.id, dark) }}
              />
              {preset.label}
            </button>
          ))}
        </EditorFloatingMenu>
      )}
    </div>,
    document.body,
  );
}
