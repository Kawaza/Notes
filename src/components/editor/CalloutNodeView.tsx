import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { calloutBackgroundStyle } from './calloutConstants';

function editorIsDarkTheme(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

export function CalloutNodeView({ node, selected }: ReactNodeViewProps) {
  const dark = editorIsDarkTheme();
  const background = (node.attrs.background as string) || 'grey';
  const bg = calloutBackgroundStyle(background, dark);

  return (
    <NodeViewWrapper
      className={`editor-callout-wrapper my-2 ${selected ? 'ProseMirror-selectednode' : ''}`}
      data-type="callout"
    >
      <div
        className="editor-callout relative rounded-lg px-3 py-2 pr-24"
        style={{ background: bg }}
      >
        <div className="editor-callout-body min-w-0">
          <NodeViewContent className="editor-callout-content" />
        </div>
      </div>
    </NodeViewWrapper>
  );
}
