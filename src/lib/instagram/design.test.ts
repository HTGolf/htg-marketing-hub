import { describe, expect, it } from "vitest";
import {
  LAYOUTS,
  applyLayout,
  applyTheme,
  applyWebsiteType,
  clampWeight,
  contrastText,
  coverRect,
  designPaths,
  designSchema,
  generatorAspect,
  groupPhotos,
  imageLayers,
  isDesignPathFor,
  layoutByKey,
  panFocus,
  parseDesign,
  stylePrompt,
  variations,
  type ImageSrc,
} from "./design";

const POST = "11111111-2222-4333-8444-555555555555";
const TPL = "99999999-2222-4333-8444-555555555555";
const src = (n: number, w = 2000, h = 1500): ImageSrc => ({ path: `${POST}/assets/0000000${n}-2222-4333-8444-555555555555.jpg`, width: w, height: h });

describe("layouts", () => {
  it("every built-in layout is a valid design with the photo frames it promises", () => {
    for (const l of LAYOUTS) {
      const d = l.build();
      expect(designSchema.safeParse(d).success, l.key).toBe(true);
      expect(imageLayers(d)).toHaveLength(l.photos);
    }
  });

  it("switching layout keeps photos and text by role", () => {
    const hero = layoutByKey("hero")!.build();
    imageLayers(hero)[0].src = src(1);
    const head = hero.layers.find((l) => l.type === "text" && l.role === "headline");
    if (head?.type === "text") head.text = "Spin you can trust";
    const split = applyLayout(hero, layoutByKey("split")!.build());
    expect(imageLayers(split)[0].src).toEqual(src(1));
    expect(split.layers.find((l) => l.type === "text" && l.role === "headline")).toMatchObject({ text: "Spin you can trust" });
    // The footer is the layout's own, never replaced.
    expect(split.layers.find((l) => l.type === "text" && l.role === "footer")).toMatchObject({ text: "HARRY TAYLOR GOLF" });
  });
});

