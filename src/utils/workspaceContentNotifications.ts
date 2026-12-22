import { useAuthStore } from '../store/authStore';
import { useCompanyStore } from '../store/companyStore';
import { useNotificationStore } from '../store/notificationStore';
import type { WorkspaceNote, WorkspaceTask } from '../types/company';
import type { MemberMentionSuggestion } from '../types/memberMention';
import { membersWithCurrentUser } from './companyMembers';
import { memberDisplayName } from './memberDisplayName';
import { parseNoteCommentReplies } from './noteCommentThread';
import { sendMentionNotifications } from '../sync/userNotifications';

type ParsedComment = {
  key: string;
  authorUserId: string | null;
  mentionedUserIds: string[];
  text: string;
};

type ParsedContent = {
  memberMentionUserIds: string[];
  comments: ParsedComment[];
};

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids.filter(Boolean))];
}

function mentionMembersForCompany(companyId: string): MemberMentionSuggestion[] {
  const company = useCompanyStore.getState();
  const currentUserId = useAuthStore.getState().user?.id ?? null;
  const currentProfile = useAuthStore.getState().profile;
  const members = membersWithCurrentUser(
    company.membersByCompany[companyId] ?? [],
    companyId,
    currentUserId,
    currentProfile,
  );
  return members.map((m) => {
    const label = memberDisplayName(
      m.userId,
      company.profilesByUserId,
      members,
      currentUserId,
      currentProfile,
    ).replace(/ \(you\)$/i, '');
    return { userId: m.userId, label: label || `Member ${m.userId.slice(0, 8)}` };
  });
}

