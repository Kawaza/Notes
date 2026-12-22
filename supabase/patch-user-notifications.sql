-- Mention notifications delivered to a specific teammate.
-- Safe to re-run. After this, enable Realtime for public.user_notifications
-- if the publication alter below is skipped by your project.

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null default 'mention',
  content_kind text not null check (content_kind in ('note', 'task')),
  item_id uuid not null,
  folder_id uuid not null,
  post_title text not null default '',
  from_user_id uuid references auth.users (id) on delete set null,
  in_comment boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists user_notifications_recipient_idx
  on public.user_notifications (recipient_id, created_at desc);

alter table public.user_notifications enable row level security;

grant select, insert on public.user_notifications to authenticated;

drop policy if exists "Read own notifications" on public.user_notifications;
create policy "Read own notifications"
  on public.user_notifications for select
  to authenticated
  using (recipient_id = auth.uid());

drop policy if exists "Members send notifications" on public.user_notifications;
create policy "Members send notifications"
  on public.user_notifications for insert
  to authenticated
  with check (
    from_user_id = auth.uid()
    and public.is_company_member(company_id)
  );

alter table public.user_notifications replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.user_notifications;
exception
  when duplicate_object then null;
end $$;
