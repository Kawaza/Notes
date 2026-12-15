import type { Editor } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';

export type TableContext = {
  tablePos: number;
  rowIndex: number;
  colIndex: number;
  cellPos: number;
  rowPos: number;
};

export function tableContext(editor: Editor): TableContext | null {
  if (!editor.isActive('table')) return null;
  const { $from } = editor.state.selection;
  let cellDepth = -1;
  let rowDepth = -1;
  let tableDepth = -1;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if (cellDepth < 0 && (name === 'tableCell' || name === 'tableHeader')) cellDepth = depth;
    if (rowDepth < 0 && name === 'tableRow') rowDepth = depth;
    if (tableDepth < 0 && name === 'table') tableDepth = depth;
  }
  if (cellDepth < 0 || rowDepth < 0 || tableDepth < 0) return null;

  const cellPos = $from.before(cellDepth);
  const rowPos = $from.before(rowDepth);
  const tablePos = $from.before(tableDepth);
  const row = $from.node(rowDepth);
  const table = $from.node(tableDepth);

  let colIndex = 0;
  let foundCell = false;
  row.forEach((child, offset) => {
    if (foundCell) return;
    const pos = rowPos + 1 + offset;
    if (pos === cellPos) foundCell = true;
    else colIndex += child.attrs.colspan || 1;
  });

  let rowIndex = 0;
  let foundRow = false;
  table.forEach((child, offset) => {
    if (foundRow) return;
    const pos = tablePos + 1 + offset;
    if (pos === rowPos) foundRow = true;
    else rowIndex += 1;
    void child;
  });

  return { tablePos, rowIndex, colIndex, cellPos, rowPos };
}

function cellPositions(doc: PmNode, tablePos: number, which: { row?: number; col?: number }): number[] {
  const table = doc.nodeAt(tablePos);
  if (!table) return [];
  const out: number[] = [];
  let rowStart = tablePos + 1;
  table.forEach((row, _rowOffset, rowIndex) => {
    if (which.row != null && rowIndex !== which.row) {
      rowStart += row.nodeSize;
      return;
    }
    let pos = rowStart + 1;
    let col = 0;
    row.forEach((cell) => {
      const span = cell.attrs.colspan || 1;
      const hit =
        which.col == null || (which.col >= col && which.col < col + span);
      if (hit && (which.row == null || which.row === rowIndex)) out.push(pos);
      pos += cell.nodeSize;
      col += span;
    });
    rowStart += row.nodeSize;
  });
  return out;
}

export function cellPosInTable(doc: PmNode, tablePos: number, rowIndex: number, colIndex: number): number | null {
  const cells = cellPositions(doc, tablePos, { row: rowIndex, col: colIndex });
  return cells[0] ?? null;
}

function setCellsAttr(editor: Editor, positions: number[], name: string, value: unknown) {
  let tr = editor.state.tr;
  for (const pos of [...positions].sort((a, b) => b - a)) {
    const node = tr.doc.nodeAt(pos);
    if (!node) continue;
    tr = tr.setNodeMarkup(pos, undefined, { ...node.attrs, [name]: value });
  }
  editor.view.dispatch(tr);
}

function paintText(editor: Editor, positions: number[], color: string) {
  const markType = editor.schema.marks.textStyle;
  if (!markType) return;
  let tr = editor.state.tr;
  for (const pos of positions) {
    const node = tr.doc.nodeAt(pos);
    if (!node) continue;
    const from = pos + 1;
    const to = pos + node.nodeSize - 1;
    if (to <= from) continue;
    if (color) tr = tr.addMark(from, to, markType.create({ color }));
    else tr = tr.removeMark(from, to, markType);
  }
  editor.view.dispatch(tr);
}

function clearCells(editor: Editor, positions: number[]) {
  const paragraph = editor.schema.nodes.paragraph?.create();
  if (!paragraph) return;
  let tr = editor.state.tr;
  for (const pos of [...positions].sort((a, b) => b - a)) {
    const node = tr.doc.nodeAt(pos);
    if (!node) continue;
    tr = tr.replaceWith(pos + 1, pos + node.nodeSize - 1, paragraph);
  }
  editor.view.dispatch(tr);
}

