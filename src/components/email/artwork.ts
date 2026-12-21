import Konva from "konva";
import { photo, type Photo } from "../../lib/email/photos";

export type Piece = {
  kind: "text" | "image" | "rect" | "circle" | "wave" | "seal";
  x: number;
  y: number;
  width?: number;
  height?: number;
  radius?: number;
  cornerRadius?: number;
  fill?: string;
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fontStyle?: string;
  align?: string;
  letterSpacing?: number;
  stroke?: string;
  strokeWidth?: number;
  rotation?: number;
  opacity?: number;
  scaleX?: number;
  scaleY?: number;
  src?: string;
  locked?: boolean;
  hidden?: boolean;
  zoom?: number;
  focusX?: number;
  focusY?: number;
  name?: string;
};
export type Artwork = { height: number; background: string; pieces: Piece[] };
const white = "#ffffff",
  navy = "#102856",
  sky = "#c6eaff",
  forest = "#073e34",
  lime = "#e0ff73",
  cream = "#fff5e6",
  red = "#bb133d";
const type = "Oswald Variable";
export function title(text: string, y: number, fontSize: number, fill: string, extra: Partial<Piece> = {}): Piece {
  return {
    kind: "text",
    text,
    x: 0,
    y,
    width: 600,
    fontFamily: type,
    fontStyle: "bold",
    fontSize,
    fill,
    align: "center",
    ...extra,
  };
}
const picture = (
  key: Photo,
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<Piece> = {},
): Piece => ({ kind: "image", x, y, width, height, src: photo(key).url, name: photo(key).name, ...extra });
const logo = (y: number): Piece => picture("logo", 185, y, 230, 15);
const box = (x: number, y: number, width: number, height: number, fill: string, rotation = 0): Piece => ({
  kind: "rect",
  x,
  y,
  width,
  height,
  fill,
  rotation,
});
const wave = (y: number, fill: string): Piece => ({ kind: "wave", x: 0, y, fill });
const badge = (x: number, y: number, fill: string, label: string, color: string): Piece[] => [
  { kind: "seal", x, y, fill, radius: 62, rotation: 8 },
  title(label, y - 15, 24, color, { x: x - 62, width: 120, rotation: -10 }),
];
export const presets: Partial<Record<Photo, Artwork>> = {
  lofts: {
    height: 652,
    background: navy,
    pieces: [
      picture("set", 0, 228, 600, 398),
      wave(558, sky),
      box(-12, 208, 640, 78, navy, -4),
      logo(27),
      title("THREE LOFTS.", 61, 88, white, { letterSpacing: -2 }),
      title("ONE SET.", 148, 96, sky, { letterSpacing: -2 }),
      ...badge(490, 298, "#ffce55", "52/56/60", navy),
    ],
  },
  rotation: {
    height: 652,
    background: forest,
    pieces: [
      picture("grip", -105, 200, 820, 464),
      wave(558, lime),
      box(-10, 133, 640, 65, forest, 4),
      logo(26),
      title("A FRESH", 45, 85, white),
      title("GRIP.", 112, 130, lime, { stroke: forest, strokeWidth: 7 }),
      ...badge(110, 474, lime, "3 PACK", forest),
    ],
  },
  greens: {
    height: 652,
    background: red,
    pieces: [
      picture("repair", 0, 220, 600, 400),
      box(-10, 188, 630, 55, red, -3),
      logo(25),
      title("ON THE GREEN.", 51, 77, cream),
      title("OFF THE CLOCK.", 126, 74, white),
      wave(558, cream),
      ...badge(485, 525, red, "2 IN 1", white),
    ],
  },
  sand: {
    height: 402,
    background: navy,
    pieces: [
      picture("bunker", 0, 0, 600, 398),
      wave(308, navy),
      box(-10, 40, 242, 85, "#ffce55", -5),
      title("56° SAND", 47, 48, navy, { width: 222, rotation: -5 }),
    ],
  },
  change: {
    height: 470,
    background: forest,
    pieces: [
      picture("tee", 0, 0, 364, 455),
      picture("pocket", 322, 66, 300, 375, { rotation: 4 }),
      box(291, -5, 320, 120, lime, 4),
      title("SWAP IT OUT", 27, 42, forest, { x: 298, width: 310, rotation: 4 }),
      wave(376, forest),
    ],
  },
  clubhouse: {
    height: 478,
    background: red,
    pieces: [
      picture("opener", 0, -102, 600, 750),
      wave(384, red),
      box(-10, 26, 276, 75, cream, -4),
      title("THE 19TH", 34, 48, red, { width: 250, rotation: -4 }),
    ],
  },
};
export function initialArt(src: string): Artwork {
  for (const [key, art] of Object.entries(presets)) if (photo(key as Photo).url === src) return art;
  return {
    height: 360,
    background: "#0a0a0a",
    pieces: [
      { ...picture("grip", 0, 0, 600, 360), src: src || photo("grip").url, name: "Cover photo" },
      { ...box(0, 207, 600, 153, "#080808"), opacity: 0.78 },
      title("Make it your round.", 247, 48, white),
    ],
  };
}

// Render only known shapes. Photos use a centered cover crop, including replacements.
export function pieceNode(piece: Piece, image?: HTMLImageElement) {
  const { kind, src, hidden, locked, zoom = 1, focusX = 0.5, focusY = 0.5, ...config } = piece;
  const props = { ...config, draggable: !locked, listening: !locked, visible: !hidden };
  switch (kind) {
    case "text":
      return new Konva.Text({ ...props, lineHeight: 1.04, fillAfterStrokeEnabled: true });
    case "rect":
      return new Konva.Rect(props);
    case "circle":
      return new Konva.Circle(props);
    case "seal":
      return new Konva.Star({
        ...props,
        numPoints: 24,
        innerRadius: (piece.radius || 60) * 0.9,
        outerRadius: piece.radius || 60,
      });
    case "wave":
      return new Konva.Path({ ...props, data: "M0 46 C150 -38 285 114 455 42 Q525 14 600 30 L600 96 L0 96 Z" });
    case "image": {
      if (!image) throw new Error("Photo not loaded: " + src);
      const w = piece.width!,
        h = piece.height!,
        scale = Math.max(w / image.width, h / image.height) * zoom;
      return new Konva.Image({
        ...props,
        image,
        crop: {
          x: (image.width - w / scale) * focusX,
          y: (image.height - h / scale) * focusY,
          width: w / scale,
          height: h / scale,
        },
      });
    }
  }
}
export async function loadPicture(src: string) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.referrerPolicy = "no-referrer";
  img.src = src;
  await img.decode();
  return img;
}
