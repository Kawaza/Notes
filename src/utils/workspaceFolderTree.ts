import type { WorkspaceFolder } from '../types/company';

export function findWorkspaceFolder(
  foldersByCompany: Record<string, WorkspaceFolder[]>,
  folderId: string,
): WorkspaceFolder | null {
  for (const list of Object.values(foldersByCompany)) {
    const hit = list.find((f) => f.id === folderId);
    if (hit) return hit;
  }
  return null;
}

export function workspaceNoteFolders(
  folders: WorkspaceFolder[],
  options?: { includeHidden?: boolean },
): WorkspaceFolder[] {
  const byId = Object.fromEntries(folders.map((f) => [f.id, f]));
  return folders.filter((f) => {
    if (f.archived || f.isParent) return false;
    if (!options?.includeHidden && isWorkspaceFolderHiddenInTree(f, byId)) return false;
    return true;
  });
}

export function isWorkspaceFolderHiddenInTree(
  folder: WorkspaceFolder,
  byId: Record<string, WorkspaceFolder>,
): boolean {
  if (folder.hidden) return true;
  let parentId = folder.parentId;
  while (parentId) {
    const parent = byId[parentId];
    if (!parent) break;
    if (parent.hidden) return true;
    parentId = parent.parentId;
  }
  return false;
}

export function workspaceFolderDepth(
  folder: WorkspaceFolder,
  byId: Record<string, WorkspaceFolder>,
): number {
  let depth = 0;
  let parentId = folder.parentId;
  while (parentId) {
    const parent = byId[parentId];
    if (!parent) break;
    if (!parent.isParent) depth += 1;
    parentId = parent.parentId;
  }
  return depth;
}

export function workspaceFolderCount(folders: WorkspaceFolder[]): number {
  return workspaceNoteFolders(folders).length;
}