export function runTableAction(
  editor: Editor,
  ctx: TableContext,
  action:
    | 'header-row'
    | 'header-column'
    | 'insert-row-below'
    | 'insert-column-right'
    | 'delete-row'
    | 'delete-column'
    | 'duplicate-row'
    | 'duplicate-column'
    | 'clear-row'
    | 'clear-column'
    | 'clear-cell'
    | 'add-row-end'
    | 'add-column-end',
) {
  const focus = (row: number, col: number) => {
    const pos = cellPosInTable(editor.state.doc, ctx.tablePos, row, col);
    if (pos == null) return false;
    return editor.chain().focus().setTextSelection(pos + 2).run();
  };

  if (action === 'header-row') {
    focus(ctx.rowIndex, ctx.colIndex);
    editor.chain().focus().toggleHeaderRow().run();
    return;
  }
  if (action === 'header-column') {
    focus(ctx.rowIndex, ctx.colIndex);
    editor.chain().focus().toggleHeaderColumn().run();
    return;
  }
  if (action === 'insert-row-below' || action === 'delete-row') {
    focus(ctx.rowIndex, ctx.colIndex);
    if (action === 'insert-row-below') editor.chain().focus().addRowAfter().run();
    else editor.chain().focus().deleteRow().run();
    return;
  }
  if (action === 'insert-column-right' || action === 'delete-column') {
    focus(ctx.rowIndex, ctx.colIndex);
    if (action === 'insert-column-right') editor.chain().focus().addColumnAfter().run();
    else editor.chain().focus().deleteColumn().run();
    return;
  }
  if (action === 'clear-cell') {
    clearCells(editor, [ctx.cellPos]);
    return;
  }
  if (action === 'clear-row') {
    clearCells(editor, cellPositions(editor.state.doc, ctx.tablePos, { row: ctx.rowIndex }));
    return;
  }
  if (action === 'clear-column') {
    clearCells(editor, cellPositions(editor.state.doc, ctx.tablePos, { col: ctx.colIndex }));
    return;
  }
  if (action === 'duplicate-row') {
    const table = editor.state.doc.nodeAt(ctx.tablePos);
    if (!table) return;
    const row = table.child(ctx.rowIndex);
    let pos = ctx.tablePos + 1;
    for (let i = 0; i <= ctx.rowIndex; i += 1) pos += table.child(i).nodeSize;
    editor.view.dispatch(editor.state.tr.insert(pos, row.copy(row.content)));
    return;
  }
  if (action === 'duplicate-column') {
    const table = editor.state.doc.nodeAt(ctx.tablePos);
    if (!table) return;
    const rows: PmNode[] = [];
    table.forEach((row) => {
      const cells: PmNode[] = [];
      let col = 0;
      row.forEach((cell) => {
        cells.push(cell);
        const span = cell.attrs.colspan || 1;
        if (ctx.colIndex >= col && ctx.colIndex < col + span) cells.push(cell.copy(cell.content));
        col += span;
      });
      rows.push(row.type.create(row.attrs, cells));
    });
    const next = table.type.create(table.attrs, rows);
    editor.view.dispatch(editor.state.tr.replaceWith(ctx.tablePos, ctx.tablePos + table.nodeSize, next));
    return;
  }
  if (action === 'add-row-end' || action === 'add-column-end') {
    const table = editor.state.doc.nodeAt(ctx.tablePos);
    if (!table?.lastChild || !table.firstChild?.lastChild) return;
    if (action === 'add-row-end') {
      focus(table.childCount - 1, 0);
      editor.chain().focus().addRowAfter().run();
    } else {
      let cols = 0;
      table.firstChild.forEach((cell) => {
        cols += cell.attrs.colspan || 1;
      });
      focus(0, Math.max(0, cols - 1));
      editor.chain().focus().addColumnAfter().run();
    }
  }
}

export function paintTableCells(
  editor: Editor,
  ctx: TableContext,
  scope: 'cell' | 'row' | 'column',
  kind: 'text' | 'background',
  value: string,
) {
  const positions =
    scope === 'cell'
      ? [ctx.cellPos]
      : scope === 'row'
        ? cellPositions(editor.state.doc, ctx.tablePos, { row: ctx.rowIndex })
        : cellPositions(editor.state.doc, ctx.tablePos, { col: ctx.colIndex });
  if (kind === 'background') setCellsAttr(editor, positions, 'background', value || null);
  else paintText(editor, positions, value);
}

export function alignTableCells(
  editor: Editor,
  ctx: TableContext,
  scope: 'cell' | 'row' | 'column',
  align: 'left' | 'center' | 'right' | null,
) {
  const positions =
    scope === 'cell'
      ? [ctx.cellPos]
      : scope === 'row'
        ? cellPositions(editor.state.doc, ctx.tablePos, { row: ctx.rowIndex })
        : cellPositions(editor.state.doc, ctx.tablePos, { col: ctx.colIndex });
  setCellsAttr(editor, positions, 'align', align);
}

export function moveTableRow(editor: Editor, tablePos: number, from: number, to: number) {
  if (from === to) return;
  const table = editor.state.doc.nodeAt(tablePos);
  if (!table) return;
  const rows: PmNode[] = [];
  table.forEach((row) => rows.push(row));
  const [moved] = rows.splice(from, 1);
  if (!moved) return;
  rows.splice(Math.max(0, Math.min(to, rows.length)), 0, moved);
  const next = table.type.create(table.attrs, rows);
  editor.view.dispatch(editor.state.tr.replaceWith(tablePos, tablePos + table.nodeSize, next));
}

export function moveTableColumn(editor: Editor, tablePos: number, from: number, to: number) {
  if (from === to) return;
  const table = editor.state.doc.nodeAt(tablePos);
  if (!table) return;
  const rows: PmNode[] = [];
  table.forEach((row) => {
    const cells: PmNode[] = [];
    row.forEach((cell) => cells.push(cell));
    const [moved] = cells.splice(from, 1);
    if (!moved) return;
    cells.splice(Math.max(0, Math.min(to, cells.length)), 0, moved);
    rows.push(row.type.create(row.attrs, cells));
  });
  const next = table.type.create(table.attrs, rows);
  editor.view.dispatch(editor.state.tr.replaceWith(tablePos, tablePos + table.nodeSize, next));
}
