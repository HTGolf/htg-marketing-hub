export const sizes = { "9:16": [1080, 1920], "4:5": [1080, 1350], "1:1": [1080, 1080], "16:9": [1920, 1080] } as const;
export type Ratio = keyof typeof sizes;
export const fps = 30;
export type Clip = {
  id: string;
  file: File;
  image: boolean;
  thumb: string;
  duration: number;
  start: number;
  end: number;
  fit: "Fill" | "Fit";
  focus: number;
  muted: boolean;
  caption: string;
  placement: "Top" | "Middle" | "Bottom";
};
export type Project = { clips: Clip[]; ratio: Ratio };
export const frames = (clip: Pick<Clip, "start" | "end">) => Math.max(1, Math.round((clip.end - clip.start) * fps));
export const lengthOf = (clips: Clip[]) => clips.reduce((n, c) => n + frames(c), 0) / fps;

export function split(clips: Clip[], index: number, at: number, id: string) {
  const clip = clips[index];
  if (!clip || at - clip.start < 0.1 || clip.end - at < 0.1) return clips;
  return [...clips.slice(0, index), { ...clip, end: at }, { ...clip, id, start: at }, ...clips.slice(index + 1)];
}

export function draw(
  canvas: HTMLCanvasElement,
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas,
  clip: Clip,
) {
  const ctx = canvas.getContext("2d")!;
  const { width: w, height: h } = canvas;
  const sw = "videoWidth" in source ? source.videoWidth : source.width;
  const sh = "videoHeight" in source ? source.videoHeight : source.height;
  if (!sw || !sh) return;
  const scale = (clip.fit === "Fill" ? Math.max : Math.min)(w / sw, h / sh);
  const offset = clip.fit === "Fill" ? clip.focus / 100 : 0.5;
  ctx.fillStyle = "#07080a";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, (w - sw * scale) * offset, (h - sh * scale) * offset, sw * scale, sh * scale);
  if (!clip.caption.trim()) return;
  const text = clip.caption.trim().replace(/\s+/g, " ");
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let font = Math.round(Math.min(w * 0.072, h * 0.093));
  let lines: string[];
  do {
    ctx.font = "bold " + font + "px Arial, sans-serif";
    lines = [""];
    for (const word of text.split(" ")) {
      const i = lines.length - 1;
      const next = (lines[i] + " " + word).trim();
      if (lines[i] && ctx.measureText(next).width > w * 0.81) lines.push(word);
      else lines[i] = next;
    }
    if (lines.length * font * 1.24 < h * 0.46 && lines.every((line) => ctx.measureText(line).width <= w * 0.81)) break;
    font -= 2;
  } while (font > 12);
  const step = font * 1.24;
  const height = lines.length * step + font * 0.48;
  const y = clip.placement === "Top" ? h * 0.1 : clip.placement === "Middle" ? (h - height) / 2 : h * 0.82 - height;
  const width = Math.min(w * 0.9, Math.max(...lines.map((line) => ctx.measureText(line).width)) + font);
  ctx.fillStyle = "rgba(7,8,10,.82)";
  ctx.fillRect((w - width) / 2, y, width, height);
  ctx.fillStyle = "#cf1a49";
  ctx.fillRect((w - width) / 2, y, font * 0.1, height);
  ctx.fillStyle = "#fff";
  lines.forEach((line, i) => ctx.fillText(line, w / 2, y + font * 0.24 + (i + 0.5) * step, w * 0.81));
}
