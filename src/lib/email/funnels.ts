import type { Design, Offer } from "./catalog";
import { makeBlock, type Block, type BlockKind } from "./blocks";
import { guides, guidePath } from "./guides";
import { photo, type Photo } from "./photos";
import { links, shop } from "./shop";
import { emptyDraft, type Draft } from "./model";

export const funnels: Design[] = guides.map((g) => ({
  category: "Funnels",
  style: "poster",
  name: g.name,
  guide: g.slug,
  photo: g.hero,
  target: g.target,
  subject: g.subject,
  body: g.intro,
  headline: g.headline,
}));
export function buildFunnel(d: Design, offer?: Offer): Draft {
  const g = guides.find((g) => g.slug === d.guide)!;
  const { ink, paper } = g;
  const url = offer?.destination.trim() || shop(g.target);
  const guide = "https://htg-marketing-hub.vercel.app" + guidePath(g.slug);
  const button = links[g.target][0] + "  →";
  const blocks: Block[] = [];
  let background = paper;
  const add = (kind: BlockKind, id: string, text: string, patch: Partial<Block> = {}) =>
    blocks.push({
      ...makeBlock(kind),
      id,
      text,
      align: "center",
      background,
      color: background === ink ? "#FFFFFF" : ink,
      font: "Arial",
      bold: kind !== "text",
      padding: 10,
      inset: 26,
      ...patch,
    });
  const image = (id: string, key: Photo, link = url) =>
    add("image", id, "", { src: photo(key).url, alt: photo(key).name, inset: 0, padding: 0, url: link });
  const cta = (id: string, label: string, link: string) =>
    add("button", id, label, {
      url: link,
      color: background === ink ? ink : "#FFFFFF",
      fill: background === ink ? paper : ink,
      radius: 40,
      padding: 18,
      size: 16,
    });
  const heading = (id: string, title: string) => add("heading", id, title, { size: 32, padding: 8 });
  const copy = (id: string, text: string) => add("text", id, text, { size: 17, inset: 32 });
  const space = (id: string) => add("spacer", id, "");
  image("photo", g.hero);
  heading("headline", g.headline);
  copy("message", g.intro);
  if (offer) {
    add("heading", "offer", offer.offer.trim(), { size: 26 });
    copy(
      "terms",
      [offer.code.trim() && "Use code " + offer.code.trim(), offer.terms.trim()].filter(Boolean).join("\n"),
    );
  }
  cta("cta", button, url);
  space("break");
  background = "#FFFFFF";
  add("text", "label", "H T G    /    F I E L D   G U I D E", { size: 12, bold: true, padding: 22 });
  heading("question", g.question);
  copy("prompt", g.prompt);
  g.choices.forEach(([choice], index) => {
    background = index === 1 ? paper : ink;
    add("text", "pick" + index, choice + "   →", { bold: true, size: 18, padding: 19, url: guide + "?pick=" + index });
  });
  background = ink;
  image("chapter", g.feature, guide);
  heading("lesson", g.lesson);
  copy("advice", g.advice);
  cta("guide", "Open the field guide  →", guide);
  space("pause");
  background = paper;
  image("product", g.detail);
  space("lead");
  heading("close", g.close);
  copy("summary", g.summary);
  cta("shop", button, url);
  space("end");
  return {
    ...emptyDraft,
    subject: offer ? offer.offer.trim() + " · " + d.name : g.subject,
    preheader: g.intro,
    headline: g.headline,
    body: g.intro,
    button,
    url,
    blocks,
  };
}
