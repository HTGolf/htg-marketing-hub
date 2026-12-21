import type { Artwork } from "./artwork";

export type Project = { design: Artwork; alt: string };
// Local source images can be larger than the draft itself. Keep them out of campaign payloads.
export async function projects(scope: string, op: "list" | "save" | "open" | "remove", key = "", value?: Project) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("htg-graphics", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("projects");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const prefix = scope + ":";
  const id = prefix + key;
  try {
    return await new Promise<{ names?: string[]; project?: Project }>((resolve, reject) => {
      const tx = db.transaction("projects", op === "list" || op === "open" ? "readonly" : "readwrite");
      const store = tx.objectStore("projects");
      const req =
        op === "save"
          ? store.put(value, id)
          : op === "open"
            ? store.get(id)
            : op === "remove"
              ? store.delete(id)
              : store.getAllKeys(IDBKeyRange.bound(prefix, prefix + "\uffff"));
      tx.oncomplete = () =>
        resolve(
          op === "list"
            ? { names: req.result.map((k: string) => k.slice(prefix.length)) }
            : op === "open"
              ? { project: req.result }
              : {},
        );
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
