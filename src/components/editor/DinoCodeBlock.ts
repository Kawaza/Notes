import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { Extension, mergeAttributes } from '@tiptap/core';
import { NodeSelection, TextSelection, type EditorState } from '@tiptap/pm/state';

function codeBlockTextRange(
  state: EditorState,
  typeName: string,
): { from: number; to: number } | null {
  const { selection } = state;
  if (selection instanceof NodeSelection && selection.node.type.name === typeName) {
    return { from: selection.from + 1, to: selection.to - 1 };
  }
  const $from = selection.$from;
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name !== typeName) continue;
    const from = $from.start(depth);
    const to = $from.end(depth);
    if (selection.from >= from && selection.to <= to) return { from, to };
  }
  return null;
}

/**
 * Runs before the editor's select-all shortcut. Inside a code block, Ctrl/Cmd+A
 * selects that block's text only.
 */
export const CodeBlockSelectAll = Extension.create({
  name: 'codeBlockSelectAll',
  priority: 2000,
  addKeyboardShortcuts() {
    return {
      'Mod-a': () =>
        this.editor.commands.command(({ state, dispatch }) => {
          const range = codeBlockTextRange(state, 'codeBlock');
          if (!range) return false;
          if (dispatch) {
            dispatch(
              state.tr.setSelection(TextSelection.create(state.doc, range.from, range.to)).scrollIntoView(),
            );
          }
          return true;
        }),
    };
  },
});

/** AFFiNE-style code block chrome (language affix is handled in React). */
export function createDinoCodeBlock(lowlight: ReturnType<typeof import('lowlight').createLowlight>) {
  return CodeBlockLowlight.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        collapsed: {
          default: false,
          parseHTML: (element: HTMLElement) => element.getAttribute('data-collapsed') === 'true',
          renderHTML: (attrs: { collapsed?: boolean }) =>
            attrs.collapsed ? { 'data-collapsed': 'true' } : {},
        },
      };
    },

    renderHTML({ node, HTMLAttributes }) {
      return [
        'pre',
        mergeAttributes(HTMLAttributes, {
          class: node.attrs.collapsed ? 'dino-code-block is-collapsed' : 'dino-code-block',
          'data-language': node.attrs.language ?? '',
        }),
        [
          'code',
          {
            class: node.attrs.language
              ? `language-${node.attrs.language}`
              : 'language-plaintext',
          },
          0,
        ],
      ];
    },
  }).configure({ lowlight, defaultLanguage: 'plaintext' });
}