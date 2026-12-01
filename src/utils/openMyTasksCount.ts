import { isFolderArchived } from '../types';
import type { Folder, Note } from '../types';
import type { WorkspaceTask } from '../types/company';

function isOpenTask(note: Note): boolean {
  const status = note.workspaceTaskMeta?.status ?? note.personalTaskMeta?.status;
  return status !== 'complete';
}

/** Open (non-complete) tasks for the My Tasks badge — matches My Tasks → Open tab. */
export function countOpenMyTasks(
  notes: Note[],
  folders: Folder[],
  myAssignedTasks: WorkspaceTask[],
): number {
  const personal = notes.filter((n) => {
    if (!n.isTask || n.isCalendarBlock || !isOpenTask(n)) return false;
    const folder = folders.find((f) => f.id === n.folderId);
    return !isFolderArchived(folder);
  }).length;
  const shared = myAssignedTasks.filter((t) => !t.archived && t.status !== 'complete').length;
  return personal + shared;
}