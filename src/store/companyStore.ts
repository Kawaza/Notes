import { create } from 'zustand';
import { v4 as uuidv4 } from 'uuid';
import type { FolderSecretType, Note } from '../types';
import type { SecretFormData } from '../components/SecretDialog';
import type {
  Company,
  CompanyMember,
  WorkspaceFolder,
  WorkspaceFolderLink,
  WorkspaceFolderSecret,
  WorkspaceNote,
  WorkspaceTask,
  WorkspaceTaskStatus,
} from '../types/company';
import type { UserProfile } from '../types/profile';
import { fetchProfilesForUsers } from '../sync/profileSync';
import { ensureFreshSession } from '../sync/syncUtils';
import { supabase } from '../sync/supabaseClient';
import { useAuthStore } from './authStore';
import {
  parseWorkspaceFolderSelectionId,
  workspaceFolderArchiveSelectionId,
  workspaceFolderSelectionId,
  workspaceNoteSelectionId,
  workspaceTaskSelectionId,
} from '../types/company';
import {
  createCompany,
  createWorkspaceFolder,
  createWorkspaceTask,
  deleteWorkspaceTaskRow,
  fetchCompanyMembers,
  fetchMyAssignedWorkspaceTasks,
  fetchMyCompanies,
  fetchWorkspaceFolders,
  fetchWorkspaceTasks,
  joinCompanyByInvite,
  updateWorkspaceTaskRow,
} from '../sync/companySync';
import {
  createWorkspaceFolderLink,
  createWorkspaceFolderSecret,
  createWorkspaceNote,
  deleteWorkspaceFolderLinkRow,
  deleteWorkspaceFolderRow,
  deleteWorkspaceFolderSecretRow,
  deleteWorkspaceNoteRow,
  fetchWorkspaceFolderContent,
  notePatchFromUi,
  updateWorkspaceFolderLinkRow,
  updateWorkspaceFolderRow,
  updateWorkspaceFolderSecretRow,
  updateWorkspaceNoteRow,
} from '../sync/workspaceContentSync';
import {
  getWorkspaceNoteServerRevision,
  hasPendingWorkspaceNoteSave,
  overwriteWorkspaceNote,
  queueWorkspaceNotePersist,
  setWorkspaceNoteServerRevision,
} from '../sync/workspaceNotePersistence';
import { maybeNotifyWorkspaceTaskAssigned } from '../utils/workspaceTaskNotifications';
import {
  maybeNotifyWorkspaceNoteContent,
  maybeNotifyWorkspaceTaskContent,
  workspaceContentMentionsChanged,
} from '../utils/workspaceContentNotifications';

async function persistWorkspaceFolderLayout(
  patches: { id: string; order: number; parentId?: string | null }[],
) {
  try {
    const saved = await Promise.all(
      patches.map((patch) =>
        updateWorkspaceFolderRow(patch.id, {
          order: patch.order,
          ...(patch.parentId !== undefined ? { parentId: patch.parentId } : {}),
        }),
      ),
    );
    for (const folder of saved) {
      useCompanyStore.getState().applyRemoteWorkspaceFolder(folder);
    }
  } catch (err) {
    console.error(err);
    void useCompanyStore.getState().refreshCompanies();
  }
}

function companyIdForFolder(
  foldersByCompany: Record<string, WorkspaceFolder[]>,
  folderId: string,
): string | null {
  for (const [companyId, folders] of Object.entries(foldersByCompany)) {
    if (folders.some((f) => f.id === folderId)) return companyId;
  }
  return null;
}

const inFlightFolderLoads = new Set<string>();
let refreshCompaniesInFlight: Promise<void> | null = null;

function workspaceFolderMeta(
  foldersByCompany: Record<string, WorkspaceFolder[]>,
  folderId: string,
): WorkspaceFolder | null {
  for (const folders of Object.values(foldersByCompany)) {
    const hit = folders.find((f) => f.id === folderId);
    if (hit) return hit;
  }
  return null;
}

