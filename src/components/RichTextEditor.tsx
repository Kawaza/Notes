import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LightboxImage } from './ImageLightbox';
import { useEditor, EditorContent } from '@tiptap/react';
import DragHandle from '@tiptap/extension-drag-handle-react';
import {
  defaultComputePositionConfig,
  type NestedOptions,
} from '@tiptap/extension-drag-handle';

import {
  createEditorGutterGuardPlugin,
  editorGutterGuardKey,
  setGutterActive,
} from './EditorGutterGuardPlugin';
import type { Editor } from '@tiptap/core';
import { EditorCodeBlockLanguageAffix } from './EditorCodeBlockLanguageAffix';
import { EditorCalloutColorAffix } from './editor/EditorCalloutColorAffix';
import { Plus, GripVertical } from 'lucide-react';
import type { NoteAttachment } from '../types';
import { hydrateNoteHtmlContent } from '../utils/noteImageStorage';
import { hydrateWorkspaceTaskMentionsInHtml } from '../utils/workspaceTaskMentionHtml';
import type { TaskLinkSuggestion } from '../types/taskLink';
import { LinkDialog } from './LinkDialog';
import { CommentDialog } from './CommentDialog';
import { CommentThreadPanel } from './CommentThreadPanel';
import { useAuthStore } from '../store/authStore';
import { useCompanyStore } from '../store/companyStore';
import { profileFullName } from '../types/profile';
import {
  captureMobileEditorScroll,
  createMobileEditorScrollGuard,
  isKeyboardLikelyOpen,
  isTaskCheckboxLabelTarget,
  restoreMobileEditorScroll,
  scrollMobileSelectionIntoView,
} from '../utils/mobileEditorScroll';
import { editorHtmlEquivalent } from '../utils/editorHtml';
import type { MemberMentionSuggestion } from '../types/memberMention';
import { resolveMentionedUserIdsFromText } from '../utils/workspaceContentNotifications';
import { useMemberMentionSuggestions } from '../hooks/useMemberMentionSuggestions';
import {
  getNoteCommentAtPos,
  newCommentReplyId,
  readRepliesFromAttrs,
  serializeNoteCommentReplies,
  type NoteCommentMarkAttrs,
  type NoteCommentReply,
} from '../utils/noteCommentThread';
import { clearEditorDropcursor } from '../utils/editorBlockDrag';
import { buildEditorExtensions } from './editor/buildEditorExtensions';
import {
  EditorInsertMenuPanel,
  getSlashInsertMenu,
  insertMenuAnchor,
  type InsertBlockItem,
} from './editor/insertBlockCatalog';
import { EditorFormattingBubble } from './editor/EditorFormattingBubble';
import { EditorTableChrome } from './editor/EditorTableChrome';
import { EditorDragContextMenu } from './editor/EditorDragContextMenu';
import { EditorFloatingMenu } from './editor/EditorFloatingMenu';
import { findActiveMemberMention, filterMemberMentionOptions } from '../utils/memberMentionText';
import { MemberMentionMenu } from './MemberMentionMenu';
const EDITOR_GUTTER_LEFT_PX = -10;
const EDITOR_GUTTER_ROW_HEIGHT_PX = 28;

const EDITOR_DRAG_HANDLE_NESTED: NestedOptions = {
  defaultRules: true,
  edgeDetection: 'none',
  rules: [
    {
      id: 'excludeListWrapper',
      evaluate: ({ node }) =>
        ['bulletList', 'orderedList', 'taskList'].includes(node.type.name) ? 1000 : 0,
    },
    {
      id: 'excludeParagraphInListItem',
      evaluate: ({ node, parent }) =>
        parent?.type.name === 'listItem' && node.type.name === 'paragraph' ? 1000 : 0,
    },
  ],
};

function placeMobileBlockGutter(
  editor: Editor,
  posRef: { current: number | null },
  typeRef: { current: string | null },
) {
  if (!window.matchMedia('(max-width: 767px)').matches) return;
  const { $from } = editor.state.selection;
  const pos = $from.depth >= 1 ? $from.before(1) : 0;
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return;
  posRef.current = pos;
  typeRef.current = node.type.name;
  const blockEl = gutterBlockElement(editor.view, pos, node.type.name);
  const gutter = editor.view.dom.parentElement?.querySelector('.editor-drag-gutter') as HTMLElement | null;
  if (!blockEl || !gutter) return;
  const parent = (gutter.offsetParent as HTMLElement | null) ?? gutter.parentElement;
  if (!parent) return;
  const blockRect = blockEl.getBoundingClientRect();
  const parentRect = parent.getBoundingClientRect();
  const gutterH = 28;
  const top = blockRect.top - parentRect.top + Math.max(0, (Math.min(blockRect.height, 32) - gutterH) / 2);
  gutter.style.top = `${Math.max(0, top)}px`;
  gutter.style.visibility = 'visible';
  gutter.style.pointerEvents = 'auto';
  gutter.dataset.gutterActive = 'true';
}

function textPosForBlockInsert(doc: Editor['state']['doc'], blockPos: number): number {
  const node = doc.nodeAt(blockPos);
  if (!node) return blockPos;
  return blockPos + 1;
}

