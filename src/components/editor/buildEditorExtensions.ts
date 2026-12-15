import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Link from '@tiptap/extension-link';
import { TextStyle } from '@tiptap/extension-text-style';
import { Color } from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import TableRow from '@tiptap/extension-table-row';
import { DinoTable, DinoTableCell, DinoTableHeader } from './DinoTable';
import NodeRange from '@tiptap/extension-node-range';
import { Extension } from '@tiptap/core';
import { createLowlight } from 'lowlight';
import { common } from 'lowlight';
import { NoteImage } from '../NoteImageExtension';
import { WorkspaceTaskMention } from '../WorkspaceTaskMentionExtension';
import { WorkspaceMemberMention } from '../WorkspaceMemberMentionExtension';
import { NoteComment } from '../NoteCommentExtension';
import { editorWideDropcursor } from '../../utils/editorWideDropcursor';
import { Callout } from './CalloutExtension';
import { CodeBlockSelectAll, createDinoCodeBlock } from './DinoCodeBlock';
import { EditorMarkdownInputRules } from './editorInputRules';
const lowlight = createLowlight(common);
if (lowlight.registered('xml')) {
  lowlight.registerAlias({ html: 'xml' });
}

const EditorWideDropcursor = Extension.create({
  name: 'editorWideDropcursor',
  addProseMirrorPlugins() {
    return [
      editorWideDropcursor({
        color: 'var(--color-primary)',
        width: 3,
        class: 'prose-editor-dropcursor',
      }),
    ];
  },
});

export function buildEditorExtensions(imagePreviewTouch: boolean) {
  return [
    StarterKit.configure({
      codeBlock: false,
      dropcursor: false,
      heading: { levels: [1, 2, 3] },
    }),
    createDinoCodeBlock(lowlight),
    CodeBlockSelectAll,
    Callout,
    DinoTable,
    TableRow,
    DinoTableHeader,
    DinoTableCell,
    TextStyle,
    Color.configure({ types: ['textStyle'] }),
    Highlight.extend({
      addAttributes() {
        return {
          ...this.parent?.(),
          color: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.getAttribute('data-color') || element.style.backgroundColor || null,
            renderHTML: (attributes: { color?: string | null }) => {
              if (!attributes.color) return {};
              return {
                'data-color': attributes.color,
                style: `background-color: ${attributes.color}; color: #000000`,
              };
            },
          },
        };
      },
    }).configure({ multicolor: true }),
    EditorMarkdownInputRules,
    NodeRange,
    Placeholder.configure({ placeholder: 'Type / for commands' }),
    TaskList,
    TaskItem.configure({ nested: true }),
    NoteImage.configure({
      inline: false,
      allowBase64: true,
      touchPreview: imagePreviewTouch,
      resize: imagePreviewTouch
        ? false
        : {
            enabled: true,
            directions: ['bottom-right', 'bottom-left', 'top-right', 'top-left'],
            minWidth: 80,
            minHeight: 80,
            alwaysPreserveAspectRatio: true,
          },
      HTMLAttributes: {
        class: 'editor-image',
        draggable: imagePreviewTouch ? 'false' : 'true',
      },
    }),
    Link.configure({
      openOnClick: true,
      autolink: true,
      linkOnPaste: true,
      defaultProtocol: 'https',
      HTMLAttributes: {
        class: 'note-link',
        rel: 'noopener noreferrer',
        target: '_blank',
      },
    }),
    WorkspaceTaskMention,
    WorkspaceMemberMention,
    NoteComment,
    EditorWideDropcursor,
  ];
}