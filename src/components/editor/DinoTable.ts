import { mergeAttributes } from '@tiptap/core';
import { Table, TableCell, TableHeader } from '@tiptap/extension-table';

function withCellBackground<T extends typeof TableCell>(Base: T, tag: 'td' | 'th') {
  return Base.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        background: {
          default: null,
          parseHTML: (element: HTMLElement) => element.style.backgroundColor || null,
          renderHTML: () => ({}),
        },
      };
    },
    renderHTML({ node, HTMLAttributes }) {
      const background = node.attrs.background
        ? `background-color: ${node.attrs.background}`
        : '';
      const style = [HTMLAttributes.style, background].filter(Boolean).join('; ');
      const attrs = { ...HTMLAttributes };
      if (style) attrs.style = style;
      else delete attrs.style;
      return [tag, mergeAttributes(this.options.HTMLAttributes, attrs), 0];
    },
  });
}

export const DinoTableCell = withCellBackground(TableCell, 'td');
export const DinoTableHeader = withCellBackground(TableHeader, 'th');

/** Stock TipTap table (resize handles + cell selection). Chrome is rendered beside the editor. */
export const DinoTable = Table.configure({
  resizable: true,
  lastColumnResizable: true,
  cellMinWidth: 120,
  allowTableNodeSelection: true,
});
