"use client";
import Konva from "konva";
import { useEffect, useRef } from "react";
import { loadPicture, pieceNode, type Artwork, type Piece } from "./artwork";
import "@fontsource-variable/oswald/wght.css";

export type ExportArt = (type: string) => Promise<Blob | null>;
export function ArtStage({
  design,
  index,
  select,
  change,
  ready,
  note,
}: {
  design: Artwork;
  index: number;
  select: (index: number) => void;
  change: (i: number, patch: Partial<Piece>) => void;
  ready: (fn: ExportArt | null) => void;
  note: (message: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const cache = useRef(new Map<string, Promise<HTMLImageElement>>());
  useEffect(() => {
    const container = host.current!;
    const width = 600,
      height = design.height;
    const stage = new Konva.Stage({ container, width, height });
    const layer = new Konva.Layer(),
      tools = new Konva.Layer();
    const transform = new Konva.Transformer({
      anchorSize: 10,
      anchorCornerRadius: 3,
      borderStroke: "#3385ff",
      anchorStroke: "#3385ff",
      flipEnabled: false,
      boundBoxFunc: (old, b) => (b.width < 10 || b.height < 10 ? old : b),
    });
    stage.add(layer, tools);
    tools.add(transform);
    layer.add(new Konva.Rect({ width, height, fill: design.background, listening: false }));
    const resize = () => {
      const scale = Math.min(1, container.clientWidth / width, 550 / height);
      if (scale > 0) {
        stage.size({ width: width * scale, height: height * scale });
        stage.scale({ x: scale, y: scale });
      }
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    let closed = false;
    async function render() {
      const sources = new Set(design.pieces.map((p) => p.src));
      for (const src of cache.current.keys()) if (!sources.has(src)) cache.current.delete(src);
      await document.fonts.load('bold 48px "Oswald Variable"');
      const images = await Promise.all(
        design.pieces.map((p) => {
          if (!p.src) return;
          if (!cache.current.has(p.src)) cache.current.set(p.src, loadPicture(p.src));
          return cache.current.get(p.src);
        }),
      );
      if (closed) return;
      design.pieces.forEach((p, i) => {
        const node: Konva.Shape = pieceNode(p, images[i]);
        layer.add(node);
        if (i === index && !p.locked && !p.hidden) transform.nodes([node]);
        // Wait until release before changing selection so the first drag is never interrupted.
        node.on("click tap", () => select(i));
        node.on("dragend transformend", () => {
          change(i, {
            x: node.x(),
            y: node.y(),
            rotation: node.rotation(),
            scaleX: node.scaleX(),
            scaleY: node.scaleY(),
          });
          select(i);
        });
      });
      stage.on("click tap", (e) => {
        if (e.target === stage) select(-1);
      });
      ready((type) =>
        layer.toBlob({
          width: width * stage.scaleX(),
          height: height * stage.scaleY(),
          pixelRatio: 2 / stage.scaleX(),
          mimeType: type,
          quality: 0.93,
        }),
      );
    }
    render().catch(() => {
      if (!closed) note("An image could not load. Replace it or choose a preset.");
    });
    return () => {
      closed = true;
      ready(null);
      observer.disconnect();
      stage.destroy();
    };
    // Only rebuild when the selection or the immutable design changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, index]);
  return <div data-testid="banner-stage" className="flex min-h-36 w-full justify-center overflow-hidden" ref={host} />;
}
