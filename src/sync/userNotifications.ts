import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import { useNotificationStore } from '../store/notificationStore';
import { useCompanyStore } from '../store/companyStore';
import { useAuthStore } from '../store/authStore';
import { memberDisplayName } from '../utils/memberDisplayName';

export type MentionNotice = {
  recipientId: string;
  companyId: string;
  contentKind: 'note' | 'task';
  itemId: string;
  folderId: string;
  postTitle: string;
  fromUserId: string;
  inComment?: boolean;
};

type NotificationRow = {
  id: string;
  recipient_id: string;
  company_id: string;
  kind: string;
  content_kind: 'note' | 'task';
  item_id: string;
  folder_id: string;
  post_title: string;
  from_user_id: string | null;
  in_comment: boolean;
  created_at: string;
};

function labelFor(fromUserId: string | null, companyId: string): string {
  const userId = useAuthStore.getState().user?.id ?? null;
  if (!fromUserId || fromUserId === userId) return 'A teammate';
  const company = useCompanyStore.getState();
  return memberDisplayName(
    fromUserId,
    company.profilesByUserId,
    company.membersByCompany[companyId] ?? [],
    userId,
    useAuthStore.getState().profile,
  );
}

function applyRow(row: NotificationRow, silent: boolean) {
  if (row.kind !== 'mention') return;
  useNotificationStore.getState().pushWorkspaceMention({
    contentKind: row.content_kind === 'task' ? 'task' : 'note',
    itemId: row.item_id,
    folderId: row.folder_id,
    postTitle: row.post_title,
    fromUserId: row.from_user_id,
    fromLabel: labelFor(row.from_user_id, row.company_id),
    inComment: row.in_comment,
    silent,
  });
}

/** Tell mentioned teammates, even if they do not have the note open. */
export function sendMentionNotifications(notices: MentionNotice[]) {
  if (!supabase || notices.length === 0) return;
  void supabase
    .from('user_notifications')
    .insert(
      notices.map((notice) => ({
        recipient_id: notice.recipientId,
        company_id: notice.companyId,
        kind: 'mention',
        content_kind: notice.contentKind,
        item_id: notice.itemId,
        folder_id: notice.folderId,
        post_title: notice.postTitle,
        from_user_id: notice.fromUserId,
        in_comment: Boolean(notice.inComment),
      })),
    )
    .then(({ error }) => {
      if (error) console.error('Could not send mention notification', error);
    });
}

export function subscribeUserNotifications(userId: string): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  let channel: RealtimeChannel | null = null;

  void client
    .from('user_notifications')
    .select('*')
    .eq('recipient_id', userId)
    .order('created_at', { ascending: false })
    .limit(40)
    .then(({ data, error }) => {
      if (error) {
        console.error('Could not load mention notifications', error);
        return;
      }
      const rows = (data ?? []) as NotificationRow[];
      for (const row of rows) {
        const age = Date.now() - new Date(row.created_at).getTime();
        applyRow(row, age > 15 * 60 * 1000);
      }
    });

  channel = client
    .channel(`user-notifications-${userId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'user_notifications',
        filter: `recipient_id=eq.${userId}`,
      },
      (payload) => applyRow(payload.new as NotificationRow, false),
    )
    .subscribe();

  return () => {
    if (channel) void client.removeChannel(channel);
  };
}
