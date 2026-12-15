import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { CalloutNodeView } from './CalloutNodeView';
import { DEFAULT_CALLOUT_EMOJI } from './calloutConstants';

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      emoji: {
        default: DEFAULT_CALLOUT_EMOJI,
        parseHTML: (el) => el.getAttribute('data-emoji') ?? DEFAULT_CALLOUT_EMOJI,
        renderHTML: (attrs) => ({ 'data-emoji': attrs.emoji }),
      },
      background: {
        default: 'grey',
        parseHTML: (el) => el.getAttribute('data-background') ?? 'grey',
        renderHTML: (attrs) => ({ 'data-background': attrs.background }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="callout"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'callout', class: 'editor-callout' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutNodeView);
  },
});