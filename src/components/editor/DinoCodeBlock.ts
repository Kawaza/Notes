import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { mergeAttributes } from '@tiptap/core';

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