function outerEditorBlockDom(view: Editor['view'], dom: HTMLElement): HTMLElement {
  let el: HTMLElement = dom;
  while (el.parentElement && el.parentElement !== view.dom) {
    el = el.parentElement;
  }
  return el;
}

function gutterBlockElement(view: Editor['view'], pos: number, blockType: string): HTMLElement | null {
  const raw = view.nodeDOM(pos);
  if (!(raw instanceof HTMLElement)) return null;
  if (blockType === 'listItem' || blockType === 'taskItem') {
    const li = raw.closest('li');
    return li instanceof HTMLElement ? li : raw;
  }
  if (blockType === 'horizontalRule') {
    if (raw.matches('hr')) return raw;
    const hr = raw.querySelector('hr');
    if (hr instanceof HTMLElement) return hr;
  }
  return outerEditorBlockDom(view, raw);
}

function virtualGutterRect(blockEl: HTMLElement, blockType: string): DOMRect {
  const rect = blockEl.getBoundingClientRect();
  if (blockType === 'image') {
    return new DOMRect(rect.left, rect.top, rect.width, rect.height);
  }
  const gutterH = EDITOR_GUTTER_ROW_HEIGHT_PX;
  const top = rect.top + Math.max(0, (rect.height - gutterH) / 2);
  return new DOMRect(rect.left, top, rect.width, gutterH);
}

function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

interface RichTextEditorProps {
  noteId: string;
  content: string;
  onUpdate: (html: string) => void;
  onAddAttachment: (file: File) => Promise<NoteAttachment | null>;
  onFileClick: () => void;
  onEditorReady?: (editor: Editor) => void;
  compact?: boolean;
  /** Tap embedded images to preview (mobile); disables drag/select on images. */
  onPreviewImage?: (image: LightboxImage) => void;
  attachments?: NoteAttachment[];
  taskLinkSuggestions?: TaskLinkSuggestion[];
  onOpenTaskLink?: (taskId: string, folderId: string, kind: 'workspace' | 'personal') => void;
  memberMentionSuggestions?: MemberMentionSuggestion[];
  memberMentionCompanyId?: string | null;
}

