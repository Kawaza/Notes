import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import { GripHorizontal, Plus } from 'lucide-react';
import {
  alignTableCells,
  moveTableColumn,
  moveTableRow,
  paintTableCells,
  runTableAction,
  tableContext,
  type TableContext,
} from './tableOps';
import { EditorFloatingMenu } from './EditorFloatingMenu';

type MenuKind = 'row' | 'column';
type SubMenu = 'color' | 'align' | null;

type Box = { top: number; left: number; width: number; height: number };

type TableUi = TableContext & {
  cell: Box;
  row: Box;
  column: Box;
  table: Box;
  rowCount: number;
  colCount: number;
};

const TEXT_COLORS = [
  { label: 'Default text', value: '' },
  { label: 'Gray text', value: '#868e96' },
  { label: 'Brown text', value: '#7c5c3e' },
  { label: 'Orange text', value: '#fd7e14' },
  { label: 'Yellow text', value: '#f59f00' },
  { label: 'Green text', value: '#2f9e44' },
  { label: 'Blue text', value: '#1971c2' },
  { label: 'Purple text', value: '#9c36b5' },
  { label: 'Pink text', value: '#d6336c' },
  { label: 'Red text', value: '#e03131' },
];

const BG_COLORS = [
  { label: 'Default background', value: '' },
  { label: 'Gray background', value: '#e9ecef' },
  { label: 'Brown background', value: '#e6d5c3' },
  { label: 'Orange background', value: '#ffd8a8' },
  { label: 'Yellow background', value: '#ffec99' },
  { label: 'Green background', value: '#b2f2bb' },
  { label: 'Blue background', value: '#a5d8ff' },
  { label: 'Purple background', value: '#eebefa' },
  { label: 'Pink background', value: '#fcc2d7' },
  { label: 'Red background', value: '#ffc9c9' },
];

function boxOf(rect: DOMRect): Box {
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
}

function readUi(editor: Editor): TableUi | null {
  const ctx = tableContext(editor);
  if (!ctx) return null;
  const cellDom = editor.view.nodeDOM(ctx.cellPos);
  const rowDom = editor.view.nodeDOM(ctx.rowPos);
  const wrap = editor.view.nodeDOM(ctx.tablePos);
  if (!(cellDom instanceof HTMLElement) || !(rowDom instanceof HTMLElement) || !(wrap instanceof HTMLElement)) {
    return null;
  }
  const tableEl = wrap.matches('table') ? wrap : wrap.querySelector('table');
  if (!(tableEl instanceof HTMLElement)) return null;
  const cell = cellDom.getBoundingClientRect();
  const row = rowDom.getBoundingClientRect();
  const table = tableEl.getBoundingClientRect();
  const docTable = editor.state.doc.nodeAt(ctx.tablePos);
  let colCount = 0;
  docTable?.firstChild?.forEach((cellNode) => {
    colCount += cellNode.attrs.colspan || 1;
  });
  return {
    ...ctx,
    cell: boxOf(cell),
    row: boxOf(row),
    column: { top: table.top, left: cell.left, width: cell.width, height: table.height },
    table: boxOf(table),
    rowCount: docTable?.childCount ?? 0,
    colCount,
  };
}

function MenuButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="flex w-full items-center px-3 py-1.5 text-left text-xs hover:bg-muted cursor-pointer text-foreground"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

