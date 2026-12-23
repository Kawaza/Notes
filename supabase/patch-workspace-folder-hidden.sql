-- Hide workspace folders from the default list without archiving them.

alter table public.workspace_folders
  add column if not exists hidden boolean not null default false;

create index if not exists workspace_folders_hidden_idx
  on public.workspace_folders (company_id, hidden);
