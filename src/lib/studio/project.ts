import type { Clip, Project } from "./timeline";

export async function importClip(file: File): Promise<Clip> {
  const image = file.type.startsWith("image/");
  const source = image ? new Image() : document.createElement("video");
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Timed out opening " + file.name)), 15000);
      const loaded = () => {
        clearTimeout(timeout);
        resolve();
      };
      if (source instanceof HTMLVideoElement) {
        source.onloadeddata = loaded;
        source.preload = "auto";
        source.muted = true;
        source.playsInline = true;
      } else source.onload = loaded;
      source.onerror = () => {
        clearTimeout(timeout);
        reject(new Error("Unsupported file: " + file.name));
      };
      source.src = url;
    });
    const duration = source instanceof HTMLVideoElement ? source.duration : 30;
    if (!Number.isFinite(duration) || duration < 0.1) throw new Error("Missing duration in " + file.name);
    const canvas = document.createElement("canvas");
    canvas.width = 120;
    canvas.height = 72;
    const w = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const h = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
    if (!w || !h) throw new Error("No picture in " + file.name);
    const scale = Math.max(120 / w, 72 / h);
    canvas.getContext("2d")!.drawImage(source, (120 - w * scale) / 2, (72 - h * scale) / 2, w * scale, h * scale);
    return {
      id: crypto.randomUUID(),
      file,
      image,
      duration,
      thumb: canvas.toDataURL("image/jpeg"),
      start: 0,
      end: image ? 3 : duration,
      fit: "Fill",
      focus: 50,
      muted: false,
      caption: "",
      placement: "Bottom",
    };
  } finally {
    source.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

// Each account has a separate cut per shoot plan, including the local source files.
export async function localDraft(key: string, write?: Project | null): Promise<Project | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("htg-studio", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("cuts");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<Project | undefined>((resolve, reject) => {
      const tx = db.transaction("cuts", write === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("cuts");
      const request = write === undefined ? store.get(key) : write ? store.put(write, key) : store.delete(key);
      tx.oncomplete = () => resolve(write === undefined ? request.result : undefined);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