export function EditorTableChrome({ editor }: { editor: Editor }) {
  const [ui, setUi] = useState<TableUi | null>(null);
  const [hot, setHot] = useState(false);
  const [menu, setMenu] = useState<MenuKind | null>(null);
  const [sub, setSub] = useState<SubMenu>(null);
  const [menuAnchor, setMenuAnchor] = useState<{
    top: number;
    bottom: number;
    left: number;
    right: number;
  } | null>(null);
  const [dropLine, setDropLine] = useState<{ top: number; left: number; width: number; height: number } | null>(
    null,
  );

  const refresh = useCallback(() => {
    setUi(readUi(editor));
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

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      setHot(Boolean(target.closest('.tableWrapper, .dino-table-handle, .dino-table-extend, .dino-table-menu')));
    };
    document.addEventListener('pointermove', onMove);
    return () => document.removeEventListener('pointermove', onMove);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('.dino-table-menu, .dino-table-handle')) return;
      setMenu(null);
      setSub(null);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menu]);

  const openMenu = (kind: MenuKind, box: Box) => {
    setMenu(kind);
    setSub(null);
    setMenuAnchor({
      top: box.top,
      bottom: box.top + box.height,
      left: box.left,
      right: box.left + box.width,
    });
  };

  const scope = menu === 'column' ? 'column' : menu === 'row' ? 'row' : 'cell';

  const startDrag = (kind: 'row' | 'column', event: React.PointerEvent<HTMLButtonElement>) => {
    if (!ui) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startY = event.clientY;
    const origin = kind === 'row' ? ui.rowIndex : ui.colIndex;
    let dragging = false;
    let target = origin;
    const tablePos = ui.tablePos;

    const rowsOf = () => {
      const wrap = editor.view.nodeDOM(tablePos);
      const tableEl = wrap instanceof HTMLElement ? wrap.querySelector('table') ?? wrap : null;
      if (!(tableEl instanceof HTMLElement)) return [];
      return [...tableEl.querySelectorAll(':scope > tbody > tr, :scope > tr')];
    };

    const move = (e: PointerEvent) => {
      if (!dragging && Math.hypot(e.clientX - startX, e.clientY - startY) < 3) return;
      dragging = true;
      document.body.classList.add('dino-table-dragging');
      if (kind === 'row') {
        const rows = rowsOf();
        let next = origin;
        rows.forEach((rowEl, index) => {
          const rect = rowEl.getBoundingClientRect();
          if (e.clientY >= rect.top && e.clientY <= rect.bottom) next = index;
        });
        target = next;
        const rowEl = rows[next];
        if (rowEl) {
          const rect = rowEl.getBoundingClientRect();
          setDropLine({ top: rect.top, left: rect.left, width: rect.width, height: 2 });
        }
      } else {
        const cells = rowsOf()[0]?.children;
        if (!cells) return;
        let next = origin;
        [...cells].forEach((cellEl, index) => {
          const rect = cellEl.getBoundingClientRect();
          if (e.clientX >= rect.left && e.clientX <= rect.right) next = index;
        });
        target = next;
        const cellEl = cells[next];
        if (cellEl) {
          const rect = cellEl.getBoundingClientRect();
          const tableRect = cellEl.closest('table')?.getBoundingClientRect();
          setDropLine({
            top: tableRect?.top ?? rect.top,
            left: rect.left,
            width: 2,
            height: tableRect?.height ?? rect.height,
          });
        }
      }
    };

    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.body.classList.remove('dino-table-dragging');
      setDropLine(null);
      if (dragging) {
        if (target !== origin) {
          if (kind === 'row') moveTableRow(editor, tablePos, origin, target);
          else moveTableColumn(editor, tablePos, origin, target);
        }
      } else if (kind === 'row') {
        openMenu('row', ui.row);
      } else {
        openMenu('column', ui.column);
      }
    };

    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };

  if (!ui) return null;

  const items: { label: string; run: () => void; sub?: SubMenu }[] =
    menu === 'row'
      ? [
          { label: 'Header row', run: () => runTableAction(editor, ui, 'header-row') },
          { label: 'Insert row below', run: () => runTableAction(editor, ui, 'insert-row-below') },
          { label: 'Color', run: () => setSub('color'), sub: 'color' },
          { label: 'Alignment', run: () => setSub('align'), sub: 'align' },
          { label: 'Clear row contents', run: () => runTableAction(editor, ui, 'clear-row') },
          { label: 'Duplicate row', run: () => runTableAction(editor, ui, 'duplicate-row') },
          { label: 'Delete row', run: () => runTableAction(editor, ui, 'delete-row') },
        ]
      : menu === 'column'
        ? [
            { label: 'Header column', run: () => runTableAction(editor, ui, 'header-column') },
            { label: 'Insert column right', run: () => runTableAction(editor, ui, 'insert-column-right') },
            { label: 'Color', run: () => setSub('color'), sub: 'color' },
            { label: 'Alignment', run: () => setSub('align'), sub: 'align' },
            { label: 'Clear column contents', run: () => runTableAction(editor, ui, 'clear-column') },
            { label: 'Duplicate column', run: () => runTableAction(editor, ui, 'duplicate-column') },
            { label: 'Delete column', run: () => runTableAction(editor, ui, 'delete-column') },
          ]
        : [];

  return createPortal(
    <>
      <div
        className="dino-table-selection"
        style={{
          top: ui.cell.top,
          left: ui.cell.left,
          width: ui.cell.width,
          height: ui.cell.height,
        }}
      />
      <button
        type="button"
        className="dino-table-handle dino-table-handle-column"
        aria-label="Column actions"
        style={{ top: ui.column.top - 14, left: ui.column.left, width: ui.column.width, height: 12 }}
        onPointerDown={(e) => startDrag('column', e)}
      >
        <GripHorizontal size={12} />
      </button>
      <button
        type="button"
        className="dino-table-handle dino-table-handle-row"
        aria-label="Row actions"
        style={{ top: ui.row.top, left: ui.row.left - 14, width: 12, height: ui.row.height }}
        onPointerDown={(e) => startDrag('row', e)}
      >
        <GripHorizontal size={12} className="rotate-90" />
      </button>
      {dropLine && <div className="dino-table-drop-line" style={dropLine} />}
      <button
        type="button"
        className={`dino-table-extend dino-table-extend-row ${hot ? 'is-hot' : ''}`}
        aria-label="Add row"
        title="Add row"
        style={{ top: ui.table.top + ui.table.height + 2, left: ui.table.left, width: ui.table.width, height: 16 }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runTableAction(editor, ui, 'add-row-end')}
      >
        <Plus size={14} />
      </button>
      <button
        type="button"
        className={`dino-table-extend dino-table-extend-col ${hot ? 'is-hot' : ''}`}
        aria-label="Add column"
        title="Add column"
        style={{ top: ui.table.top, left: ui.table.left + ui.table.width + 2, width: 16, height: ui.table.height }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runTableAction(editor, ui, 'add-column-end')}
      >
        <Plus size={14} />
      </button>

      {menu && menuAnchor && (
        <EditorFloatingMenu
          anchor={menuAnchor}
          width={208}
          zIndex={140}
          className="dino-table-menu w-52 rounded-lg border border-border bg-background py-1 shadow-xl"
          onMouseDown={(e) => e.preventDefault()}
        >
          {items.map((item) => (
            <MenuButton
              key={item.label}
              label={item.label}
              onClick={() => {
                item.run();
                if (!item.sub) {
                  setMenu(null);
                  setSub(null);
                }
              }}
            />
          ))}
          {sub === 'align' && (
            <div className="border-t border-border py-1">
              {(['left', 'center', 'right'] as const).map((align) => (
                <MenuButton
                  key={align}
                  label={align[0]!.toUpperCase() + align.slice(1)}
                  onClick={() => {
                    alignTableCells(editor, ui, scope, align);
                    setMenu(null);
                    setSub(null);
                  }}
                />
              ))}
            </div>
          )}
          {sub === 'color' && (
            <div className="max-h-64 overflow-y-auto border-t border-border py-1">
              {TEXT_COLORS.map((color) => (
                <MenuButton
                  key={color.label}
                  label={color.label}
                  onClick={() => {
                    paintTableCells(editor, ui, scope, 'text', color.value);
                    setMenu(null);
                    setSub(null);
                  }}
                />
              ))}
              {BG_COLORS.map((color) => (
                <MenuButton
                  key={color.label}
                  label={color.label}
                  onClick={() => {
                    paintTableCells(editor, ui, scope, 'background', color.value);
                    setMenu(null);
                    setSub(null);
                  }}
                />
              ))}
            </div>
          )}
        </EditorFloatingMenu>
      )}
    </>,
    document.body,
  );
}
