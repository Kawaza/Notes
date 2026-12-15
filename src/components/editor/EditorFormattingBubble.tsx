import { useEffect, useRef, useState } from 'react';
import { BubbleMenu } from '@tiptap/react/menus';
import type { Editor } from '@tiptap/core';
import {
  Bold,
  Italic,
  Strikethrough,
  Code,
  Link2,
  Unlink,
  MessageSquare,
  ChevronDown,
  PenLine,
} from 'lucide-react';
import { BACKGROUND_COLOR_OPTIONS, TEXT_COLOR_OPTIONS } from './editorColors';
import { runTurnInto, type TurnIntoOption } from './turnInto';
import { EditorAnchoredPanel } from './EditorAnchoredPanel';

function MenuIconButton({
  onClick,
  active,
  children,
  title,
}: {
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
  title: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`p-1.5 rounded-md transition-colors cursor-pointer ${
        active
          ? 'bg-primary/15 text-primary'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      }`}
    >
      {children}
    </button>
  );
}

function ColorGlyph({ mode, color }: { mode: 'text' | 'background'; color: string }) {
  const underline =
    mode === 'text' ? color || 'var(--color-foreground)' : 'var(--color-foreground)';
  const fill =
    mode === 'background'
      ? color || 'transparent'
      : 'transparent';

  return (
    <span
      className="editor-color-glyph shrink-0"
      style={
        {
          '--editor-color-glyph-underline': underline,
          '--editor-color-glyph-fill': fill,
        } as React.CSSProperties
      }
      data-mode={mode}
      aria-hidden
    >
      A
    </span>
  );
}

const TURN_INTO: { id: TurnIntoOption; label: string }[] = [
  { id: 'paragraph', label: 'Text' },
  { id: 'h1', label: 'Heading 1' },
  { id: 'h2', label: 'Heading 2' },
  { id: 'h3', label: 'Heading 3' },
  { id: 'bulletList', label: 'Bulleted list' },
  { id: 'orderedList', label: 'Numbered list' },
  { id: 'taskList', label: 'To-do list' },
  { id: 'callout', label: 'Callout' },
  { id: 'codeBlock', label: 'Code' },
];

