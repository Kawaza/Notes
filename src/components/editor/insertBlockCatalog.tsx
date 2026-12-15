import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { Editor } from '@tiptap/core';
import {
  Type,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  CheckSquare,
  Code2,
  Minus,
  ImageIcon,
  ClipboardList,
  MessageSquareQuote,
  Table2,
} from 'lucide-react';

export type InsertBlockItem = {
  id: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  keywords: string[];
  run: (editor: Editor) => void;
};

export function buildInsertBlockItems(onInsertImage: () => void): InsertBlockItem[] {
  return [
    {
      id: 'text',
      label: 'Text',
      hint: 'Plain paragraph',
      icon: <Type size={16} />,
      keywords: ['text', 'paragraph', 'normal'],
      run: (ed) => ed.chain().focus().setParagraph().run(),
    },
    {
      id: 'h1',
      label: 'Heading 1',
      hint: '#',
      icon: <Heading1 size={16} />,
      keywords: ['heading', 'h1', 'title'],
      run: (ed) => ed.chain().focus().setHeading({ level: 1 }).run(),
    },
    {
      id: 'h2',
      label: 'Heading 2',
      hint: '##',
      icon: <Heading2 size={16} />,
      keywords: ['heading', 'h2', 'subtitle'],
      run: (ed) => ed.chain().focus().setHeading({ level: 2 }).run(),
    },
    {
      id: 'h3',
      label: 'Heading 3',
      hint: '###',
      icon: <Heading3 size={16} />,
      keywords: ['heading', 'h3'],
      run: (ed) => ed.chain().focus().setHeading({ level: 3 }).run(),
    },
    {
      id: 'bullet',
      label: 'Bulleted list',
      icon: <List size={16} />,
      keywords: ['bullet', 'list', 'ul'],
      run: (ed) => ed.chain().focus().toggleBulletList().run(),
    },
    {
      id: 'ordered',
      label: 'Numbered list',
      icon: <ListOrdered size={16} />,
      keywords: ['numbered', 'list', 'ol'],
      run: (ed) => ed.chain().focus().toggleOrderedList().run(),
    },
    {
      id: 'task',
      label: 'To-do list',
      icon: <CheckSquare size={16} />,
      keywords: ['todo', 'task', 'checkbox', 'check'],
      run: (ed) => ed.chain().focus().toggleTaskList().run(),
    },
    {
      id: 'callout',
      label: 'Callout',
      hint: 'Highlight',
      icon: <MessageSquareQuote size={16} />,
      keywords: ['callout', 'quote', 'banner', 'alert'],
      run: (ed) =>
        ed
          .chain()
          .focus()
          .insertContent({
            type: 'callout',
            content: [{ type: 'paragraph' }],
          })
          .run(),
    },
    {
      id: 'code',
      label: 'Code block',
      icon: <Code2 size={16} />,
      keywords: ['code', 'snippet'],
      run: (ed) => ed.chain().focus().toggleCodeBlock().run(),
    },
    {
      id: 'table',
      label: 'Table',
      icon: <Table2 size={16} />,
      keywords: ['table', 'grid', 'rows', 'columns'],
      run: (ed) =>
        ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
      id: 'divider',
      label: 'Divider',
      icon: <Minus size={16} />,
      keywords: ['divider', 'line', 'hr', 'rule'],
      run: (ed) => ed.chain().focus().setHorizontalRule().run(),
    },
    {
      id: 'image',
      label: 'Image',
      icon: <ImageIcon size={16} />,
      keywords: ['image', 'photo', 'picture', 'file'],
      run: () => onInsertImage(),
    },
    {
      id: 'task-mention',
      label: 'Link task',
      hint: 'task:',
      icon: <ClipboardList size={16} />,
      keywords: ['task', 'mention', 'company', 'workspace', 'link', 'personal'],
      run: (ed) => ed.chain().focus().insertContent('task:').run(),
    },
  ];
}

const INSERT_MENU_WIDTH_PX = 340;
const INSERT_MENU_MAX_HEIGHT_PX = 420;

