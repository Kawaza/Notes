import { Extension, wrappingInputRule } from '@tiptap/core';

/** Markdown-style triggers aligned with BlockSuite habits. */
export const EditorMarkdownInputRules = Extension.create({
  name: 'editorMarkdownInputRules',
  addInputRules() {
    const bulletList = this.editor.schema.nodes.bulletList;
    const listItem = this.editor.schema.nodes.listItem;
    if (!bulletList || !listItem) return [];
    return [
      wrappingInputRule({
        find: /^\s*-\s$/,
        type: bulletList,
        keepMarks: true,
        keepAttributes: false,
        joinPredicate: () => false,
        getAttributes: () => ({}),
      }),
    ];
  },
});