export function EditorFormattingBubble({
  editor,
  onOpenLinkDialog,
  onOpenCommentDialog,
}: {
  editor: Editor;
  onOpenLinkDialog: () => void;
  onOpenCommentDialog: () => void;
}) {
  const [turnOpen, setTurnOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const turnRef = useRef<HTMLButtonElement>(null);
  const colorRef = useRef<HTMLButtonElement>(null);

  const panelOpen = turnOpen || colorOpen;

  useEffect(() => {
    const shell = document.querySelector('.editor-shell');
    if (!shell) return;
    if (panelOpen) shell.setAttribute('data-editor-panel-open', 'true');
    else shell.removeAttribute('data-editor-panel-open');
    return () => shell.removeAttribute('data-editor-panel-open');
  }, [panelOpen]);

  const closeAll = () => {
    setTurnOpen(false);
    setColorOpen(false);
  };

  return (
    <BubbleMenu
      editor={editor}
      className="editor-formatting-bubble flex flex-wrap items-center gap-0.5 rounded-lg border border-border bg-background shadow-lg px-1.5 py-1.5 max-w-[min(100vw-24px,480px)]"
      options={{
        placement: 'top',
        offset: 12,
        flip: { padding: { top: 96, bottom: 24, left: 20, right: 20 } },
        shift: { padding: 20 },
      }}
      shouldShow={({ editor: ed, from, to }) =>
        from !== to && !ed.isActive('codeBlock') && !ed.isActive('image') && !ed.isActive('table')
      }
    >
      <button
        ref={turnRef}
        type="button"
        title="Turn into"
        onClick={() => {
          setTurnOpen((v) => !v);
          setColorOpen(false);
        }}
        className="flex items-center gap-0.5 px-2 py-1 text-xs font-medium rounded-md hover:bg-muted cursor-pointer text-foreground"
      >
        Turn into
        <ChevronDown size={12} />
      </button>
      <EditorAnchoredPanel
        open={turnOpen}
        anchorRef={turnRef}
        onClose={() => setTurnOpen(false)}
        width={176}
        className="editor-formatting-dropdown"
      >
        {TURN_INTO.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className="w-full px-3 py-1.5 text-left text-xs hover:bg-muted cursor-pointer"
            onClick={() => {
              runTurnInto(editor, opt.id);
              closeAll();
            }}
          >
            {opt.label}
          </button>
        ))}
      </EditorAnchoredPanel>

      <span className="w-px h-5 bg-border mx-0.5" aria-hidden />

      <MenuIconButton
        onClick={() => editor.chain().focus().toggleBold().run()}
        active={editor.isActive('bold')}
        title="Bold"
      >
        <Bold size={15} />
      </MenuIconButton>
      <MenuIconButton
        onClick={() => editor.chain().focus().toggleItalic().run()}
        active={editor.isActive('italic')}
        title="Italic"
      >
        <Italic size={15} />
      </MenuIconButton>
      <MenuIconButton
        onClick={() => editor.chain().focus().toggleStrike().run()}
        active={editor.isActive('strike')}
        title="Strikethrough"
      >
        <Strikethrough size={15} />
      </MenuIconButton>
      <MenuIconButton
        onClick={() => editor.chain().focus().toggleCode().run()}
        active={editor.isActive('code')}
        title="Inline code"
      >
        <Code size={15} />
      </MenuIconButton>

      <span ref={colorRef} className="inline-flex">
        <MenuIconButton
          onClick={() => {
            setColorOpen((v) => !v);
            setTurnOpen(false);
          }}
          active={colorOpen}
          title="Color"
        >
          <PenLine size={15} />
        </MenuIconButton>
      </span>
      <EditorAnchoredPanel
        open={colorOpen}
        anchorRef={colorRef}
        onClose={() => setColorOpen(false)}
        width={208}
        className="editor-formatting-dropdown editor-color-dropdown"
      >
        <div className="px-1 py-2">
          <p className="px-2 pb-1 text-[11px] font-medium text-muted-foreground">Color</p>
          {TEXT_COLOR_OPTIONS.map((opt) => (
            <button
              key={`text-${opt.label}`}
              type="button"
              className="flex w-full items-center gap-2.5 px-2 py-1.5 text-left text-xs rounded-md hover:bg-muted cursor-pointer text-foreground"
              onClick={() => {
                if (!opt.value) editor.chain().focus().unsetColor().run();
                else editor.chain().focus().setColor(opt.value).run();
                setColorOpen(false);
              }}
            >
              <ColorGlyph mode="text" color={opt.value} />
              <span>{opt.label}</span>
            </button>
          ))}
          <p className="px-2 pt-2 pb-1 text-[11px] font-medium text-muted-foreground border-t border-border mt-1">
            Background
          </p>
          {BACKGROUND_COLOR_OPTIONS.map((opt) => (
            <button
              key={`bg-${opt.label}`}
              type="button"
              className="flex w-full items-center gap-2.5 px-2 py-1.5 text-left text-xs rounded-md hover:bg-muted cursor-pointer text-foreground"
              onClick={() => {
                if (!opt.value) editor.chain().focus().unsetHighlight().run();
                else editor.chain().focus().setHighlight({ color: opt.value }).run();
                setColorOpen(false);
              }}
            >
              <ColorGlyph mode="background" color={opt.value} />
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
      </EditorAnchoredPanel>

      <span className="w-px h-5 bg-border mx-0.5" aria-hidden />

      <MenuIconButton onClick={onOpenLinkDialog} active={editor.isActive('link')} title="Link">
        <Link2 size={15} />
      </MenuIconButton>
      {editor.isActive('link') && (
        <MenuIconButton
          onClick={() => editor.chain().focus().unsetLink().run()}
          title="Remove link"
        >
          <Unlink size={15} />
        </MenuIconButton>
      )}
      <MenuIconButton
        onClick={onOpenCommentDialog}
        active={editor.isActive('noteComment')}
        title="Comment"
      >
        <MessageSquare size={15} />
      </MenuIconButton>
    </BubbleMenu>
  );
}