interface CompanyState {
  companies: Company[];
  archivedCompanies: Company[];
  membersByCompany: Record<string, CompanyMember[]>;
  profilesByUserId: Record<string, UserProfile>;
  foldersByCompany: Record<string, WorkspaceFolder[]>;
  tasksByFolder: Record<string, WorkspaceTask[]>;
  myAssignedTasks: WorkspaceTask[];
  notesByFolder: Record<string, WorkspaceNote[]>;
  linksByFolder: Record<string, WorkspaceFolderLink[]>;
  secretsByFolder: Record<string, WorkspaceFolderSecret[]>;
  workspaceNoteConflicts: Record<string, WorkspaceNote>;
  loading: boolean;
  error: string | null;
  refreshCompanies: () => Promise<void>;
  loadMyAssignedTasks: () => Promise<void>;
  createCompanyWorkspace: (name: string) => Promise<Company>;
  joinWithInviteCode: (code: string) => Promise<void>;
  leaveWorkspace: (companyId: string) => Promise<void>;
  removeWorkspaceMember: (companyId: string, memberUserId: string) => Promise<void>;
  reloadCompanyMembers: (companyId: string) => Promise<void>;
  deleteWorkspace: (companyId: string) => Promise<void>;
  restoreWorkspace: (companyId: string) => Promise<void>;
  purgeDeletedWorkspace: (companyId: string) => Promise<void>;
  createSharedFolder: (
    companyId: string,
    name: string,
    options?: { parentId?: string | null; isParent?: boolean },
  ) => Promise<WorkspaceFolder>;
  renameWorkspaceFolder: (folderId: string, name: string) => Promise<void>;
  reorderWorkspaceFolders: (companyId: string, folderIds: string[]) => void;
  moveWorkspaceFolder: (
    folderId: string,
    target: { parentId: string | null; insertBeforeId?: string },
  ) => void;
  deleteWorkspaceFolder: (folderId: string) => Promise<void>;
  loadFolderContent: (folderId: string) => Promise<void>;
  loadTasksForFolder: (folderId: string) => Promise<void>;
  createTaskInFolder: (
    companyId: string,
    folderId: string,
    options?: { title?: string; assigneeId?: string | null },
  ) => string;
  updateWorkspaceTask: (taskId: string, partial: Partial<Note> & { assigneeId?: string | null }) => void;
  patchWorkspaceTask: (
    taskId: string,
    patch: {
      assigneeId?: string | null;
      status?: WorkspaceTaskStatus;
      dueAt?: string | null;
      archived?: boolean;
    },
  ) => void;
  duplicateWorkspaceTask: (taskId: string) => string | null;
  archiveWorkspaceNote: (noteId: string) => Promise<void>;
  restoreWorkspaceNote: (noteId: string) => Promise<void>;
  archiveWorkspaceFolder: (folderId: string) => Promise<void>;
  restoreWorkspaceFolder: (folderId: string) => Promise<void>;
  hideWorkspaceFolder: (folderId: string) => Promise<void>;
  unhideWorkspaceFolder: (folderId: string) => Promise<void>;
  deleteWorkspaceTask: (taskId: string) => Promise<void>;
  getCompanyMembers: (companyId: string) => CompanyMember[];
  loadCompanyMembers: (companyId: string) => Promise<void>;
  createWorkspaceNoteInFolder: (folderId: string, title?: string) => string;
  updateWorkspaceNote: (noteId: string, partial: Partial<Note>) => void;
  applyRemoteWorkspaceNote: (note: WorkspaceNote) => void;
  applyRemoteCompany: (company: Company) => void;
  removeRemoteCompany: (companyId: string) => void;
  applyRemoteWorkspaceFolder: (folder: WorkspaceFolder) => void;
  removeRemoteWorkspaceFolder: (folderId: string, companyId: string) => void;
  applyRemoteWorkspaceTask: (task: WorkspaceTask) => void;
  removeRemoteWorkspaceTask: (taskId: string, folderId: string) => void;
  removeRemoteWorkspaceNote: (noteId: string, folderId: string) => void;
  setWorkspaceNoteConflict: (noteId: string, server: WorkspaceNote) => void;
  clearWorkspaceNoteConflict: (noteId: string) => void;
  resolveWorkspaceNoteLoadTheirs: (noteId: string) => void;
  resolveWorkspaceNoteKeepMine: (noteId: string) => void;
  deleteWorkspaceNote: (noteId: string) => Promise<void>;
  createWorkspaceLink: (folderId: string, title: string, url: string) => Promise<void>;
  updateWorkspaceLink: (linkId: string, patch: { title?: string; url?: string; pinned?: boolean }) => Promise<void>;
  deleteWorkspaceLink: (linkId: string, folderId: string) => Promise<void>;
  createWorkspaceSecret: (folderId: string, data: SecretFormData) => Promise<void>;
  updateWorkspaceSecret: (secretId: string, data: SecretFormData) => Promise<void>;
  deleteWorkspaceSecret: (secretId: string, folderId: string) => Promise<void>;
  getWorkspaceFolder: (folderId: string) => WorkspaceFolder | null;
  clear: () => void;
}