export function insertMenuAnchor(editor: Editor, atPos: number) {
  const coords = editor.view.coordsAtPos(atPos);
  const pad = 12;
  const gap = 8;
  const maxHeight = Math.min(INSERT_MENU_MAX_HEIGHT_PX, Math.round(window.innerHeight * 0.65));
  const menuWidth = Math.min(INSERT_MENU_WIDTH_PX, window.innerWidth - pad * 2);
  const left = Math.max(pad, Math.min(coords.left, window.innerWidth - menuWidth - pad));

  const belowTop = coords.bottom + gap;
  const spaceBelow = window.innerHeight - pad - belowTop;
  const spaceAbove = coords.top - gap - pad;
  const minComfortable = Math.min(maxHeight, 220);

  let top: number;
  if (spaceBelow >= minComfortable || spaceBelow >= spaceAbove) {
    top = belowTop;
  } else {
    top = coords.top - gap - maxHeight;
  }
  top = Math.max(pad, Math.min(top, window.innerHeight - pad - 64));
  return { top, left };
}

export function getSlashInsertMenu(editor: Editor) {
  const { from, $from } = editor.state.selection;
  if (!$from.parent.isTextblock) return null;
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
  const match = textBefore.match(/(?:^|\s)\/([^\s/]*)$/);
  if (!match) return null;
  const filter = match[1] ?? '';
  const slashFrom = from - filter.length - 1;
  const anchor = insertMenuAnchor(editor, from);
  return {
    slashFrom,
    filter,
    top: anchor.top,
    left: anchor.left,
  };
}

export function EditorInsertMenuPanel({
  filter,
  top,
  left,
  onPick,
  onClose,
  onInsertImage,
}: {
  filter: string;
  top: number;
  left: number;
  onPick: (item: InsertBlockItem) => void;
  onClose: () => void;
  onInsertImage: () => void;
}) {
  const items = useMemo(() => buildInsertBlockItems(onInsertImage), [onInsertImage]);

  const q = filter.trim().toLowerCase();
  const filtered = q
    ? items.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.keywords.some((k) => k.includes(q)),
      )
    : items;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const panelRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    const pad = 12;
    let rect = el.getBoundingClientRect();
    if (rect.bottom > window.innerHeight - pad) {
      const shiftedTop = Math.max(pad, top - (rect.bottom - window.innerHeight + pad));
      el.style.top = `${shiftedTop}px`;
      rect = el.getBoundingClientRect();
    }
    if (rect.top < pad) {
      el.style.top = `${pad}px`;
    }
  }, [top, left, filtered.length]);

  return (
    <div
      ref={panelRef}
      data-editor-insert-menu
      className="fixed z-[60] w-[min(340px,calc(100vw-24px))] max-h-[min(420px,65vh)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-background shadow-xl py-1"
      onMouseDown={(e) => e.preventDefault()}
    >
      <p className="px-3 pt-2 pb-1 text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
        {q ? 'Type to filter…' : 'Basic blocks'}
      </p>
      {filtered.length === 0 ? (
        <p className="px-3 py-3 text-sm text-muted-foreground">No matches</p>
      ) : (
        filtered.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onPick(item)}
            className="w-full flex items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted cursor-pointer"
          >
            <span className="shrink-0 text-muted-foreground">{item.icon}</span>
            <span className="flex-1 truncate">{item.label}</span>
            {item.hint && (
              <span className="text-xs text-muted-foreground/70 tabular-nums">{item.hint}</span>
            )}
          </button>
        ))
      )}
      <p className="px-3 py-1.5 border-t border-border/60 text-[11px] text-muted-foreground">
        <kbd className="px-1 rounded bg-muted font-mono text-[10px]">/</kbd> or{' '}
        <kbd className="px-1 rounded bg-muted font-mono text-[10px]">+</kbd> — insert blocks ·{' '}
        <kbd className="px-1 rounded bg-muted font-mono text-[10px]">Esc</kbd> close
      </p>
    </div>
  );
}