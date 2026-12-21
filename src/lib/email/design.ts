import { photos } from "./photos";
export { photos } from "./photos";
import { blocksFrom, makeBlock, MAX_BLOCKS, type Block, type BlockKind } from "./blocks";
import { emptyDraft, type Draft } from "./model";

export const labels: Record<BlockKind, string> = {
  heading: "Heading",
  text: "Text",
  image: "Image",
  button: "Button",
  divider: "Divider",
  spacer: "Spacer",
};

export const templates = ["Product feature", "Short game tip", "Welcome", "Blank"] as const;
export type Template = (typeof templates)[number];
const green = "#153B31",
  ivory = "#F9F7EE",
  ink = "#161F23",
  white = "#FFFFFF";

function part(kind: BlockKind, id: string, patch: Partial<Block>) {
  return {
    ...makeBlock(kind),
    id,
    align: "center" as const,
    background: ivory,
    color: green,
    inset: 34,
    padding: 10,
    ...patch,
  };
}
export function template(name: Template): Draft {
  const masthead = part("text", "masthead", {
    text: "H A R R Y   T A Y L O R   G O L F",
    font: "Arial",
    size: 12,
    bold: true,
    background: green,
    color: ivory,
    padding: 16,
    inset: 6,
  });
  const image = part("image", "photo", {
    src: photos[0].url,
    alt: photos[0].name,
    inset: 0,
    padding: 0,
    width: 100,
    radius: 0,
  });
  const heading = part("heading", "headline", {
    text: "It starts with the grip.",
    size: 42,
    font: "Georgia",
    bold: false,
    padding: 6,
    inset: 18,
  });
  const body = part("text", "message", {
    text: "A fresh glove is a small change you can feel on every swing. Find your fit before your next round.",
    bold: false,
    font: "Arial",
    size: 16,
    inset: 44,
  });
  const cta = part("button", "cta", {
    text: "Shop Harry Taylor Golf",
    font: "Arial",
    bold: true,
    fill: green,
    color: white,
    radius: 4,
    padding: 15,
    url: emptyDraft.url,
  });
  const space = part("spacer", "space", { padding: 10 });
  const end = { ...space, id: "end" };
  if (name === "Blank") return { ...emptyDraft, blocks: [] };
  if (name === "Welcome")
    return {
      ...emptyDraft,
      subject: "Welcome to Harry Taylor Golf",
      preheader: "Start with the part of your game you want to improve.",
      segment: "welcome",
      blocks: [
        { ...masthead, background: ink },
        { ...space, background: white },
        { ...heading, text: "Glad you’re here.", background: white, color: ink },
        {
          ...body,
          background: white,
          color: ink,
          text: "Hi {{first_name}},\n\nThanks for joining Harry Taylor Golf. We’ll share ways to practice, ideas for choosing your clubs and a first look at new gear.",
        },
        { ...cta, fill: "#B6193B", text: "Explore the collection", background: white },
        { ...end, background: white },
        { ...image, src: photos[2].url, alt: photos[2].name },
      ],
    };
  if (name === "Short game tip")
    return {
      ...emptyDraft,
      subject: "A simple way to find your stock wedge distance",
      preheader: "One target, ten shots and a number you can trust.",
      blocks: [
        masthead,
        space,
        part("text", "kicker", { text: "SHORT GAME   /   01", size: 12, bold: true, color: "#86623B", align: "left" }),
        { ...heading, text: "Know your carry.", align: "left", inset: 34 },
        part("divider", "rule", { fill: "#B6B3A4", width: 100 }),
        {
          ...body,
          align: "left",
          inset: 34,
          text: "Hi {{first_name}},\n\nOn your next range visit, hit ten shots with one wedge and the same comfortable swing. Watch where each ball lands, before it rolls.\n\nWrite down the carry distance of the middle group. That’s your starting point the next time you’re between clubs.",
        },
        { ...cta, text: "Explore the collection", align: "left" },
        end,
      ],
    };
  return {
    ...emptyDraft,
    subject: "A fresh grip for your next round",
    preheader: "Find the golf glove that fits your game.",
    blocks: [masthead, image, space, heading, body, cta, end],
  };
}

export function startDesign(d: Draft): Draft {
  if (d.blocks) return d;
  const blocks = blocksFrom(d);
  return { ...d, blocks: [{ ...template("Product feature").blocks![0], background: ink }, ...blocks] };
}

// A drop position is a gap in the original array, before removing the dragged block.
export function place(blocks: Block[], block: Block, gap: number): Block[] {
  const old = blocks.findIndex((b) => b.id === block.id);
  if (old === -1 && blocks.length >= MAX_BLOCKS) return blocks;
  if (old === gap || (old >= 0 && gap === old + 1)) return blocks;
  const next = blocks.filter((b) => b.id !== block.id);
  next.splice(Math.max(0, gap - (old >= 0 && old < gap ? 1 : 0)), 0, block);
  return next;
}

export type Copy = Pick<Draft, "subject" | "preheader" | "headline" | "body" | "button">;
export function applyCopy(d: Draft, copy: Copy) {
  const blocks = [...blocksFrom(d)];
  const replace = (kind: BlockKind, id: string, text: string) => {
    const candidates = blocks.filter((b) => b.kind === kind);
    const block =
      candidates.find((b) => b.id === id) ??
      (kind === "text" ? candidates.sort((a, b) => b.text.length - a.text.length)[0] : candidates[0]);
    if (block) blocks[blocks.indexOf(block)] = { ...block, text };
    else if (text && blocks.length < MAX_BLOCKS)
      blocks.push({ ...makeBlock(kind), text, ...(kind === "button" ? { url: d.url } : {}) });
  };
  replace("heading", "headline", copy.headline);
  replace("text", "message", copy.body);
  replace("button", "cta", copy.button);
  return { ...copy, blocks };
}