function htmlToPlainText(html: string): string {
  if (!html.trim() || typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return doc.body?.textContent ?? '';
}

function mentionIdsFromElement(
  el: Element,
  members: MemberMentionSuggestion[],
): string[] {
  const ids: string[] = [];
  const id = el.getAttribute('data-workspace-member-id')?.trim();
  if (id) ids.push(id);
  const label =
    el.getAttribute('data-workspace-member-label')?.trim() ||
    (el.textContent?.trim().startsWith('@') ? el.textContent.trim().slice(1) : '');
  if (label) ids.push(...resolveMentionedUserIdsFromText(`@${label}`, members));
  return ids;
}

function parseWorkspaceContentHtml(
  html: string,
  members: MemberMentionSuggestion[] = [],
): ParsedContent {
  if (!html.trim() || typeof DOMParser === 'undefined') {
    return { memberMentionUserIds: [], comments: [] };
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const memberMentionUserIds: string[] = [];
  for (const el of doc.querySelectorAll(
    '[data-workspace-member-id], [data-workspace-member-label], .workspace-member-mention',
  )) {
    memberMentionUserIds.push(...mentionIdsFromElement(el, members));
  }
  memberMentionUserIds.push(...resolveMentionedUserIdsFromText(htmlToPlainText(html), members));

  const comments: ParsedComment[] = [];
  for (const el of doc.querySelectorAll('[data-note-comment], .note-comment')) {
    const text = el.getAttribute('data-note-comment')?.trim() ?? el.textContent?.trim() ?? '';
    if (!text) continue;
    const authorUserId = el.getAttribute('data-comment-author-user-id')?.trim() || null;
    const rawMentioned = el.getAttribute('data-mentioned-user-ids')?.trim() ?? '';
    const mentionedUserIds = uniqueIds([
      ...(rawMentioned ? rawMentioned.split(',').map((s) => s.trim()).filter(Boolean) : []),
      ...resolveMentionedUserIdsFromText(text, members),
    ]);
    const threadId =
      el.getAttribute('data-comment-thread-id')?.trim() ||
      `${authorUserId ?? 'anon'}|${text.slice(0, 48)}`;
    comments.push({
      key: `${threadId}|root`,
      authorUserId,
      mentionedUserIds,
      text,
    });
    const rawReplies = el.getAttribute('data-comment-replies');
    for (const reply of parseNoteCommentReplies(rawReplies)) {
      const replyMentions = uniqueIds([
        ...(reply.mentionedUserIds
          ? reply.mentionedUserIds.split(',').map((s) => s.trim()).filter(Boolean)
          : []),
        ...resolveMentionedUserIdsFromText(reply.text, members),
      ]);
      comments.push({
        key: `${threadId}|${reply.id}`,
        authorUserId: reply.authorUserId,
        mentionedUserIds: replyMentions,
        text: reply.text,
      });
    }
  }

  return { memberMentionUserIds: uniqueIds(memberMentionUserIds), comments };
}

export function resolveMentionedUserIdsFromText(
  text: string,
  members: MemberMentionSuggestion[],
): string[] {
  const lower = text.toLowerCase();
  const found = new Set<string>();
  const sorted = [...members].sort((a, b) => b.label.length - a.label.length);
  for (const m of sorted) {
    const needle = `@${m.label}`.toLowerCase();
    if (needle.length > 1 && lower.includes(needle)) found.add(m.userId);
  }
  return [...found];
}

function pushNewCommentMentionNotifications(
  viewerId: string,
  prevComments: ParsedComment[],
  nextComments: ParsedComment[],
  input: {
    contentKind: 'note' | 'task';
    itemId: string;
    folderId: string;
    postTitle: string;
    defaultFromUserId: string | null;
    companyId: string;
    broadcast?: boolean;
  },
) {
  const prevByKey = new Map(prevComments.map((c) => [c.key, c]));
  for (const comment of nextComments) {
    const prevComment = prevByKey.get(comment.key);
    const prevMentioned = new Set(prevComment?.mentionedUserIds ?? []);
    const newlyMentioned = comment.mentionedUserIds.filter((id) => !prevMentioned.has(id));
    if (!viewerId || newlyMentioned.length === 0) continue;
    const actorId = useAuthStore.getState().user?.id;
    if (input.broadcast && actorId) {
      sendMentionNotifications(
        newlyMentioned
          .filter((id) => id !== actorId)
          .map((recipientId) => ({
            recipientId,
            companyId: input.companyId,
            contentKind: input.contentKind,
            itemId: input.itemId,
            folderId: input.folderId,
            postTitle: input.postTitle,
            fromUserId: actorId,
            inComment: true,
          })),
      );
    }
    if (!newlyMentioned.includes(viewerId)) continue;
    const fromUserId = comment.authorUserId ?? input.defaultFromUserId;
    useNotificationStore.getState().pushWorkspaceMention({
      contentKind: input.contentKind,
      itemId: input.itemId,
      folderId: input.folderId,
      postTitle: input.postTitle,
      fromUserId,
      fromLabel: fromLabelForUser(fromUserId, input.companyId),
      inComment: true,
    });
  }
}

/** True when comment/reply mention lists changed (ignores server revision timing). */
export function workspaceContentMentionsChanged(
  prevHtml: string,
  nextHtml: string,
  companyId?: string,
): boolean {
  const members = companyId ? mentionMembersForCompany(companyId) : [];
  const prev = parseWorkspaceContentHtml(prevHtml, members);
  const next = parseWorkspaceContentHtml(nextHtml, members);
  if (prevHtml === nextHtml) return false;
  if (prev.memberMentionUserIds.join('|') !== next.memberMentionUserIds.join('|')) return true;
  const prevKeys = new Map(prev.comments.map((c) => [c.key, c.mentionedUserIds.join('|')]));
  for (const c of next.comments) {
    const before = prevKeys.get(c.key);
    const after = c.mentionedUserIds.join('|');
    if (before !== after) return true;
    if (before === undefined && after) return true;
  }
  return prev.comments.length !== next.comments.length;
}

function fromLabelForUser(fromUserId: string | null, companyId: string): string {
  const userId = useAuthStore.getState().user?.id ?? null;
  if (!fromUserId || fromUserId === userId) return 'A teammate';
  const companyState = useCompanyStore.getState();
  const members = companyState.membersByCompany[companyId] ?? [];
  const profiles = companyState.profilesByUserId;
  const profile = useAuthStore.getState().profile;
  return memberDisplayName(fromUserId, profiles, members, userId, profile);
}

export function maybeNotifyWorkspaceNoteContent(
  existing: WorkspaceNote | undefined,
  note: WorkspaceNote,
  broadcast = false,
) {
  const userId = useAuthStore.getState().user?.id ?? null;
  if (!userId) return;

  const prevHtml = existing?.content ?? '';
  const nextHtml = note.content ?? '';
  if (prevHtml === nextHtml) return;

  const members = mentionMembersForCompany(note.companyId);
  const prev = parseWorkspaceContentHtml(prevHtml, members);
  const next = parseWorkspaceContentHtml(nextHtml, members);

  const prevMentions = new Set(prev.memberMentionUserIds);
  const newMentions = next.memberMentionUserIds.filter((id) => !prevMentions.has(id));
  const fromUserId = broadcast ? userId : note.createdBy;
  const fromLabel = fromLabelForUser(fromUserId, note.companyId);
  const title = note.title.trim() || 'Post';

  if (broadcast) {
    sendMentionNotifications(
      newMentions
        .filter((id) => id !== userId)
        .map((recipientId) => ({
          recipientId,
          companyId: note.companyId,
          contentKind: 'note' as const,
          itemId: note.id,
          folderId: note.folderId,
          postTitle: title,
          fromUserId: userId,
        })),
    );
  }

  if (newMentions.includes(userId)) {
    useNotificationStore.getState().pushWorkspaceMention({
      contentKind: 'note',
      itemId: note.id,
      folderId: note.folderId,
      postTitle: title,
      fromUserId,
      fromLabel,
    });
  }

  pushNewCommentMentionNotifications(userId, prev.comments, next.comments, {
    contentKind: 'note',
    itemId: note.id,
    folderId: note.folderId,
    postTitle: title,
    defaultFromUserId: fromUserId,
    companyId: note.companyId,
    broadcast,
  });
}

export function maybeNotifyWorkspaceTaskContent(
  existing: WorkspaceTask | undefined,
  task: WorkspaceTask,
  broadcast = false,
) {
  const userId = useAuthStore.getState().user?.id ?? null;
  if (!userId) return;

  const prevHtml = existing?.content ?? '';
  const nextHtml = task.content ?? '';
  if (prevHtml === nextHtml) return;

  const members = mentionMembersForCompany(task.companyId);
  const prev = parseWorkspaceContentHtml(prevHtml, members);
  const next = parseWorkspaceContentHtml(nextHtml, members);

  const prevMentions = new Set(prev.memberMentionUserIds);
  const newMentions = next.memberMentionUserIds.filter((id) => !prevMentions.has(id));
  const fromUserId = broadcast ? userId : task.createdBy;
  const fromLabel = fromLabelForUser(fromUserId, task.companyId);
  const title = task.title.trim() || 'Task';

  if (broadcast) {
    sendMentionNotifications(
      newMentions
        .filter((id) => id !== userId)
        .map((recipientId) => ({
          recipientId,
          companyId: task.companyId,
          contentKind: 'task' as const,
          itemId: task.id,
          folderId: task.folderId,
          postTitle: title,
          fromUserId: userId,
        })),
    );
  }

  if (newMentions.includes(userId)) {
    useNotificationStore.getState().pushWorkspaceMention({
      contentKind: 'task',
      itemId: task.id,
      folderId: task.folderId,
      postTitle: title,
      fromUserId,
      fromLabel,
    });
  }

  pushNewCommentMentionNotifications(userId, prev.comments, next.comments, {
    contentKind: 'task',
    itemId: task.id,
    folderId: task.folderId,
    postTitle: title,
    defaultFromUserId: fromUserId,
    companyId: task.companyId,
    broadcast,
  });
}
