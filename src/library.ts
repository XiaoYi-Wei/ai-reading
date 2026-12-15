import { folderPath } from "./core.ts";
import { readingSkill } from "./skill.generated.ts";
export const defaults = readingSkill.paths;
export type Paths = { folder: string; pdfs: string };
type Vault = {
  getFolderByPath(path: string): unknown;
  getAbstractFileByPath(path: string): unknown;
  createFolder(path: string): Promise<unknown>;
};
export function allowed(path: string) {
  return !!path && !/(^|[\\/])(?:个人记录|日记|\.[^\\/]*)([\\/]|$)/.test(path);
}
export function libraryPath(input: string) {
  const path = folderPath(input);
  if (!allowed(path))
    throw Error("请使用普通文献目录，避开隐藏目录、日记和个人记录。");
  return path;
}
export function planFolders(vault: Vault, dirs: string[]) {
  const paths = new Set<string>();
  for (const dir of dirs.map(libraryPath)) {
    let path = "";
    for (const segment of dir.split("/")) {
      path = path ? path + "/" + segment : segment;
      if (vault.getFolderByPath(path)) continue;
      if (vault.getAbstractFileByPath(path))
        throw Error("「" + path + "」已被文件占用，请在阅读与归档中更换目录。");
      paths.add(path);
    }
  }
  return [...paths];
}
export async function ensureFolders(vault: Vault, dirs: string[]) {
  for (const path of planFolders(vault, dirs)) {
    if (vault.getFolderByPath(path)) continue;
    try {
      await vault.createFolder(path);
    } catch (e) {
      if (!vault.getFolderByPath(path)) throw e;
    }
  }
}
export async function prepareLibrary(vault: Vault, paths: Paths) {
  const folder = libraryPath(paths.folder),
    pdfs = libraryPath(paths.pdfs);
  await ensureFolders(vault, [folder, pdfs]);
  return { folder, pdfs };
}
