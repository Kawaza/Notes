import { useEffect } from 'react';
import type { Editor } from '@tiptap/core';
import { Copy, Trash2, Files, RemoveFormatting } from 'lucide-react';
import { runTurnInto, type TurnIntoOption } from './turnInto';
import { EditorFloatingMenu } from './EditorFloatingMenu';

const TRANSFORMS: { id: TurnIntoOption; label: string }[] = [
  { id: 'paragraph', label: 'Text' },
  { id: 'h1', label: 'Heading 1' },
  { id: 'h2', label: 'Heading 2' },
  { id: 'h3', label: 'Heading 3' },
  { id: 'bulletList', label: 'Bulleted list' },
  { id: 'orderedList', label: 'Numbered list' },
  { id: 'taskList', label: 'To-do list' },
  { id: 'codeBlock', label: 'Code block' },
  { id: 'callout', label: 'Callout' },
];

function focusBlock(editor: Editor, blockPos: number) {
  const node = editor.state.doc.nodeAt(blockPos);
  if (!node) return false;
  const from = blockPos + 1;
  const to = Math.max(from, blockPos + node.nodeSize - 1);
  return editor.chain().focus().setTextSelection({ from, to }).run();
}

export function EditorDragContextMenu({
  editor,
  blockPos,
  top,
  left,
  onClose,
}: {
  editor: Editor;
  blockPos: number;
  top: number;
  left: number;
  onClose: () => void;
}) {
  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('.editor-drag-context-menu, .editor-gutter-drag')) {
        return;
      }
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const node = editor.state.doc.nodeAt(blockPos);
  const canTransform = node && !['image', 'table', 'horizontalRule'].includes(node.type.name);

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <EditorFloatingMenu
      anchor={{ top, bottom: top + 28, left, right: left + 28 }}
      width={208}
      zIndex={140}
      className="editor-drag-context-menu w-52 rounded-lg border border-border bg-background py-1 shadow-xl"
      onMouseDown={(e) => e.preventDefault()}
    >
      {canTransform && (
        <>
          <p className="px-3 pt-1 pb-1 text-[10px] font-medium text-muted-foreground">Turn into</p>
          {TRANSFORMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="flex w-full px-3 py-1.5 text-left text-xs hover:bg-muted cursor-pointer text-foreground"
              onClick={() =>
                run(() => {
                  if (!focusBlock(editor, blockPos)) return;
                  runTurnInto(editor, item.id);
                })
              }
            >
              {item.label}
            </button>
          ))}
          <div className="my-1 h-px bg-border" />
        </>
      )}
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted cursor-pointer text-foreground"
        onClick={() =>
          run(() => {
            const current = editor.state.doc.nodeAt(blockPos);
            if (!current) return;
            void navigator.clipboard.writeText(current.textContent);
          })
        }
      >
        <Copy size={13} /> Copy
      </button>
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted cursor-pointer text-foreground"
        onClick={() =>
          run(() => {
            const current = editor.state.doc.nodeAt(blockPos);
            if (!current) return;
            editor.view.dispatch(
              editor.state.tr.insert(blockPos + current.nodeSize, current.copy(current.content)),
            );
          })
        }
      >
        <Files size={13} /> Duplicate
      </button>
      {canTransform && (
        <button
          type="button"
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted cursor-pointer text-foreground"
          onClick={() =>
            run(() => {
              if (!focusBlock(editor, blockPos)) return;
              editor.chain().focus().unsetAllMarks().unsetColor().unsetHighlight().run();
            })
          }
        >
          <RemoveFormatting size={13} /> Reset formatting
        </button>
      )}
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted cursor-pointer text-destructive"
        onClick={() =>
          run(() => {
            editor.chain().focus().setNodeSelection(blockPos).deleteSelection().run();
          })
        }
      >
        <Trash2 size={13} /> Delete
      </button>
    </EditorFloatingMenu>
  );
}
