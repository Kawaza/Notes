import type { Editor } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';

export type TurnIntoOption =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'codeBlock'
  | 'callout';

function blocksCoveringSelection(doc: PmNode, from: number, to: number): { start: number; end: number; blocks: PmNode[] } {
  const blocks: PmNode[] = [];
  let start = -1;
  let end = -1;
  doc.forEach((node, offset) => {
    const nodeEnd = offset + node.nodeSize;
    if (nodeEnd <= from || offset >= to) return;
    if (start < 0) start = offset;
    end = nodeEnd;
    blocks.push(node);
  });
  if (start < 0) {
    return { start: from, end: to, blocks: [] };
  }
  return { start, end, blocks };
}

function textNode(schema: PmNode['type']['schema'], text: string) {
  return text ? schema.text(text) : null;
}

function paragraphFromText(schema: PmNode['type']['schema'], text: string) {
  return schema.nodes.paragraph!.create(null, textNode(schema, text));
}

function listFromText(schema: PmNode['type']['schema'], kind: 'bulletList' | 'orderedList' | 'taskList', text: string) {
  const lines = text.split('\n');
  const usable = lines.some((line) => line.trim()) ? lines : [''];
  const itemName = kind === 'taskList' ? 'taskItem' : 'listItem';
  const items = usable.map((line) => {
    const paragraph = paragraphFromText(schema, line);
    const attrs = itemName === 'taskItem' ? { checked: false } : null;
    return schema.nodes[itemName]!.create(attrs, paragraph);
  });
  return schema.nodes[kind]!.create(null, items);
}

function replacementFor(
  schema: PmNode['type']['schema'],
  target: TurnIntoOption,
  blocks: PmNode[],
  text: string,
): PmNode | null {
  if (target === 'paragraph') return paragraphFromText(schema, text);
  if (target === 'h1' || target === 'h2' || target === 'h3') {
    const level = target === 'h1' ? 1 : target === 'h2' ? 2 : 3;
    return schema.nodes.heading!.create({ level }, textNode(schema, text));
  }
  if (target === 'bulletList' || target === 'orderedList' || target === 'taskList') {
    return listFromText(schema, target, text);
  }
  if (target === 'codeBlock') {
    return schema.nodes.codeBlock!.create({ language: null }, textNode(schema, text));
  }
  if (target === 'callout') {
    const inner = blocks.flatMap((block) =>
      block.type.name === 'callout' ? [...block.content.content] : [block],
    );
    const content = inner.length > 0 ? inner : [paragraphFromText(schema, text)];
    return schema.nodes.callout!.create({ background: 'grey' }, content);
  }
  return null;
}

export function runTurnInto(editor: Editor, target: TurnIntoOption) {
  const { state } = editor;
  const { from, to, empty } = state.selection;
  const rangeTo = empty ? from + 1 : to;
  const { start, end, blocks } = blocksCoveringSelection(state.doc, from, rangeTo);
  if (!blocks.length || start < 0) return;
  const text = state.doc.textBetween(start, end, '\n');
  const next = replacementFor(state.schema, target, blocks, text);
  if (!next) return;
  editor.view.dispatch(state.tr.replaceWith(start, end, next).scrollIntoView());
}