export function RichTextEditor({
  noteId,
  content,
  onUpdate,
  onAddAttachment,
  onFileClick,
  onEditorReady,
  compact: _compact,
  onPreviewImage,
  attachments = [],
  taskLinkSuggestions = [],
  onOpenTaskLink,
  memberMentionSuggestions = [],
  memberMentionCompanyId = null,
}: RichTextEditorProps) {
  const resolvedMemberMentions = useMemberMentionSuggestions(
    noteId,
    memberMentionSuggestions,
    memberMentionCompanyId,
  );
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [commentDialogOpen, setCommentDialogOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentDialogTitle, setCommentDialogTitle] = useState<string | undefined>();
  const commentEditTargetRef = useRef<{
    from: number;
    to: number;
    replyId?: string;
  } | null>(null);
  const [commentThread, setCommentThread] = useState<{
    from: number;
    to: number;
    top: number;
    left: number;
  } | null>(null);
  const [commentThreadRevision, setCommentThreadRevision] = useState(0);
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);
  const [insertMenu, setInsertMenu] = useState<{
    slashFrom: number | null;
    filter: string;
    caretTop: number;
    caretBottom: number;
    left: number;
  } | null>(null);
  const insertMenuPinnedRef = useRef(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const dragBlockPosRef = useRef<number | null>(null);
  const dragBlockTypeRef = useRef<string | null>(null);
  const gutterHoverRef = useRef<{ pos: number; type: string } | null>(null);
  const [taskMention, setTaskMention] = useState<{
    query: string;
    from: number;
    caretTop: number;
    caretBottom: number;
    left: number;
  } | null>(null);
  const [memberMention, setMemberMention] = useState<{
    query: string;
    from: number;
    caretTop: number;
    caretBottom: number;
    left: number;
  } | null>(null);
  const [memberMentionIndex, setMemberMentionIndex] = useState(0);
  const [dragMenu, setDragMenu] = useState<{ pos: number; top: number; left: number } | null>(null);
  const [linkDialogUrl, setLinkDialogUrl] = useState('');
  const onAddAttachmentRef = useRef(onAddAttachment);
  onAddAttachmentRef.current = onAddAttachment;

  const editorRef = useRef<Editor | null>(null);
  const lastEmittedHtmlRef = useRef<string | null>(null);
  const suppressExternalSyncUntilRef = useRef(0);

  const dragHandleComputeConfig = useMemo(() => ({ ...defaultComputePositionConfig }), []);

  const getDragHandleVirtualElement = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return null;
    const pos = dragBlockPosRef.current;
    const blockType = dragBlockTypeRef.current ?? '';
    if (pos == null) return null;
    const blockEl = gutterBlockElement(ed.view, pos, blockType);
    if (!blockEl) return null;
    return {
      getBoundingClientRect: () => virtualGutterRect(blockEl, blockType),
    };
  }, []);
  const mobileTaskScrollHoldRef = useRef<ReturnType<typeof captureMobileEditorScroll>>(null);
  const prevNoteIdRef = useRef(noteId);
  const onPreviewImageRef = useRef(onPreviewImage);
  onPreviewImageRef.current = onPreviewImage;
  const imageTapRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const imagePreviewTouch = Boolean(onPreviewImage);
  const taskLinkSuggestionsRef = useRef(taskLinkSuggestions);
  taskLinkSuggestionsRef.current = taskLinkSuggestions;
  const onOpenTaskLinkRef = useRef(onOpenTaskLink);
  onOpenTaskLinkRef.current = onOpenTaskLink;

  const editorHtml = useMemo(() => {
    const base = hydrateNoteHtmlContent(content, attachments);
    const ws = taskLinkSuggestions.filter((t) => t.kind === 'workspace');
    const personal = taskLinkSuggestions.filter((t) => t.kind === 'personal');
    return hydrateWorkspaceTaskMentionsInHtml(
      base,
      ws.map((t) => ({ id: t.id, title: t.title, folderId: t.folderId })),
      personal,
    );
  }, [content, attachments, taskLinkSuggestions]);

  const extensions = useMemo(
    () => buildEditorExtensions(imagePreviewTouch),
    [imagePreviewTouch],
  );

  const refreshInsertMenu = useCallback((ed: Editor) => {
    const slash = getSlashInsertMenu(ed);
    if (slash) {
      insertMenuPinnedRef.current = false;
      setInsertMenu({
        slashFrom: slash.slashFrom,
        filter: slash.filter,
        caretTop: slash.caretTop,
        caretBottom: slash.caretBottom,
        left: slash.left,
      });
      return;
    }
    if (!insertMenuPinnedRef.current) {
      setInsertMenu(null);
    }
  }, []);

  const refreshMemberMentionMenu = useCallback((ed: Editor) => {
    const { from } = ed.state.selection;
    const start = Math.max(0, from - 80);
    const textBefore = ed.state.doc.textBetween(start, from, '\n', '\0');
    const active = findActiveMemberMention(textBefore, textBefore.length);
    if (!active) {
      setMemberMention(null);
      return;
    }
    const coords = ed.view.coordsAtPos(from);
    setMemberMention({
      query: active.query,
      from: from - (textBefore.length - active.replaceFrom),
      caretTop: coords.top,
      caretBottom: coords.bottom,
      left: coords.left,
    });
    setMemberMentionIndex(0);
  }, []);

  const refreshTaskMentionMenu = useCallback((ed: Editor) => {
    const { from } = ed.state.selection;
    const lookback = 48;
    const start = Math.max(0, from - lookback);
    const textBefore = ed.state.doc.textBetween(start, from, '\n', '\0');
    const lower = textBefore.toLowerCase();
    const trigger = lower.lastIndexOf('task:');
    if (trigger === -1) {
      setTaskMention(null);
      return;
    }
    const query = textBefore.slice(trigger + 5);
    if (/\s/.test(query)) {
      setTaskMention(null);
      return;
    }
    const coords = ed.view.coordsAtPos(from);
    setTaskMention({
      query: query.toLowerCase(),
      from: from - query.length - 5,
      caretTop: coords.top,
      caretBottom: coords.bottom,
      left: coords.left,
    });
  }, []);

  const insertTaskLinkMention = useCallback(
    (task: TaskLinkSuggestion) => {
      const ed = editorRef.current;
      if (!ed || !taskMention) return;
      const attrs =
        task.kind === 'personal'
          ? {
              personalTaskId: task.id,
              taskId: null,
              taskTitle: task.title,
              folderId: task.folderId,
            }
          : {
              taskId: task.id,
              personalTaskId: null,
              taskTitle: task.title,
              folderId: task.folderId,
            };
      ed
        .chain()
        .focus()
        .deleteRange({ from: taskMention.from, to: ed.state.selection.from })
        .insertContent({
          type: 'workspaceTaskMention',
          attrs,
        })
        .insertContent(' ')
        .run();
      setTaskMention(null);
    },
    [taskMention],
  );

  const insertImageFile = useCallback(
    async (
      file: File,
      view?: {
        posAtCoords: (coords: { left: number; top: number }) => { pos: number } | null;
        state: { selection: { from: number } };
      },
      coords?: { left: number; top: number },
    ) => {
      if (!file.type.startsWith('image/')) return false;
      const attachment = await onAddAttachmentRef.current(file);
      if (!attachment) return false;

      const ed = editorRef.current;
      if (!ed) return false;

      const pos =
        view && coords
          ? view.posAtCoords({ left: coords.left, top: coords.top })?.pos ?? view.state.selection.from
          : ed.state.selection.from;

      ed.chain()
        .focus()
        .insertContentAt(pos, {
          type: 'image',
          attrs: {
            src: attachment.dataUrl,
            alt: file.name,
            attachmentId: attachment.id,
          },
        })
        .run();
      return true;
    },
    [],
  );

  const editor = useEditor({
    immediatelyRender: false,
    extensions,
    content: editorHtml,
    editorProps: {
      attributes: {
        class:
          'prose-editor editor-prose-inset focus:outline-none min-h-[300px] max-md:min-h-[180px] pr-1',
        spellcheck: 'true',
      },
      // On mobile we scroll the note pane ourselves (keyboard-aware).
      handleScrollToSelection: () => !window.matchMedia('(max-width: 767px)').matches,
      handleClick(_view, pos, event) {
        const ed = editorRef.current;
        if (!ed) return false;
        const target = event.target;
        if (target instanceof Element && target.closest('.note-comment')) {
          const found = getNoteCommentAtPos(ed, pos);
          const text = found?.attrs.comment?.trim();
          if (found && text) {
            event.preventDefault();
            const commentEl = target.closest('.note-comment');
            const rect =
              commentEl instanceof HTMLElement
                ? commentEl.getBoundingClientRect()
                : { bottom: event.clientY, left: event.clientX };
            setCommentThread({
              from: found.from,
              to: found.to,
              top: rect.bottom + 6,
              left: rect.left,
            });
            return true;
          }
        }
        return false;
      },
      handleClickOn(_view, _pos, node, _nodePos, event) {
        if (node.type.name === 'workspaceTaskMention') {
          event.preventDefault();
          const personalTaskId = node.attrs.personalTaskId as string | null;
          const taskId = node.attrs.taskId as string | null;
          const folderId = node.attrs.folderId as string;
          if (personalTaskId) {
            onOpenTaskLinkRef.current?.(personalTaskId, folderId, 'personal');
            return true;
          }
          if (taskId && folderId) onOpenTaskLinkRef.current?.(taskId, folderId, 'workspace');
          return true;
        }
        if (!onPreviewImageRef.current || node.type.name !== 'image') return false;
        event.preventDefault();
        onPreviewImageRef.current({
          src: node.attrs.src as string,
          alt: (node.attrs.alt as string) || 'Note image',
          attachmentId: (node.attrs.attachmentId as string | null) ?? null,
        });
        return true;
      },
      handleDOMEvents: {
        touchstart: (view, event) => {
          if (!isTaskCheckboxLabelTarget(event.target)) {
            if (onPreviewImageRef.current && event.target instanceof Element) {
              const img = event.target.closest('img.editor-image, .prose-editor img');
              if (img instanceof HTMLImageElement) {
                const touch = event.touches[0];
                if (touch) {
                  imageTapRef.current = {
                    x: touch.clientX,
                    y: touch.clientY,
                    t: Date.now(),
                  };
                }
              }
            }
            return false;
          }
          mobileTaskScrollHoldRef.current = captureMobileEditorScroll(view.dom);
          if (!isKeyboardLikelyOpen()) {
            event.preventDefault();
          }
          return false;
        },
        touchend: (_view, event) => {
          const pending = imageTapRef.current;
          imageTapRef.current = null;
          if (!pending || !onPreviewImageRef.current) return false;
          const touch = event.changedTouches[0];
          if (!touch) return false;
          if (Math.hypot(touch.clientX - pending.x, touch.clientY - pending.y) > 14) {
            return false;
          }
          if (Date.now() - pending.t > 650) return false;
          const target = event.target;
          if (!(target instanceof Element)) return false;
          const img = target.closest('img.editor-image, .prose-editor img');
          if (!(img instanceof HTMLImageElement)) return false;
          event.preventDefault();
          onPreviewImageRef.current({
            src: img.currentSrc || img.src,
            alt: img.alt || 'Note image',
            attachmentId: img.getAttribute('data-attachment-id'),
          });
          return true;
        },
        mousedown: (view, event) => {
          if (!isTaskCheckboxLabelTarget(event.target)) return false;
          mobileTaskScrollHoldRef.current = captureMobileEditorScroll(view.dom);
          if (!isKeyboardLikelyOpen()) {
            event.preventDefault();
          }
          return false;
        },
      },
      handleDrop: (view, event, _slice, moved) => {
        // Internal drags (e.g. repositioning an image) must not create new attachments.
        if (moved) return false;

        const files = Array.from(event.dataTransfer?.files ?? []);
        if (!files.length) return false;

        event.preventDefault();
        void (async () => {
          for (const file of files) {
            if (file.type.startsWith('image/')) {
              await insertImageFile(file, view, { left: event.clientX, top: event.clientY });
            } else {
              await onAddAttachmentRef.current(file);
            }
          }
        })();
        return true;
      },
    },
    onSelectionUpdate: ({ editor: ed }) => {
      refreshTaskMentionMenu(ed);
      refreshMemberMentionMenu(ed);
      refreshInsertMenu(ed);
      placeMobileBlockGutter(ed, dragBlockPosRef, dragBlockTypeRef);
    },
    onUpdate: ({ editor: ed }) => {
      refreshTaskMentionMenu(ed);
      refreshMemberMentionMenu(ed);
      refreshInsertMenu(ed);
      placeMobileBlockGutter(ed, dragBlockPosRef, dragBlockTypeRef);
      const html = ed.getHTML();
      lastEmittedHtmlRef.current = html;
      suppressExternalSyncUntilRef.current = Date.now() + 800;
      onUpdate(html);
    },
  });

  editorRef.current = editor;

  const memberMentionOptions = useMemo(
    () => (memberMention ? filterMemberMentionOptions(resolvedMemberMentions, memberMention.query) : []),
    [memberMention, resolvedMemberMentions],
  );

  useEffect(() => {
    if (!memberMention) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopPropagation();
        setMemberMentionIndex((index) =>
          memberMentionOptions.length === 0 ? 0 : (index + 1) % memberMentionOptions.length,
        );
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        setMemberMentionIndex((index) =>
          memberMentionOptions.length === 0
            ? 0
            : (index - 1 + memberMentionOptions.length) % memberMentionOptions.length,
        );
      } else if (event.key === 'Escape') {
        event.preventDefault();
        setMemberMention(null);
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        const member = memberMentionOptions[memberMentionIndex];
        if (!member) return;
        event.preventDefault();
        event.stopPropagation();
        const ed = editorRef.current;
        if (!ed) return;
        ed.chain()
          .focus()
          .deleteRange({ from: memberMention.from, to: ed.state.selection.from })
          .insertContent({
            type: 'workspaceMemberMention',
            attrs: { userId: member.userId, memberLabel: member.label },
          })
          .insertContent(' ')
          .run();
        setMemberMention(null);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [memberMention, memberMentionOptions, memberMentionIndex]);

  const taskMentionOptions = useMemo(() => {
    if (!taskMention) return [];
    const q = taskMention.query;
    return taskLinkSuggestions
      .filter((t) => !q || t.title.toLowerCase().includes(q))
      .slice(0, 8);
  }, [taskMention, taskLinkSuggestions]);

  useEffect(() => {
    if (!memberMentionCompanyId) return;
    void useCompanyStore.getState().loadCompanyMembers(memberMentionCompanyId);
  }, [memberMentionCompanyId]);

  useEffect(() => {
    if (editor) onEditorReady?.(editor);
  }, [editor, onEditorReady]);

  useEffect(() => {
    if (!editor) return;

    if (prevNoteIdRef.current !== noteId) {
      prevNoteIdRef.current = noteId;
      lastEmittedHtmlRef.current = null;
      editor.commands.setContent(editorHtml || '', { emitUpdate: false });
      return;
    }

    if (Date.now() < suppressExternalSyncUntilRef.current) {
      return;
    }

    if (
      editorHtml === lastEmittedHtmlRef.current ||
      editorHtmlEquivalent(editorHtml, editor.getHTML()) ||
      editorHtmlEquivalent(editorHtml, lastEmittedHtmlRef.current ?? '')
    ) {
      return;
    }

    const scrollEl = editor.view.dom.closest('.mobile-editor-scroll') as HTMLElement | null;
    const scrollTop = scrollEl?.scrollTop ?? null;

    editor.commands.setContent(editorHtml || '', { emitUpdate: false });

    if (scrollEl && scrollTop !== null) {
      requestAnimationFrame(() => {
        scrollEl.scrollTop = scrollTop;
      });
    }
  }, [noteId, editorHtml, editor]);

  useEffect(() => {
    if (!editor) return;

    const scrollEl = editor.view.dom.closest('.mobile-editor-scroll') as HTMLElement | null;
    const guard = createMobileEditorScrollGuard(scrollEl);

    const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      const hold = mobileTaskScrollHoldRef.current;
      if (!hold || !transaction.docChanged) return;
      mobileTaskScrollHoldRef.current = null;
      if (isKeyboardLikelyOpen()) return;
      restoreMobileEditorScroll(editor.view.dom, hold, { blurFocus: true });
    };

    let raf = 0;
    const scheduleScroll = () => {
      if (guard.shouldSkipAutoScroll()) return;
      if (!isKeyboardLikelyOpen()) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => scrollMobileSelectionIntoView(editor));
    };

    editor.on('transaction', onTransaction);
    editor.on('focus', scheduleScroll);

    return () => {
      cancelAnimationFrame(raf);
      guard.dispose();
      editor.off('transaction', onTransaction);
      editor.off('focus', scheduleScroll);
    };
  }, [editor]);

  const applyLink = (rawUrl: string) => {
    if (!editor) return;
    const url = normalizeUrl(rawUrl);
    if (!url) {
      editor.chain().focus().unsetLink().run();
      return;
    }

    const { empty } = editor.state.selection;
    if (empty) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'text',
          text: url,
          marks: [{ type: 'link', attrs: { href: url } }],
        })
        .run();
      return;
    }

    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  };

  const openLinkDialog = () => {
    if (!editor) return;
    const previousUrl = editor.getAttributes('link').href as string | undefined;
    setLinkDialogUrl(previousUrl ?? '');
    setLinkDialogOpen(true);
  };

  const openPlusInsertMenu = useCallback(() => {
    if (!editor) return;
    const blockPos = dragBlockPosRef.current;
    const insertAt =
      blockPos != null
        ? textPosForBlockInsert(editor.state.doc, blockPos)
        : editor.state.selection.from;
    editor.chain().focus().setTextSelection(insertAt).run();
    insertMenuPinnedRef.current = true;
    const anchor = insertMenuAnchor(editor, insertAt);
    setInsertMenu({
      slashFrom: null,
      filter: '',
      caretTop: anchor.caretTop,
      caretBottom: anchor.caretBottom,
      left: anchor.left,
    });
  }, [editor]);

  const closeInsertMenu = useCallback(() => {
    insertMenuPinnedRef.current = false;
    setInsertMenu(null);
  }, []);

  useEffect(() => {
    if (!insertMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (target instanceof Element && target.closest('[data-editor-insert-menu], .editor-insert-menu')) return;
      closeInsertMenu();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [insertMenu, closeInsertMenu]);

  useEffect(() => {
    if (!editor) return;
    const guard = createEditorGutterGuardPlugin(
      () => gutterHoverRef.current,
      EDITOR_GUTTER_LEFT_PX,
    );
    const registerId = window.setTimeout(() => {
      if (!editor.isDestroyed) {
        editor.registerPlugin(guard);
      }
    }, 0);
    return () => {
      window.clearTimeout(registerId);
      if (!editor.isDestroyed) {
        editor.unregisterPlugin(editorGutterGuardKey);
      }
    };
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const parent = editor.view.dom.parentElement;
    const onLeave = (e: MouseEvent) => {
      const related = e.relatedTarget;
      if (related instanceof Node && parent?.contains(related)) return;
      if (related instanceof Element && related.closest('.editor-drag-gutter')) return;
      gutterHoverRef.current = null;
      dragBlockPosRef.current = null;
      dragBlockTypeRef.current = null;
      setGutterActive(editor, false);
    };
    editor.view.dom.addEventListener('mouseleave', onLeave);
    return () => editor.view.dom.removeEventListener('mouseleave', onLeave);
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const view = editor.view;
    const clearDropLine = () => clearEditorDropcursor(editor);
    const flushDropLine = () => {
      clearDropLine();
      requestAnimationFrame(clearDropLine);
      window.setTimeout(clearDropLine, 0);
      window.setTimeout(clearDropLine, 50);
    };
    document.addEventListener('dragend', flushDropLine);
    view.dom.addEventListener('drop', flushDropLine);
    return () => {
      document.removeEventListener('dragend', flushDropLine);
      view.dom.removeEventListener('drop', flushDropLine);
    };
  }, [editor]);

  const runInsertItem = useCallback(
    (item: InsertBlockItem) => {
      if (!editor) return;
      if (insertMenu?.slashFrom != null) {
        editor
          .chain()
          .focus()
          .deleteRange({ from: insertMenu.slashFrom, to: editor.state.selection.from })
          .run();
      }
      item.run(editor);
      closeInsertMenu();
    },
    [editor, insertMenu, closeInsertMenu],
  );

  const applyNoteCommentMark = useCallback(
    (from: number, to: number, patch: Partial<NoteCommentMarkAttrs>) => {
      if (!editor) return;
      const found = getNoteCommentAtPos(editor, from);
      const base: NoteCommentMarkAttrs = found?.attrs ?? {
        comment: null,
        authorName: null,
        authorUserId: null,
        mentionedUserIds: null,
        threadId: null,
        replies: null,
      };
      editor
        .chain()
        .setTextSelection({ from, to })
        .setMark('noteComment', { ...base, ...patch })
        .run();
      setCommentThreadRevision((n) => n + 1);
    },
    [editor],
  );

  const openCommentDialog = () => {
    if (!editor) return;
    if (editor.state.selection.empty) return;
    commentEditTargetRef.current = null;
    setCommentDialogTitle(undefined);
    const attrs = editor.getAttributes('noteComment');
    setCommentDraft((attrs.comment as string | undefined) ?? '');
    setCommentDialogOpen(true);
  };

  const saveComment = (text: string) => {
    if (!editor) return;
    const profile = useAuthStore.getState().profile;
    const authorName = profile ? profileFullName(profile) : 'You';
    const authorUserId = useAuthStore.getState().user?.id ?? null;
    const mentioned = resolveMentionedUserIdsFromText(text, resolvedMemberMentions);
    const mentionedUserIds = mentioned.length > 0 ? mentioned.join(',') : null;
    const target = commentEditTargetRef.current;

    if (target?.replyId) {
      const found = getNoteCommentAtPos(editor, target.from);
      if (!found) return;
      const replies = readRepliesFromAttrs(found.attrs);
      const nextReplies = replies.map((r) =>
        r.id === target.replyId
          ? {
              ...r,
              text,
              mentionedUserIds,
            }
          : r,
      );
      applyNoteCommentMark(target.from, target.to, {
        replies: serializeNoteCommentReplies(nextReplies),
      });
      commentEditTargetRef.current = null;
      setCommentDialogTitle(undefined);
      return;
    }

    if (target) {
      const found = getNoteCommentAtPos(editor, target.from);
      const threadId = found?.attrs.threadId ?? crypto.randomUUID();
      applyNoteCommentMark(target.from, target.to, {
        comment: text,
        authorName,
        authorUserId,
        mentionedUserIds,
        threadId,
        replies: found?.attrs.replies ?? null,
      });
      commentEditTargetRef.current = null;
      setCommentDialogTitle(undefined);
      return;
    }

    const existing = editor.getAttributes('noteComment');
    const threadId = (existing.threadId as string | undefined) || crypto.randomUUID();
    editor
      .chain()
      .focus()
      .extendMarkRange('noteComment')
      .setMark('noteComment', {
        comment: text,
        authorName,
        authorUserId,
        mentionedUserIds,
        threadId,
        replies: (existing.replies as string | undefined) ?? null,
      })
      .run();
    setCommentThreadRevision((n) => n + 1);
  };

  const removeComment = () => {
    const target = commentEditTargetRef.current;
    if (!editor) return;
    if (target) {
      editor
        .chain()
        .setTextSelection({ from: target.from, to: target.to })
        .unsetMark('noteComment')
        .run();
      setCommentThread(null);
    } else {
      editor.chain().focus().extendMarkRange('noteComment').unsetMark('noteComment').run();
    }
    commentEditTargetRef.current = null;
    setCommentThreadRevision((n) => n + 1);
  };

  const threadSnapshot = useMemo(() => {
    void commentThreadRevision;
    if (!editor || !commentThread) return null;
    const found = getNoteCommentAtPos(editor, commentThread.from);
    if (!found?.attrs.comment?.trim()) return null;
    return {
      from: found.from,
      to: found.to,
      attrs: found.attrs,
      replies: readRepliesFromAttrs(found.attrs),
    };
  }, [editor, commentThread, commentThreadRevision]);

  useEffect(() => {
    if (!editor || !commentThread) return;
    const bump = () => setCommentThreadRevision((n) => n + 1);
    editor.on('update', bump);
    return () => {
      editor.off('update', bump);
    };
  }, [editor, commentThread]);

  useEffect(() => {
    if (commentThread && !threadSnapshot) setCommentThread(null);
  }, [commentThread, threadSnapshot]);

  const postThreadReply = (text: string) => {
    if (!editor || !commentThread || !threadSnapshot) return;
    const profile = useAuthStore.getState().profile;
    const authorName = profile ? profileFullName(profile) : 'You';
    const authorUserId = useAuthStore.getState().user?.id ?? null;
    const mentioned = resolveMentionedUserIdsFromText(text, resolvedMemberMentions);
    const reply: NoteCommentReply = {
      id: newCommentReplyId(),
      text,
      authorName,
      authorUserId,
      mentionedUserIds: mentioned.length > 0 ? mentioned.join(',') : null,
      createdAt: new Date().toISOString(),
    };
    const nextReplies = [...threadSnapshot.replies, reply];
    const threadId = threadSnapshot.attrs.threadId ?? crypto.randomUUID();
    applyNoteCommentMark(threadSnapshot.from, threadSnapshot.to, {
      threadId,
      replies: serializeNoteCommentReplies(nextReplies),
    });
  };

  const deleteThreadReply = (replyId: string) => {
    if (!threadSnapshot) return;
    const nextReplies = threadSnapshot.replies.filter((r) => r.id !== replyId);
    applyNoteCommentMark(threadSnapshot.from, threadSnapshot.to, {
      replies: serializeNoteCommentReplies(nextReplies),
    });
  };

  const deleteThreadRoot = () => {
    if (!editor || !threadSnapshot) return;
    editor
      .chain()
      .setTextSelection({ from: threadSnapshot.from, to: threadSnapshot.to })
      .unsetMark('noteComment')
      .run();
    setCommentThread(null);
    setCommentThreadRevision((n) => n + 1);
  };

  const openEditThreadRoot = () => {
    if (!threadSnapshot) return;
    commentEditTargetRef.current = { from: threadSnapshot.from, to: threadSnapshot.to };
    setCommentDialogTitle('Edit comment');
    setCommentDraft(threadSnapshot.attrs.comment ?? '');
    setCommentDialogOpen(true);
  };

  const openEditThreadReply = (replyId: string) => {
    if (!threadSnapshot) return;
    const reply = threadSnapshot.replies.find((r) => r.id === replyId);
    if (!reply) return;
    commentEditTargetRef.current = {
      from: threadSnapshot.from,
      to: threadSnapshot.to,
      replyId,
    };
    setCommentDialogTitle('Edit reply');
    setCommentDraft(reply.text);
    setCommentDialogOpen(true);
  };

  return (
    <>
      <LinkDialog
        open={linkDialogOpen}
        initialUrl={linkDialogUrl}
        onSave={applyLink}
        onClose={() => setLinkDialogOpen(false)}
      />
      <CommentDialog
        open={commentDialogOpen}
        initialComment={commentDraft}
        title={commentDialogTitle}
        memberMentionSuggestions={resolvedMemberMentions}
        onSave={saveComment}
        onRemove={
          commentDraft && !commentEditTargetRef.current?.replyId ? removeComment : undefined
        }
        onClose={() => {
          setCommentDialogOpen(false);
          commentEditTargetRef.current = null;
          setCommentDialogTitle(undefined);
        }}
      />
      {commentThread && threadSnapshot && (
        <CommentThreadPanel
          open
          anchor={{ top: commentThread.top, left: commentThread.left }}
          root={{
            text: threadSnapshot.attrs.comment ?? '',
            authorName: threadSnapshot.attrs.authorName,
            authorUserId: threadSnapshot.attrs.authorUserId,
          }}
          replies={threadSnapshot.replies}
          currentUserId={currentUserId}
          onClose={() => setCommentThread(null)}
          onReply={postThreadReply}
          onEditRoot={openEditThreadRoot}
          onEditReply={openEditThreadReply}
          onDeleteRoot={deleteThreadRoot}
          onDeleteReply={deleteThreadReply}
          memberMentionSuggestions={resolvedMemberMentions}
        />
      )}

      {!editor ? (
        <div className="flex items-center justify-center min-h-[300px] text-sm text-muted-foreground">
          Loading editor...
        </div>
      ) : (
        <div ref={shellRef} className="relative editor-shell">
          <DragHandle
            editor={editor}
            nested={EDITOR_DRAG_HANDLE_NESTED}
            className="editor-drag-gutter"
            computePositionConfig={dragHandleComputeConfig}
            getReferencedVirtualElement={getDragHandleVirtualElement}
            onNodeChange={({ node, pos }) => {
              if (!node) return;
              const type = node.type.name;
              dragBlockPosRef.current = pos;
              dragBlockTypeRef.current = type;
              gutterHoverRef.current = { pos, type };
              setGutterActive(editor, true);
            }}
            onElementDragEnd={() => clearEditorDropcursor(editor)}
          >
            <div className="editor-block-gutter">
              <button
                type="button"
                draggable={false}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onDragStart={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  openPlusInsertMenu();
                }}
                className="editor-gutter-btn"
                title="Insert block"
                aria-label="Insert block"
              >
                <Plus size={16} strokeWidth={1.75} />
              </button>
              <span
                className="editor-gutter-drag"
                title="Drag to move, click for actions"
                aria-label="Drag block"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const pos = dragBlockPosRef.current;
                  if (pos == null) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  setDragMenu({ pos, top: rect.top, left: rect.right + 8 });
                }}
              >
                <GripVertical size={16} strokeWidth={1.75} />
              </span>
            </div>
          </DragHandle>

          <EditorFormattingBubble
            editor={editor}
            onOpenLinkDialog={openLinkDialog}
            onOpenCommentDialog={openCommentDialog}
          />
          <EditorTableChrome editor={editor} />

          <EditorCodeBlockLanguageAffix editor={editor} />
          <EditorCalloutColorAffix editor={editor} />

          {insertMenu && (
            <EditorInsertMenuPanel
              filter={insertMenu.filter}
              caretTop={insertMenu.caretTop}
              caretBottom={insertMenu.caretBottom}
              left={insertMenu.left}
              onInsertImage={onFileClick}
              onClose={closeInsertMenu}
              onPick={(item) => {
                if (item.id === 'image') {
                  if (insertMenu.slashFrom != null) {
                    editor
                      .chain()
                      .focus()
                      .deleteRange({ from: insertMenu.slashFrom, to: editor.state.selection.from })
                      .run();
                  }
                  closeInsertMenu();
                  onFileClick();
                  return;
                }
                runInsertItem(item);
              }}
            />
          )}

          {dragMenu && editor && (
            <EditorDragContextMenu
              editor={editor}
              blockPos={dragMenu.pos}
              top={dragMenu.top}
              left={dragMenu.left}
              onClose={() => setDragMenu(null)}
            />
          )}

          {memberMention && (
            <EditorFloatingMenu
              anchor={{
                top: memberMention.caretTop,
                bottom: memberMention.caretBottom,
                left: memberMention.left,
                right: memberMention.left,
              }}
              width={280}
              zIndex={300}
            >
            <MemberMentionMenu
              placement="inline"
              options={memberMentionOptions}
              activeIndex={memberMentionIndex}
              onPick={(member) => {
                const ed = editorRef.current;
                if (!ed) return;
                ed.chain()
                  .focus()
                  .deleteRange({ from: memberMention.from, to: ed.state.selection.from })
                  .insertContent({
                    type: 'workspaceMemberMention',
                    attrs: { userId: member.userId, memberLabel: member.label },
                  })
                  .insertContent(' ')
                  .run();
                setMemberMention(null);
              }}
            />
            </EditorFloatingMenu>
          )}

          {taskMention && (
            <EditorFloatingMenu
              anchor={{
                top: taskMention.caretTop,
                bottom: taskMention.caretBottom,
                left: taskMention.left,
                right: taskMention.left,
              }}
              width={280}
              zIndex={50}
              className="min-w-[200px] max-w-sm py-1 rounded-lg border border-border bg-background shadow-lg"
            >
              {taskMentionOptions.length === 0 ? (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  {taskLinkSuggestions.length === 0
                    ? 'No tasks found. Create a task in a folder or open a workspace folder.'
                    : 'No matching tasks'}
                </p>
              ) : (
                taskMentionOptions.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertTaskLinkMention(task);
                    }}
                    className="w-full px-3 py-2 text-left text-sm hover:bg-muted cursor-pointer truncate"
                  >
                    {task.title || 'Untitled task'}
                  </button>
                ))
              )}
            </EditorFloatingMenu>
          )}

          <EditorContent editor={editor} />
        </div>
      )}
    </>
  );
}

/** Insert image(s) from file picker at the current cursor. */
export async function insertImagesFromFiles(
  editor: Editor,
  files: File[],
  onAddAttachment: (file: File) => Promise<NoteAttachment | null>,
) {
  for (const file of files) {
    if (!file.type.startsWith('image/')) {
      await onAddAttachment(file);
      continue;
    }
    const attachment = await onAddAttachment(file);
    if (!attachment) continue;
    editor
      .chain()
      .focus()
      .insertContent({
        type: 'image',
        attrs: {
          src: attachment.dataUrl,
          alt: file.name,
          attachmentId: attachment.id,
        },
      })
      .run();
  }
}
