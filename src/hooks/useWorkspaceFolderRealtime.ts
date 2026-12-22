import { useEffect } from 'react';
import { useCompanyStore } from '../store/companyStore';
import { fetchWorkspaceTaskById } from '../sync/companySync';
import { fetchWorkspaceNoteById } from '../sync/workspaceContentSync';
import { subscribeWorkspaceFolder } from '../sync/workspaceFolderRealtime';

export function useWorkspaceFolderRealtime(folderId: string | null | undefined) {
  useEffect(() => {
    if (!folderId) return;

    const store = () => useCompanyStore.getState();
    return subscribeWorkspaceFolder(folderId, {
      onTaskUpsert: (task) => {
        void fetchWorkspaceTaskById(task.id)
          .then((full) => store().applyRemoteWorkspaceTask(full ?? task))
          .catch(() => store().applyRemoteWorkspaceTask(task));
      },
      onTaskDelete: (taskId, fid) => store().removeRemoteWorkspaceTask(taskId, fid),
      onNoteChange: (noteId) => {
        void fetchWorkspaceNoteById(noteId).then((note) => {
          if (note) store().applyRemoteWorkspaceNote(note);
        });
      },
      onNoteDelete: (noteId, fid) => store().removeRemoteWorkspaceNote(noteId, fid),
    });
  }, [folderId]);
}
