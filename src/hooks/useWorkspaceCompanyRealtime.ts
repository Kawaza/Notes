import { useEffect } from 'react';
import { useCompanyStore } from '../store/companyStore';
import { fetchWorkspaceTaskById } from '../sync/companySync';
import { fetchWorkspaceNoteById } from '../sync/workspaceContentSync';
import { subscribeCompanyWorkspace } from '../sync/workspaceCompanyRealtime';
import { subscribeUserNotifications } from '../sync/userNotifications';
import { useAuthStore } from '../store/authStore';

let workspaceTreeRefreshTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleWorkspaceTreeRefresh() {
  if (workspaceTreeRefreshTimer) clearTimeout(workspaceTreeRefreshTimer);
  workspaceTreeRefreshTimer = setTimeout(() => {
    workspaceTreeRefreshTimer = null;
    void useCompanyStore.getState().refreshCompanies();
  }, 2000);
}

/** Push teammate workspace edits into the local company store. */
export function useWorkspaceCompanyRealtime(enabled: boolean) {
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const companyIdKey = useCompanyStore((s) =>
    s.companies
      .map((c) => c.id)
      .sort()
      .join('|'),
  );

  useEffect(() => {
    if (!enabled || !userId) return;
    return subscribeUserNotifications(userId);
  }, [enabled, userId]);

  useEffect(() => {
    if (!enabled || !companyIdKey) return;

    const companyIds = companyIdKey.split('|').filter(Boolean);
    const store = () => useCompanyStore.getState();

    const cleanups = companyIds.map((companyId) =>
      subscribeCompanyWorkspace(companyId, {
        onCompanyChange: (company) => store().applyRemoteCompany(company),
        onCompanyRemoved: (id) => store().removeRemoteCompany(id),
        onFolderUpsert: (folder) => {
          store().applyRemoteWorkspaceFolder(folder);
          scheduleWorkspaceTreeRefresh();
        },
        onFolderDelete: (folderId, folderCompanyId) => {
          store().removeRemoteWorkspaceFolder(folderId, folderCompanyId);
          scheduleWorkspaceTreeRefresh();
        },
        onTaskUpsert: (task) => {
          void fetchWorkspaceTaskById(task.id)
            .then((full) => store().applyRemoteWorkspaceTask(full ?? task))
            .catch(() => store().applyRemoteWorkspaceTask(task));
        },
        onTaskDelete: (taskId, folderId) => store().removeRemoteWorkspaceTask(taskId, folderId),
        onNoteChange: (noteId) => {
          void fetchWorkspaceNoteById(noteId).then((note) => {
            if (note) store().applyRemoteWorkspaceNote(note);
          });
        },
        onNoteDelete: (noteId, folderId) => store().removeRemoteWorkspaceNote(noteId, folderId),
      }),
    );

    return () => {
      for (const off of cleanups) off();
    };
  }, [enabled, companyIdKey]);
}