describe("variations", () => {
  it("makes one slide per photo group with the same text and styling", () => {
    const base = layoutByKey("hero")!.build();
    imageLayers(base)[0].src = src(1);
    const out = variations(base, groupPhotos([src(2), src(3), src(4)], 1));
    expect(out).toHaveLength(3);
    expect(out.map((d) => imageLayers(d)[0].src?.path)).toEqual([src(2).path, src(3).path, src(4).path]);
    for (const d of out) {
      expect(d.layers.filter((l) => l.type === "text").map((l) => (l.type === "text" ? l.text : ""))).toEqual(
        base.layers.filter((l) => l.type === "text").map((l) => (l.type === "text" ? l.text : "")),
      );
      expect(designSchema.safeParse(d).success).toBe(true);
    }
    // Ids are fresh, and the base is untouched.
    expect(out[0].layers[0].id).not.toBe(base.layers[0].id);
    expect(imageLayers(base)[0].src).toEqual(src(1));
  });

  it("groups photos by the number of frames", () => {
    expect(groupPhotos([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(groupPhotos([1, 2], 0)).toEqual([[1], [2]]);
  });
});

describe("geometry", () => {
  it("covers the frame and never shows an edge", () => {
    const frame = { x: 0, y: 0, w: 100, h: 125 };
    const r = coverRect(frame, { width: 2000, height: 1000 }, 1, 0.5, 0.5);
    expect(r.h).toBeCloseTo(125);
    expect(r.w).toBeCloseTo(250);
    expect(r.x).toBeCloseTo(-75);
    // A focal point at the far left is clamped to the photo's edge.
    expect(coverRect(frame, { width: 2000, height: 1000 }, 1, 0, 0.5).x).toBe(0);
    expect(coverRect(frame, { width: 2000, height: 1000 }, 1, 1, 0.5).x).toBeCloseTo(-150);
  });

  it("panning moves the focus the opposite way and stays inside", () => {
    const f = panFocus({ w: 100, h: 100 }, { width: 200, height: 100 }, 1, 0.5, 0.5, 10, 0);
    expect(f.fx).toBeLessThan(0.5);
    const far = panFocus({ w: 100, h: 100 }, { width: 200, height: 100 }, 1, 0.5, 0.5, 1000, 0);
    expect(far.fx).toBeCloseTo(0.25);
    expect(far.fy).toBe(0.5);
  });

  it("picks the nearest generator ratio", () => {
    expect(generatorAspect(1)).toBe("1:1");
    expect(generatorAspect(0.8)).toBe("1:1");
    expect(generatorAspect(1.91)).toBe("3:2");
    expect(generatorAspect(0.55)).toBe("9:16");
  });
});

describe("paths and parsing", () => {
  it("accepts only this post's assets and templates", () => {
    expect(isDesignPathFor(POST, src(1).path)).toBe(true);
    expect(isDesignPathFor(POST, `templates/${TPL}/00000001-2222-4333-8444-555555555555.png`)).toBe(true);
    expect(isDesignPathFor(TPL, src(1).path)).toBe(false);
    expect(isDesignPathFor(POST, `${POST}/src/00000001-2222-4333-8444-555555555555.jpg`)).toBe(false);
    expect(isDesignPathFor(POST, `${POST}/assets/../x.jpg`)).toBe(false);
  });

  it("lists the files a design uses and rejects junk", () => {
    const d = layoutByKey("grid")!.build();
    imageLayers(d)[0].src = src(1);
    imageLayers(d)[1].src = src(1);
    imageLayers(d)[2].src = src(2);
    expect(designPaths(d)).toEqual([src(1).path, src(2).path]);
    expect(parseDesign({ v: 2 })).toBeNull();
    expect(parseDesign(d)).not.toBeNull();
  });

  it("adds the style to a photo prompt", () => {
    expect(stylePrompt("  A wedge  on wet turf ", "golden hour")).toBe("A wedge on wet turf. Style: golden hour");
    expect(stylePrompt("A wedge", "")).toBe("A wedge");
  });
});

describe("templates", () => {
  it("keep their own words and photos, and fill only empty frames", () => {
    const tpl = layoutByKey("duo")!.build();
    imageLayers(tpl)[0].src = src(9);
    const head = tpl.layers.find((l) => l.type === "text" && l.role === "headline");
    if (head?.type === "text") head.text = "Template words";
    const current = layoutByKey("hero")!.build();
    imageLayers(current)[0].src = src(1);
    const out = applyLayout(current, tpl, { text: false });
    expect(imageLayers(out).map((l) => l.src?.path)).toEqual([src(9).path, src(1).path]);
    expect(out.layers.find((l) => l.type === "text" && l.role === "headline")).toMatchObject({ text: "Template words" });
  });
});

describe("brand styling", () => {
  it("keeps weights inside what each font has", () => {
    expect(clampWeight("display", 900)).toBe(700);
    expect(clampWeight("display", 120)).toBe(300);
    expect(clampWeight("sans", 640)).toBe(650);
  });

  it("picks readable text for a colour", () => {
    expect(contrastText("#F4F2EE")).toBe("#0A0A0A");
    expect(contrastText("#BC133E")).toBe("#FFFFFF");
    expect(contrastText("#0A0A0A")).toBe("#FFFFFF");
  });

  it("restyles every text layer in the website type by role", () => {
    const d = applyWebsiteType(layoutByKey("carousel")!.build());
    const texts = d.layers.filter((l) => l.type === "text");
    const head = texts.find((t) => t.role === "headline")!;
    const tag = texts.find((t) => t.role === "tag")!;
    const sub = texts.find((t) => t.role === "sub")!;
    expect(head).toMatchObject({ font: "display", weight: 700, uppercase: true });
    expect(tag).toMatchObject({ font: "mono", uppercase: true });
    expect(sub.font).toBe("sans");
    expect(head.text).toBe("The HTG shop is open.");
    expect(designSchema.safeParse(d).success).toBe(true);
  });

  it("recolours a design to a theme, fades following the background", () => {
    const d = applyTheme(layoutByKey("hero")!.build(), "paper");
    expect(d.background).toBe("#F4F2EE");
    const fade = d.layers.find((l) => l.type === "shape")!;
    expect(fade.type === "shape" && fade.color).toBe("#F4F2EE");
    const head = d.layers.find((l) => l.type === "text" && l.role === "headline")!;
    expect(head.type === "text" && head.color).toBe("#0A0A0A");
    const tag = d.layers.find((l) => l.type === "text" && l.role === "tag")!;
    expect(tag.type === "text" && tag.pill?.color).toBe("#BC133E");
  });

  it("reads designs saved before the new controls existed", () => {
    const old = {
      v: 1, layout: "hero", background: "#0F2418", photoStyle: "x",
      layers: [
        { id: "i1", type: "image", box: { x: 0, y: 0, w: 1, h: 1 }, src: null, zoom: 1, fx: 0.5, fy: 0.5, radius: 0, tint: null },
        { id: "t1", type: "text", box: { x: 0.1, y: 0.1, w: 0.8, h: 0.1 }, text: "Hi", role: "tag", font: "sans", weight: 600, size: 0.03, color: "#FFFFFF", align: "left", uppercase: false, tracking: 0, lineHeight: 1.1, italic: false, pill: { color: "#E6D9B8", outline: true } },
        { id: "s1", type: "shape", box: { x: 0, y: 0, w: 1, h: 0.5 }, kind: "fade-down", color: "#0F2418", opacity: 0.8, radius: 0 },
      ],
    };
    const d = parseDesign(old)!;
    expect(d).not.toBeNull();
    const [img, text, shape] = d.layers;
    expect(img.type === "image" && img.adjust).toEqual({ brightness: 1, contrast: 1, saturation: 1, blur: 0, grayscale: false });
    expect(text.type === "text" && text.pill).toEqual({ color: "#E6D9B8", outline: true, radius: 1, pad: 1 });
    expect(shape.type === "shape" && shape.rotation).toBe(0);
  });
});