export const useCompanyStore = create<CompanyState>((set, get) => ({
  companies: [],
  archivedCompanies: [],
  membersByCompany: {},
  profilesByUserId: {},
  foldersByCompany: {},
  tasksByFolder: {},
  myAssignedTasks: [],
  notesByFolder: {},
  linksByFolder: {},
  secretsByFolder: {},
  workspaceNoteConflicts: {},
  loading: false,
  error: null,

  refreshCompanies: async () => {
    if (refreshCompaniesInFlight) return refreshCompaniesInFlight;
    refreshCompaniesInFlight = (async () => {
      set({ loading: true, error: null });
      try {
        await ensureFreshSession();
        const [companies, archivedCompanies] = await Promise.all([
          fetchMyCompanies(),
          import('../sync/companySync').then((m) => m.fetchDeletedCompaniesForOwner()),
        ]);
        const foldersByCompany: Record<string, WorkspaceFolder[]> = {};
        const membersByCompany: Record<string, CompanyMember[]> = {};
        await Promise.all(
          companies.map(async (c) => {
            foldersByCompany[c.id] = await fetchWorkspaceFolders(c.id);
            membersByCompany[c.id] = await fetchCompanyMembers(c.id);
          }),
        );
        const userIds = new Set<string>();
        for (const members of Object.values(membersByCompany)) {
          for (const m of members) userIds.add(m.userId);
        }
        const profiles = await fetchProfilesForUsers([...userIds]);
        const profilesByUserId = Object.fromEntries(profiles.map((p) => [p.userId, p]));
        const me = useAuthStore.getState().profile;
        if (me) profilesByUserId[me.userId] = me;
        set({ companies, archivedCompanies, foldersByCompany, membersByCompany, profilesByUserId, loading: false });
        await get().loadMyAssignedTasks();
      } catch (err) {
        set({
          loading: false,
          error: err instanceof Error ? err.message : 'Failed to load company folders',
        });
      }
    })().finally(() => {
      refreshCompaniesInFlight = null;
    });
    return refreshCompaniesInFlight;
  },

  loadMyAssignedTasks: async () => {
    try {
      const prev = get().myAssignedTasks;
      const myAssignedTasks = await fetchMyAssignedWorkspaceTasks();
      set({ myAssignedTasks });
      if (prev.length > 0) {
        const prevById = new Map(prev.map((t) => [t.id, t]));
        for (const task of myAssignedTasks) {
          const existing = prevById.get(task.id);
          if (existing) maybeNotifyWorkspaceTaskContent(existing, task);
        }
      }
    } catch (err) {
      console.error(err);
    }
  },

  getCompanyMembers: (companyId) => get().membersByCompany[companyId] ?? [],

  loadCompanyMembers: async (companyId) => {
    if (!companyId) return;
    if ((get().membersByCompany[companyId] ?? []).length > 0) return;
    await get().reloadCompanyMembers(companyId);
  },

  reloadCompanyMembers: async (companyId) => {
    if (!companyId) return;
    try {
      const members = await fetchCompanyMembers(companyId);
      set((s) => ({
        membersByCompany: { ...s.membersByCompany, [companyId]: members },
      }));
    } catch (err) {
      console.error(err);
    }
  },

  createCompanyWorkspace: async (name) => {
    const company = await createCompany(name);
    await get().refreshCompanies();
    return company;
  },

  joinWithInviteCode: async (code) => {
    const companyId = await joinCompanyByInvite(code);
    await get().refreshCompanies();
    if (companyId) {
      try {
        const members = await fetchCompanyMembers(companyId);
        set((s) => ({
          membersByCompany: { ...s.membersByCompany, [companyId]: members },
        }));
      } catch (err) {
        console.error(err);
      }
    }
  },

  leaveWorkspace: async (companyId) => {
    const { leaveCompany } = await import('../sync/companySync');
    await leaveCompany(companyId);
    await get().refreshCompanies();
  },

  removeWorkspaceMember: async (companyId, memberUserId) => {
    const { removeCompanyMember } = await import('../sync/companySync');
    await removeCompanyMember(companyId, memberUserId);
    set((s) => ({
      membersByCompany: {
        ...s.membersByCompany,
        [companyId]: (s.membersByCompany[companyId] ?? []).filter((m) => m.userId !== memberUserId),
      },
    }));
  },

  deleteWorkspace: async (companyId) => {
    const { softDeleteCompany } = await import('../sync/companySync');
    await softDeleteCompany(companyId);
    await get().refreshCompanies();
  },

  restoreWorkspace: async (companyId) => {
    const { restoreCompany } = await import('../sync/companySync');
    await restoreCompany(companyId);
    await get().refreshCompanies();
  },

  purgeDeletedWorkspace: async (companyId) => {
    const { purgeDeletedCompany } = await import('../sync/companySync');
    await purgeDeletedCompany(companyId);
    await get().refreshCompanies();
  },

  createSharedFolder: async (companyId, name, options) => {
    const folder = await createWorkspaceFolder(companyId, name, options);
    get().applyRemoteWorkspaceFolder(folder);
    return folder;
  },

  renameWorkspaceFolder: async (folderId, name) => {
    const folder = await updateWorkspaceFolderRow(folderId, { name: name.trim() });
    get().applyRemoteWorkspaceFolder(folder);
  },

  reorderWorkspaceFolders: (companyId, folderIds) => {
    const list = get().foldersByCompany[companyId] ?? [];
    const anchor = list.find((f) => f.id === folderIds[0]);
    if (!anchor || anchor.isParent) return;
    const now = new Date().toISOString();
    set((s) => ({
      foldersByCompany: {
        ...s.foldersByCompany,
        [companyId]: (s.foldersByCompany[companyId] ?? []).map((f) => {
          const order = folderIds.indexOf(f.id);
          return order >= 0 ? { ...f, order, updatedAt: now } : f;
        }),
      },
    }));
    void persistWorkspaceFolderLayout(
      folderIds.map((id, order) => ({ id, order })),
    );
  },

  moveWorkspaceFolder: (folderId, target) => {
    let companyId: string | null = null;
    let list: WorkspaceFolder[] = [];
    for (const [cid, folders] of Object.entries(get().foldersByCompany)) {
      if (folders.some((f) => f.id === folderId)) {
        companyId = cid;
        list = folders;
        break;
      }
    }
    const folder = list.find((f) => f.id === folderId);
    if (!companyId || !folder || folder.isParent || folder.archived) return;

    const parentId = target.parentId;
    if (parentId) {
      const parent = list.find((f) => f.id === parentId);
      if (!parent || parent.archived || parent.companyId !== companyId) return;
    }

    const sourceParentId = folder.parentId ?? null;
    const targetIds = list
      .filter(
        (f) =>
          !f.archived &&
          !f.isParent &&
          f.id !== folderId &&
          (f.parentId ?? null) === parentId,
      )
      .sort((a, b) => a.order - b.order)
      .map((f) => f.id);

    if (target.insertBeforeId && targetIds.includes(target.insertBeforeId)) {
      targetIds.splice(targetIds.indexOf(target.insertBeforeId), 0, folderId);
    } else {
      targetIds.push(folderId);
    }

    const sourceIds =
      sourceParentId === parentId
        ? targetIds
        : list
            .filter(
              (f) =>
                !f.archived &&
                !f.isParent &&
                f.id !== folderId &&
                (f.parentId ?? null) === sourceParentId,
            )
            .sort((a, b) => a.order - b.order)
            .map((f) => f.id);

    const now = new Date().toISOString();
    const movedCompanyId = companyId;
    set((s) => ({
      foldersByCompany: {
        ...s.foldersByCompany,
        [movedCompanyId]: (s.foldersByCompany[movedCompanyId] ?? []).map((f) => {
          if (f.id === folderId) {
            return { ...f, parentId, order: targetIds.indexOf(folderId), updatedAt: now };
          }
          if (f.isParent || f.archived) return f;
          const scope = f.parentId ?? null;
          if (scope === parentId) {
            const order = targetIds.indexOf(f.id);
            if (order >= 0) return { ...f, order, updatedAt: now };
          }
          if (scope === sourceParentId && sourceParentId !== parentId) {
            const order = sourceIds.indexOf(f.id);
            if (order >= 0) return { ...f, order, updatedAt: now };
          }
          return f;
        }),
      },
    }));

    const patches: { id: string; order: number; parentId?: string | null }[] = targetIds.map(
      (id, order) => ({
        id,
        order,
        ...(id === folderId && sourceParentId !== parentId ? { parentId } : {}),
      }),
    );
    if (sourceParentId !== parentId) {
      sourceIds.forEach((id, order) => patches.push({ id, order }));
    }
    void persistWorkspaceFolderLayout(patches);
  },

  deleteWorkspaceFolder: async (folderId) => {
    await deleteWorkspaceFolderRow(folderId);
    await get().refreshCompanies();
    set((s) => {
      const notesByFolder = { ...s.notesByFolder };
      const linksByFolder = { ...s.linksByFolder };
      const secretsByFolder = { ...s.secretsByFolder };
      const tasksByFolder = { ...s.tasksByFolder };
      delete notesByFolder[folderId];
      delete linksByFolder[folderId];
      delete secretsByFolder[folderId];
      delete tasksByFolder[folderId];
      return { notesByFolder, linksByFolder, secretsByFolder, tasksByFolder };
    });
  },

  loadFolderContent: async (folderId) => {
    if (inFlightFolderLoads.has(folderId)) return;
    inFlightFolderLoads.add(folderId);
    try {
      await ensureFreshSession();
      const prevNotes = get().notesByFolder[folderId];
      const prevTasks = get().tasksByFolder[folderId];
      const [{ notes, links, secrets }, tasks] = await Promise.all([
        fetchWorkspaceFolderContent(folderId),
        fetchWorkspaceTasks(folderId),
      ]);
      set((s) => ({
        notesByFolder: { ...s.notesByFolder, [folderId]: notes },
        linksByFolder: { ...s.linksByFolder, [folderId]: links },
        secretsByFolder: { ...s.secretsByFolder, [folderId]: secrets },
        tasksByFolder: { ...s.tasksByFolder, [folderId]: tasks },
        error: null,
      }));
      if (prevNotes) {
        const prevById = new Map(prevNotes.map((n) => [n.id, n]));
        for (const note of notes) {
          const existing = prevById.get(note.id);
          if (existing) maybeNotifyWorkspaceNoteContent(existing, note);
        }
      }
      if (prevTasks) {
        const prevById = new Map(prevTasks.map((t) => [t.id, t]));
        for (const task of tasks) {
          const existing = prevById.get(task.id);
          if (existing) maybeNotifyWorkspaceTaskContent(existing, task);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not load folder';
      set({ error: message });
    } finally {
      inFlightFolderLoads.delete(folderId);
    }
  },

  loadTasksForFolder: async (folderId) => {
    const prevTasks = get().tasksByFolder[folderId];
    const tasks = await fetchWorkspaceTasks(folderId);
    set((s) => ({ tasksByFolder: { ...s.tasksByFolder, [folderId]: tasks } }));
    if (prevTasks) {
      const prevById = new Map(prevTasks.map((t) => [t.id, t]));
      for (const task of tasks) {
        const existing = prevById.get(task.id);
        if (existing) maybeNotifyWorkspaceTaskContent(existing, task);
      }
    }
  },

  createTaskInFolder: (companyId, folderId, options) => {
    const existing = get().tasksByFolder[folderId] ?? [];
    const rawId = uuidv4();
    const now = new Date().toISOString();
    const optimistic: WorkspaceTask = {
      id: rawId,
      companyId,
      folderId,
      title: options?.title ?? 'New task',
      content: '',
      contentType: 'html',
      isTask: true,
      assigneeId: options?.assigneeId ?? null,
      status: 'todo',
      archived: false,
      order: existing.length,
      createdBy: '',
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({
      tasksByFolder: {
        ...s.tasksByFolder,
        [folderId]: [...(s.tasksByFolder[folderId] ?? []), optimistic],
      },
    }));
    const selectionId = workspaceTaskSelectionId(rawId);
  void createWorkspaceTask(
      companyId,
      folderId,
      {
        title: options?.title ?? 'New task',
        assigneeId: options?.assigneeId ?? null,
        order: existing.length,
      },
      rawId,
    )
      .then((task) => {
        set((s) => ({
          tasksByFolder: {
            ...s.tasksByFolder,
            [folderId]: (s.tasksByFolder[folderId] ?? []).map((t) => (t.id === rawId ? task : t)),
          },
        }));
        if (task.assigneeId) void get().loadMyAssignedTasks();
      })
      .catch((err) => {
        console.error(err);
        set((s) => ({
          tasksByFolder: {
            ...s.tasksByFolder,
            [folderId]: (s.tasksByFolder[folderId] ?? []).filter((t) => t.id !== rawId),
          },
        }));
      });
    return selectionId;
  },

  updateWorkspaceTask: (taskId, partial) => {
    const folders = get().tasksByFolder;
    let folderId: string | null = null;
    let existingBefore: WorkspaceTask | undefined;
    for (const [fid, tasks] of Object.entries(folders)) {
      const hit = tasks.find((t) => t.id === taskId);
      if (hit) {
        folderId = fid;
        existingBefore = hit;
        break;
      }
    }
    if (!existingBefore) {
      const hit = get().myAssignedTasks.find((t) => t.id === taskId);
      if (hit) {
        folderId = hit.folderId;
        existingBefore = hit;
      }
    }
    if (!folderId || !existingBefore) return;

    const assigneePatch =
      'assigneeId' in partial ? { assigneeId: partial.assigneeId ?? null } : {};

    set((s) => {
      const patchRow = (t: WorkspaceTask) =>
        t.id === taskId
          ? {
              ...t,
              title: partial.title ?? t.title,
              content: partial.content ?? t.content,
              contentType: partial.contentType ?? t.contentType,
              scheduledAt: partial.scheduledAt ?? t.scheduledAt,
              scheduledEnd: partial.scheduledEnd ?? t.scheduledEnd,
              ...assigneePatch,
              updatedAt: new Date().toISOString(),
            }
          : t;
      return {
        tasksByFolder: s.tasksByFolder[folderId!]
          ? {
              ...s.tasksByFolder,
              [folderId!]: s.tasksByFolder[folderId!]!.map(patchRow),
            }
          : s.tasksByFolder,
        myAssignedTasks: s.myAssignedTasks.map(patchRow),
      };
    });

    if (partial.content !== undefined) {
      const after: WorkspaceTask = {
        ...existingBefore,
        title: partial.title ?? existingBefore.title,
        content: partial.content,
        contentType: partial.contentType ?? existingBefore.contentType,
        scheduledAt: partial.scheduledAt ?? existingBefore.scheduledAt,
        scheduledEnd: partial.scheduledEnd ?? existingBefore.scheduledEnd,
        assigneeId:
          'assigneeId' in partial ? (partial.assigneeId ?? null) : existingBefore.assigneeId,
        updatedAt: existingBefore.updatedAt,
      };
      maybeNotifyWorkspaceTaskContent(existingBefore, after, true);
    }

    void updateWorkspaceTaskRow(taskId, {
      title: partial.title,
      content: partial.content,
      contentType: partial.contentType,
      scheduledAt: partial.scheduledAt,
      scheduledEnd: partial.scheduledEnd,
      ...assigneePatch,
    })
      .then((saved) => {
        get().applyRemoteWorkspaceTask(saved);
        void get().loadMyAssignedTasks();
      })
      .catch((err) => {
        console.error(err);
        void get().loadTasksForFolder(folderId!);
      });
  },

  patchWorkspaceTask: (taskId, patch) => {
    let archived: boolean | undefined = patch.archived;
    if (patch.status !== undefined) {
      archived = patch.status === 'complete';
    }

    const folders = get().tasksByFolder;
    let folderId: string | null = null;
    let taskRow: WorkspaceTask | null = null;
    for (const [fid, tasks] of Object.entries(folders)) {
      const hit = tasks.find((t) => t.id === taskId);
      if (hit) {
        folderId = fid;
        taskRow = hit;
        break;
      }
    }
    if (!taskRow) {
      const hit = get().myAssignedTasks.find((t) => t.id === taskId);
      if (hit) {
        folderId = hit.folderId;
        taskRow = hit;
      }
    }
    if (!folderId || !taskRow) return;

    const nextArchived = archived ?? taskRow.archived;
    const nextStatus = patch.status ?? taskRow.status;
    const nextAssignee = patch.assigneeId !== undefined ? patch.assigneeId : taskRow.assigneeId;
    const nextDue = patch.dueAt !== undefined ? (patch.dueAt ?? undefined) : taskRow.dueAt;

    const apply = (t: WorkspaceTask): WorkspaceTask =>
      t.id === taskId
        ? {
            ...t,
            assigneeId: nextAssignee,
            status: nextStatus,
            dueAt: nextDue,
            archived: nextArchived,
            updatedAt: new Date().toISOString(),
          }
        : t;

    set((s) => ({
      tasksByFolder: s.tasksByFolder[folderId!]
        ? {
            ...s.tasksByFolder,
            [folderId!]: s.tasksByFolder[folderId!]!.map(apply),
          }
        : s.tasksByFolder,
      myAssignedTasks: nextArchived
        ? s.myAssignedTasks.filter((t) => t.id !== taskId)
        : s.myAssignedTasks.map(apply),
    }));

    void updateWorkspaceTaskRow(taskId, {
      assigneeId: nextAssignee,
      status: nextStatus,
      dueAt: nextDue,
      archived: nextArchived,
    })
      .then((saved) => {
        get().applyRemoteWorkspaceTask(saved);
        void get().loadMyAssignedTasks();
      })
      .catch((err) => console.error(err));
  },

  duplicateWorkspaceTask: (taskId) => {
    let source: WorkspaceTask | null = null;
    let folderId: string | null = null;
    for (const [fid, tasks] of Object.entries(get().tasksByFolder)) {
      const hit = tasks.find((t) => t.id === taskId);
      if (hit) {
        source = hit;
        folderId = fid;
        break;
      }
    }
    if (!source || !folderId) return null;
    return get().createTaskInFolder(source.companyId, folderId, {
      title: source.title.trim() ? `${source.title.trim()} (copy)` : 'New task (copy)',
      assigneeId: source.assigneeId,
    });
  },

  archiveWorkspaceNote: async (noteId) => {
    if (!supabase) return;
    const { error } = await supabase
      .from('workspace_notes')
      .update({ archived: true, updated_at: new Date().toISOString() })
      .eq('id', noteId);
    if (error) throw error;
    let folderId: string | null = null;
    for (const [fid, notes] of Object.entries(get().notesByFolder)) {
      if (notes.some((n) => n.id === noteId)) {
        folderId = fid;
        break;
      }
    }
    if (folderId) {
      set((s) => ({
        notesByFolder: {
          ...s.notesByFolder,
          [folderId!]: (s.notesByFolder[folderId!] ?? []).map((n) =>
            n.id === noteId ? { ...n, archived: true } : n,
          ),
        },
      }));
    }
  },

  restoreWorkspaceNote: async (noteId) => {
    if (!supabase) return;
    const { error } = await supabase
      .from('workspace_notes')
      .update({ archived: false, updated_at: new Date().toISOString() })
      .eq('id', noteId);
    if (error) throw error;
    let folderId: string | null = null;
    for (const [fid, notes] of Object.entries(get().notesByFolder)) {
      if (notes.some((n) => n.id === noteId)) {
        folderId = fid;
        break;
      }
    }
    if (folderId) {
      set((s) => ({
        notesByFolder: {
          ...s.notesByFolder,
          [folderId!]: (s.notesByFolder[folderId!] ?? []).map((n) =>
            n.id === noteId ? { ...n, archived: false } : n,
          ),
        },
      }));
    }
  },

  archiveWorkspaceFolder: async (folderId) => {
    const folder = await updateWorkspaceFolderRow(folderId, { archived: true });
    get().applyRemoteWorkspaceFolder(folder);
    void import('./useStore').then((m) => {
      const { selectedFolderId, selectFolder } = m.useStore.getState();
      if (selectedFolderId === workspaceFolderSelectionId(folderId)) {
        selectFolder(workspaceFolderArchiveSelectionId(folderId));
      }
    });
  },

  restoreWorkspaceFolder: async (folderId) => {
    const folder = await updateWorkspaceFolderRow(folderId, { archived: false });
    get().applyRemoteWorkspaceFolder(folder);
    void import('./useStore').then((m) => {
      const { selectedFolderId, selectFolder } = m.useStore.getState();
      if (selectedFolderId === workspaceFolderArchiveSelectionId(folderId)) {
        selectFolder(workspaceFolderSelectionId(folderId));
      }
    });
  },

  hideWorkspaceFolder: async (folderId) => {
    const folder = await updateWorkspaceFolderRow(folderId, { hidden: true });
    get().applyRemoteWorkspaceFolder(folder);
  },

  unhideWorkspaceFolder: async (folderId) => {
    const folder = await updateWorkspaceFolderRow(folderId, { hidden: false });
    get().applyRemoteWorkspaceFolder(folder);
  },

  deleteWorkspaceTask: async (taskId) => {
    let folderId: string | null = null;
    for (const [fid, tasks] of Object.entries(get().tasksByFolder)) {
      if (tasks.some((t) => t.id === taskId)) {
        folderId = fid;
        break;
      }
    }
    if (!folderId) {
      const hit = get().myAssignedTasks.find((t) => t.id === taskId);
      if (hit) folderId = hit.folderId;
    }

    const removeLocal = () => {
      set((s) => {
        const tasksByFolder = { ...s.tasksByFolder };
        if (folderId) {
          tasksByFolder[folderId] = (tasksByFolder[folderId] ?? []).filter((t) => t.id !== taskId);
        }
        for (const [fid, list] of Object.entries(tasksByFolder)) {
          if (list.some((t) => t.id === taskId)) {
            tasksByFolder[fid] = list.filter((t) => t.id !== taskId);
          }
        }
        return {
          tasksByFolder,
          myAssignedTasks: s.myAssignedTasks.filter((t) => t.id !== taskId),
        };
      });
    };

    removeLocal();
    try {
      await deleteWorkspaceTaskRow(taskId);
    } catch (err) {
      console.error(err);
      if (folderId) void get().loadTasksForFolder(folderId);
    }
  },

  createWorkspaceNoteInFolder: (folderId, title = 'Untitled') => {
    const companyId = companyIdForFolder(get().foldersByCompany, folderId);
    const folder = workspaceFolderMeta(get().foldersByCompany, folderId);
    if (!companyId || !folder || folder.isParent) {
      throw new Error('Cannot add notes to this folder');
    }
    const existing = get().notesByFolder[folderId] ?? [];
    const rawId = uuidv4();
    const now = new Date().toISOString();
    const optimistic: WorkspaceNote = {
      id: rawId,
      companyId,
      folderId,
      title,
      content: '',
      contentType: 'html',
      tags: [],
      pinned: false,
      attachments: [],
      order: existing.length,
      isTask: false,
      archived: false,
      createdBy: null,
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({
      notesByFolder: {
        ...s.notesByFolder,
        [folderId]: [...(s.notesByFolder[folderId] ?? []), optimistic],
      },
    }));
    const selectionId = workspaceNoteSelectionId(rawId);
    void createWorkspaceNote(companyId, folderId, title, existing.length, rawId)
      .then((note) => {
        set((s) => ({
          notesByFolder: {
            ...s.notesByFolder,
            [folderId]: (s.notesByFolder[folderId] ?? []).map((n) => (n.id === rawId ? note : n)),
          },
        }));
      })
      .catch((err) => {
        console.error(err);
        set((s) => ({
          notesByFolder: {
            ...s.notesByFolder,
            [folderId]: (s.notesByFolder[folderId] ?? []).filter((n) => n.id !== rawId),
          },
        }));
      });
    return selectionId;
  },

  updateWorkspaceNote: (noteId, partial) => {
    const folders = get().notesByFolder;
    let folderId: string | null = null;
    let current: WorkspaceNote | undefined;
    for (const [fid, notes] of Object.entries(folders)) {
      const hit = notes.find((n) => n.id === noteId);
      if (hit) {
        folderId = fid;
        current = hit;
        break;
      }
    }
    if (!folderId || !current) return;

    const patch = notePatchFromUi(partial);
  const syncCallbacks = {
      onSynced: (saved: WorkspaceNote) => {
        setWorkspaceNoteServerRevision(noteId, saved.updatedAt);
        get().applyRemoteWorkspaceNote(saved);
        get().clearWorkspaceNoteConflict(noteId);
      },
      onConflict: (server: WorkspaceNote) => {
        get().setWorkspaceNoteConflict(noteId, server);
      },
      onError: (err: unknown) => {
        console.error(err);
        void get().loadFolderContent(folderId!);
      },
    };

    const afterNote: WorkspaceNote = {
      ...current,
      title: patch.title ?? current.title,
      content: patch.content ?? current.content,
      contentType: patch.contentType ?? current.contentType,
      tags: patch.tags ?? current.tags,
      pinned: patch.pinned ?? current.pinned,
      attachments: patch.attachments ?? current.attachments,
      order: patch.order ?? current.order,
      calendarColor: patch.calendarColor ?? current.calendarColor,
      scheduledAt: patch.scheduledAt ?? current.scheduledAt,
      scheduledEnd: patch.scheduledEnd ?? current.scheduledEnd,
      updatedAt: current.updatedAt,
    };

    set((s) => ({
      notesByFolder: {
        ...s.notesByFolder,
        [folderId!]: (s.notesByFolder[folderId!] ?? []).map((n) =>
          n.id === noteId
            ? {
                ...n,
                title: afterNote.title,
                content: afterNote.content,
                contentType: afterNote.contentType,
                tags: afterNote.tags,
                pinned: afterNote.pinned,
                attachments: afterNote.attachments,
                order: afterNote.order,
                calendarColor: afterNote.calendarColor,
                scheduledAt: afterNote.scheduledAt,
                scheduledEnd: afterNote.scheduledEnd,
                updatedAt: new Date().toISOString(),
              }
            : n,
        ),
      },
    }));

    if (patch.content !== undefined) {
      maybeNotifyWorkspaceNoteContent(current, afterNote, true);
    }

    if (getWorkspaceNoteServerRevision(noteId) === undefined) {
      setWorkspaceNoteServerRevision(noteId, current.updatedAt);
    }

    const isBodyEdit = patch.content !== undefined || patch.title !== undefined;
    if (isBodyEdit) {
      queueWorkspaceNotePersist(noteId, partial, syncCallbacks);
      return;
    }

    void updateWorkspaceNoteRow(noteId, patch)
      .then((result) => {
        if (result === 'conflict') syncCallbacks.onConflict(current!);
        else syncCallbacks.onSynced(result);
      })
      .catch(syncCallbacks.onError);
  },

  applyRemoteWorkspaceNote: (note) => {
    if (hasPendingWorkspaceNoteSave(note.id)) return;

    const folderId = note.folderId;
    const list = get().notesByFolder[folderId] ?? [];
    const existing = list.find((n) => n.id === note.id);
    if (existing) {
      if (existing.updatedAt > note.updatedAt) return;
      if (
        existing.updatedAt === note.updatedAt &&
        existing.title === note.title &&
        existing.content === note.content
      ) {
        return;
      }
    }

    setWorkspaceNoteServerRevision(note.id, note.updatedAt);
    set((s) => {
      const prev = s.notesByFolder[folderId] ?? [];
      const ix = prev.findIndex((n) => n.id === note.id);
      const next =
        ix >= 0 ? prev.map((n) => (n.id === note.id ? note : n)) : [...prev, note].sort((a, b) => a.order - b.order);
      return {
        notesByFolder: { ...s.notesByFolder, [folderId]: next },
      };
    });
    maybeNotifyWorkspaceNoteContent(existing, note);
  },

  applyRemoteCompany: (company) => {
    if (company.deletedAt) {
      get().removeRemoteCompany(company.id);
      return;
    }
    set((s) => {
      const ix = s.companies.findIndex((c) => c.id === company.id);
      if (ix < 0) {
        return { companies: [...s.companies, company].sort((a, b) => a.name.localeCompare(b.name)) };
      }
      const companies = s.companies.map((c) => (c.id === company.id ? company : c));
      return { companies };
    });
  },

  removeRemoteCompany: (companyId) => {
    const userId = useAuthStore.getState().user?.id ?? null;
    let removedCompany: Company | undefined;
    let removedFolderIds: string[] = [];
    set((s) => {
      removedCompany = s.companies.find((c) => c.id === companyId);
      const folders = s.foldersByCompany[companyId] ?? [];
      removedFolderIds = folders.map((f) => f.id);
      const folderIds = new Set(removedFolderIds);
      const companies = s.companies.filter((c) => c.id !== companyId);
      const foldersByCompany = { ...s.foldersByCompany };
      delete foldersByCompany[companyId];
      const membersByCompany = { ...s.membersByCompany };
      delete membersByCompany[companyId];
      const notesByFolder = { ...s.notesByFolder };
      const linksByFolder = { ...s.linksByFolder };
      const secretsByFolder = { ...s.secretsByFolder };
      const tasksByFolder = { ...s.tasksByFolder };
      for (const fid of folderIds) {
        delete notesByFolder[fid];
        delete linksByFolder[fid];
        delete secretsByFolder[fid];
        delete tasksByFolder[fid];
      }
      let archivedCompanies = s.archivedCompanies;
      if (removedCompany?.deletedAt && removedCompany.ownerId === userId) {
        archivedCompanies = [
          removedCompany,
          ...s.archivedCompanies.filter((c) => c.id !== companyId),
        ];
      }
      return {
        companies,
        archivedCompanies,
        foldersByCompany,
        membersByCompany,
        notesByFolder,
        linksByFolder,
        secretsByFolder,
        tasksByFolder,
        myAssignedTasks: s.myAssignedTasks.filter((t) => t.companyId !== companyId),
      };
    });

    void import('./useStore').then((m) => {
      const { selectedFolderId, selectMyTasks } = m.useStore.getState();
      const ws = selectedFolderId ? parseWorkspaceFolderSelectionId(selectedFolderId) : null;
      if (ws && removedFolderIds.includes(ws.folderId)) selectMyTasks();
    });
  },

  applyRemoteWorkspaceFolder: (folder) => {
    const companyId = folder.companyId;
    set((s) => {
      const list = s.foldersByCompany[companyId] ?? [];
      const existing = list.find((f) => f.id === folder.id);
      if (existing) {
        if (existing.updatedAt > folder.updatedAt) return s;
        if (
          existing.updatedAt === folder.updatedAt &&
          existing.name === folder.name &&
          existing.parentId === folder.parentId &&
          existing.isParent === folder.isParent &&
          existing.order === folder.order &&
          existing.archived === folder.archived &&
          existing.hidden === folder.hidden &&
          existing.calendarColor === folder.calendarColor
        ) {
          return s;
        }
      }
      const nextList = existing
        ? list.map((f) => (f.id === folder.id ? folder : f))
        : [...list, folder].sort((a, b) => a.order - b.order);
      return {
        foldersByCompany: { ...s.foldersByCompany, [companyId]: nextList },
      };
    });
  },

  removeRemoteWorkspaceFolder: (folderId, companyId) => {
    set((s) => {
      const list = s.foldersByCompany[companyId] ?? [];
      if (!list.some((f) => f.id === folderId)) return s;
      const notesByFolder = { ...s.notesByFolder };
      const linksByFolder = { ...s.linksByFolder };
      const secretsByFolder = { ...s.secretsByFolder };
      const tasksByFolder = { ...s.tasksByFolder };
      delete notesByFolder[folderId];
      delete linksByFolder[folderId];
      delete secretsByFolder[folderId];
      delete tasksByFolder[folderId];
      return {
        foldersByCompany: {
          ...s.foldersByCompany,
          [companyId]: list.filter((f) => f.id !== folderId),
        },
        notesByFolder,
        linksByFolder,
        secretsByFolder,
        tasksByFolder,
      };
    });
  },

  applyRemoteWorkspaceTask: (task) => {
    const userId = useAuthStore.getState().user?.id ?? null;
    const folderId = task.folderId;
    const existingBefore =
      get().tasksByFolder[folderId]?.find((t) => t.id === task.id) ??
      get().myAssignedTasks.find((t) => t.id === task.id);
    const staleRemote =
      existingBefore &&
      (existingBefore.updatedAt > task.updatedAt ||
        (existingBefore.updatedAt === task.updatedAt &&
          existingBefore.status === task.status &&
          existingBefore.assigneeId === task.assigneeId &&
          existingBefore.title === task.title &&
          existingBefore.content === task.content &&
          existingBefore.archived === task.archived));
    set((s) => {
      const list = s.tasksByFolder[folderId] ?? [];
      const existing = list.find((t) => t.id === task.id);
      if (existing) {
        if (existing.updatedAt > task.updatedAt) return s;
        if (
          existing.updatedAt === task.updatedAt &&
          existing.status === task.status &&
          existing.assigneeId === task.assigneeId &&
          existing.title === task.title &&
          existing.content === task.content &&
          existing.archived === task.archived
        ) {
          return s;
        }
      }

      const nextList = existing
        ? list.map((t) => (t.id === task.id ? task : t))
        : [...list, task].sort((a, b) => a.order - b.order);

      let myAssigned = s.myAssignedTasks;
      const assignedToMe = Boolean(userId && task.assigneeId === userId && !task.archived);
      if (!assignedToMe) {
        myAssigned = myAssigned.filter((t) => t.id !== task.id);
      } else if (myAssigned.some((t) => t.id === task.id)) {
        myAssigned = myAssigned.map((t) => (t.id === task.id ? task : t));
      } else {
        myAssigned = [task, ...myAssigned];
      }

      return {
        tasksByFolder: { ...s.tasksByFolder, [folderId]: nextList },
        myAssignedTasks: myAssigned,
      };
    });
    const mentionContentChanged = workspaceContentMentionsChanged(
      existingBefore?.content ?? '',
      task.content ?? '',
      task.companyId,
    );
    if (!staleRemote) {
      maybeNotifyWorkspaceTaskAssigned(existingBefore, task);
    }
    if (mentionContentChanged || !staleRemote) {
      maybeNotifyWorkspaceTaskContent(existingBefore, task);
    }
  },

  removeRemoteWorkspaceTask: (taskId, folderId) => {
    set((s) => {
      const tasksByFolder = { ...s.tasksByFolder };
      let removed = false;
      const targets = folderId ? [folderId, ...Object.keys(tasksByFolder)] : Object.keys(tasksByFolder);
      for (const fid of targets) {
        const list = tasksByFolder[fid];
        if (!list?.some((t) => t.id === taskId)) continue;
        tasksByFolder[fid] = list.filter((t) => t.id !== taskId);
        removed = true;
      }
      if (!removed) return s;
      return {
        tasksByFolder,
        myAssignedTasks: s.myAssignedTasks.filter((t) => t.id !== taskId),
      };
    });
  },

  removeRemoteWorkspaceNote: (noteId, folderId) => {
    set((s) => {
      const notesByFolder = { ...s.notesByFolder };
      const targets = folderId ? [folderId, ...Object.keys(notesByFolder)] : Object.keys(notesByFolder);
      let removed = false;
      for (const fid of targets) {
        const list = notesByFolder[fid];
        if (!list?.some((n) => n.id === noteId)) continue;
        notesByFolder[fid] = list.filter((n) => n.id !== noteId);
        removed = true;
      }
      if (!removed) return s;
      return { notesByFolder };
    });
  },

  setWorkspaceNoteConflict: (noteId, server) => {
    set((s) => ({
      workspaceNoteConflicts: { ...s.workspaceNoteConflicts, [noteId]: server },
    }));
  },

  clearWorkspaceNoteConflict: (noteId) => {
    set((s) => {
      const next = { ...s.workspaceNoteConflicts };
      delete next[noteId];
      return { workspaceNoteConflicts: next };
    });
  },

  resolveWorkspaceNoteLoadTheirs: (noteId) => {
    const server = get().workspaceNoteConflicts[noteId];
    if (!server) return;
    get().clearWorkspaceNoteConflict(noteId);
    get().applyRemoteWorkspaceNote(server);
  },

  resolveWorkspaceNoteKeepMine: (noteId) => {
    let local: WorkspaceNote | undefined;
    for (const notes of Object.values(get().notesByFolder)) {
      const hit = notes.find((n) => n.id === noteId);
      if (hit) {
        local = hit;
        break;
      }
    }
    if (!local) return;
    get().clearWorkspaceNoteConflict(noteId);
    void overwriteWorkspaceNote(
      noteId,
      { title: local.title, content: local.content, contentType: local.contentType, attachments: local.attachments },
      {
        onSynced: (saved) => get().applyRemoteWorkspaceNote(saved),
        onConflict: (server) => get().setWorkspaceNoteConflict(noteId, server),
        onError: (err) => console.error(err),
      },
    );
  },

  deleteWorkspaceNote: async (noteId) => {
    let folderId: string | null = null;
    for (const [fid, notes] of Object.entries(get().notesByFolder)) {
      if (notes.some((n) => n.id === noteId)) {
        folderId = fid;
        break;
      }
    }
    await deleteWorkspaceNoteRow(noteId);
    if (folderId) {
      set((s) => ({
        notesByFolder: {
          ...s.notesByFolder,
          [folderId!]: (s.notesByFolder[folderId!] ?? []).filter((n) => n.id !== noteId),
        },
      }));
    }
  },

  createWorkspaceLink: async (folderId, title, url) => {
    const companyId = companyIdForFolder(get().foldersByCompany, folderId);
    if (!companyId) throw new Error('Unknown folder');
    const order = (get().linksByFolder[folderId] ?? []).length;
    const link = await createWorkspaceFolderLink(companyId, folderId, title, url, order);
    set((s) => ({
      linksByFolder: {
        ...s.linksByFolder,
        [folderId]: [...(s.linksByFolder[folderId] ?? []), link],
      },
    }));
  },

  updateWorkspaceLink: async (linkId, patch) => {
    const updated = await updateWorkspaceFolderLinkRow(linkId, patch);
    set((s) => ({
      linksByFolder: {
        ...s.linksByFolder,
        [updated.folderId]: (s.linksByFolder[updated.folderId] ?? []).map((l) =>
          l.id === linkId ? updated : l,
        ),
      },
    }));
  },

  deleteWorkspaceLink: async (linkId, folderId) => {
    await deleteWorkspaceFolderLinkRow(linkId);
    set((s) => ({
      linksByFolder: {
        ...s.linksByFolder,
        [folderId]: (s.linksByFolder[folderId] ?? []).filter((l) => l.id !== linkId),
      },
    }));
  },

  createWorkspaceSecret: async (folderId, data) => {
    const companyId = companyIdForFolder(get().foldersByCompany, folderId);
    if (!companyId) throw new Error('Unknown folder');
    const order = (get().secretsByFolder[folderId] ?? []).length;
    const secret = await createWorkspaceFolderSecret(
      companyId,
      folderId,
      {
        title: data.title,
        type: data.type as FolderSecretType,
        value: data.value,
        username: data.username,
        linkId: data.linkId,
        notes: data.notes,
      },
      order,
    );
    set((s) => ({
      secretsByFolder: {
        ...s.secretsByFolder,
        [folderId]: [...(s.secretsByFolder[folderId] ?? []), secret],
      },
    }));
  },

  updateWorkspaceSecret: async (secretId, data) => {
    const updated = await updateWorkspaceFolderSecretRow(secretId, {
      title: data.title,
      type: data.type as FolderSecretType,
      value: data.value,
      username: data.username,
      linkId: data.linkId,
      notes: data.notes,
    });
    set((s) => ({
      secretsByFolder: {
        ...s.secretsByFolder,
        [updated.folderId]: (s.secretsByFolder[updated.folderId] ?? []).map((x) =>
          x.id === secretId ? updated : x,
        ),
      },
    }));
  },

  deleteWorkspaceSecret: async (secretId, folderId) => {
    await deleteWorkspaceFolderSecretRow(secretId);
    set((s) => ({
      secretsByFolder: {
        ...s.secretsByFolder,
        [folderId]: (s.secretsByFolder[folderId] ?? []).filter((x) => x.id !== secretId),
      },
    }));
  },

  getWorkspaceFolder: (folderId) => workspaceFolderMeta(get().foldersByCompany, folderId),

  clear: () =>
    set({
      companies: [],
      archivedCompanies: [],
      membersByCompany: {},
      profilesByUserId: {},
      foldersByCompany: {},
      tasksByFolder: {},
      myAssignedTasks: [],
      notesByFolder: {},
      linksByFolder: {},
      secretsByFolder: {},
      workspaceNoteConflicts: {},
      loading: false,
      error: null,
    }),
}));
