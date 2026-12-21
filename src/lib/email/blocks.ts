import { localPhoto } from "./photos";
import { z } from "zod";
import type { Draft } from "./model";

export const MAX_BLOCKS = 40;
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const distance = z.int().min(0).max(80);
export const blockSchema = z.object({
  second: z.object({ src: z.string().max(2000), alt: z.string().max(300), url: z.string().max(2000) }).optional(),
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  kind: z.enum(["heading", "text", "image", "button", "divider", "spacer"]),
  text: z.string().max(6000),
  url: z.string().max(2000),
  src: z.string().max(2000),
  alt: z.string().max(300),
  align: z.enum(["left", "center", "right"]),
  color,
  background: color,
  fill: color,
  font: z.enum(["Arial", "Georgia", "Verdana", "Trebuchet MS", "Courier New"]),
  size: z.int().min(10).max(72),
  bold: z.boolean(),
  italic: z.boolean(),
  padding: distance,
  inset: distance,
  radius: distance,
  width: z.int().min(10).max(100),
});
export const blocksSchema = z
  .array(blockSchema)
  .max(MAX_BLOCKS)
  .refine((rows) => new Set(rows.map((b) => b.id)).size === rows.length, "Duplicate block identifier.");
export type Block = z.infer<typeof blockSchema>;
export type BlockKind = Block["kind"];

export function makeBlock(kind: BlockKind): Block {
  return {
    id: crypto.randomUUID(),
    kind,
    text:
      kind === "heading"
        ? "Your headline"
        : kind === "text"
          ? "Write your message here."
          : kind === "button"
            ? "Shop now"
            : "",
    url: kind === "button" ? "https://www.harrytaylorgolf.com/" : "",
    src: "",
    alt: "",
    align: kind === "text" || kind === "heading" ? "left" : "center",
    background: "#FFFFFF",
    fill: kind === "divider" ? "#BEC3C9" : "#AD1537",
    color: kind === "button" ? "#FFFFFF" : "#17191D",
    font: kind === "heading" ? "Georgia" : "Arial",
    size: kind === "heading" ? 36 : kind === "button" ? 14 : 16,
    bold: kind === "button",
    italic: false,
    padding: kind === "image" ? 0 : 14,
    inset: kind === "image" ? 0 : 32,
    radius: kind === "button" ? 4 : 0,
    width: 100,
  };
}
export function blocksFrom(d: Draft): Block[] {
  if (d.blocks) return d.blocks;
  const blocks: Block[] = [];
  if (d.image) blocks.push({ ...makeBlock("image"), id: "photo", src: d.image, alt: d.headline });
  blocks.push(
    { ...makeBlock("heading"), id: "headline", text: d.headline },
    { ...makeBlock("text"), id: "message", text: d.body },
  );
  if (d.button) blocks.push({ ...makeBlock("button"), id: "cta", align: "left", url: d.url, text: d.button });
  return blocks;
}
function safe(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch {
    return "";
  }
}
export function imageSource(value: string) {
  return localPhoto(value) ? value : safe(value);
}
function esc(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
export function visualProblem(d: Draft) {
  const result = blocksSchema.safeParse(d.blocks);
  if (!result.success) return "Check the text length and formatting of each block.";
  if (!result.data.some((b) => ["text", "heading"].includes(b.kind) && b.text.trim()))
    return "Include a heading or text in your email.";
  for (const [i, b] of result.data.entries()) {
    const at = "Block " + (i + 1);
    if ((b.url || b.kind === "button") && !safe(b.url)) return at + " needs an HTTPS destination.";
    if (b.second && (!imageSource(b.second.src) || (b.second.url && !safe(b.second.url))))
      return at + " needs a second photo and a valid link.";
    if (b.kind === "image" && !imageSource(b.src)) return at + " needs an image.";
    if (["text", "heading", "button"].includes(b.kind) && !b.text.trim()) return at + " needs text.";
  }
  if (new TextEncoder().encode(renderVisual(d, "", "", "Alex").html).length > 90000)
    return "Shorten this email to prevent clipping.";
  return "";
}

export function renderVisual(d: Draft, address: string, unsubscribe: string, name: string) {
  const personalize = (s: string) =>
    s.replaceAll(
      "{{first_name}}",
      () =>
        name
          .replace(/[\r\n]/g, " ")
          .trim()
          .slice(0, 80) || "there",
    );
  const text: string[] = [];
  const content = (d.blocks || [])
    .map((value) => {
      const result = blockSchema.safeParse(value);
      if (!result.success) return "";
      const b = result.data;
      const url = safe(b.url),
        image = imageSource(b.src);
      const label = personalize(b.kind === "image" ? b.alt : b.text);
      const anchor = (inner: string, style: string) =>
        url ? '<a style="' + style + '" href="' + esc(url) + '">' + inner + "</a>" : inner;
      if (["image", "text", "heading", "button"].includes(b.kind) && (label || url))
        text.push(label + (url ? " → " + url : ""));
      const type = b.kind === "text" ? 1.55 : b.kind === "heading" ? 1.15 : 1.25;
      const font =
        "font-family:'" +
        b.font +
        "'," +
        (b.font === "Georgia" ? "serif" : "sans-serif") +
        ";font-weight:" +
        (b.bold ? "bold" : "normal") +
        ";font-style:" +
        (b.italic ? "italic" : "normal") +
        ";font-size:" +
        b.size +
        "px;line-height:" +
        type +
        ";color:" +
        b.color +
        ";";
      const copy = esc(label).replace(/\r?\n/g, "<br>");
      let inner = "";
      if (b.kind === "image" && image) {
        const img =
          '<img width="' +
          Math.round(((600 - 2 * b.inset) * b.width) / 100) +
          '" alt="' +
          esc(label) +
          '" src="' +
          esc(image) +
          '" style="display:inline-block;vertical-align:middle;font:16px/1.4 Arial,sans-serif;color:' +
          b.color +
          ";height:auto;max-width:100%;width:" +
          b.width +
          "%;border:0;border-radius:" +
          b.radius +
          'px">';
        inner = anchor(img, "text-decoration:none");
        if (b.second) {
          const src = imageSource(b.second.src),
            link = safe(b.second.url);
          const other =
            '<img width="' +
            Math.round(((296 - b.inset) * b.width) / 100) +
            '" src="' +
            esc(src) +
            '" alt="' +
            esc(b.second.alt) +
            '" style="display:inline-block;height:auto;max-width:100%;width:' +
            b.width +
            "%;border-radius:" +
            b.radius +
            'px">';
          const td = '<td width="50%" valign="top" class="pair" align="' + b.align + '">';
          const first = inner.replace(
            /width="[0-9]+"/,
            'width="' + Math.round(((296 - b.inset) * b.width) / 100) + '"',
          );
          inner =
            '<table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>' +
            td +
            first +
            "</td>" +
            td +
            (link ? '<a href="' + esc(link) + '">' + other + "</a>" : other) +
            "</td></tr></table>";
          text.push(b.second.alt + (link ? " → " + link : ""));
        }
      } else if (b.kind === "divider") {
        inner =
          '<table role="presentation" align="' +
          b.align +
          '" cellpadding="0" cellspacing="0" width="' +
          b.width +
          '%"><tr><td height="2" bgcolor="' +
          b.fill +
          '" style="font-size:0;line-height:2px">&nbsp;</td></tr></table>';
      } else if (b.kind === "button") {
        inner =
          '<table role="presentation" align="' +
          b.align +
          '" cellpadding="0" cellspacing="0"><tr><td bgcolor="' +
          b.fill +
          '" style="border-radius:' +
          b.radius +
          "px;mso-padding-alt:14px 24px;" +
          font +
          '">' +
          anchor(
            copy,
            font + "display:inline-block;padding:14px 24px;text-decoration:none;border-radius:" + b.radius + "px;",
          ) +
          "</td></tr></table>";
      } else if (b.kind === "text" || b.kind === "heading") {
        const tag = b.kind === "text" ? "p" : "h2";
        inner = "<" + tag + ' style="margin:0;' + font + '">' + anchor(copy, "color:" + b.color) + " </" + tag + ">";
      }
      return (
        '<tr><td bgcolor="' +
        b.background +
        '" align="' +
        b.align +
        '" style="padding:' +
        b.padding +
        "px " +
        b.inset +
        'px;line-height:0;word-break:break-word;overflow-wrap:anywhere">' +
        inner +
        "</td></tr>"
      );
    })
    .join("");
  const link = safe(unsubscribe);
  text.push("Harry Taylor Golf", address, link ? "Unsubscribe " + link : "Preview only");
  const footer =
    '<tr><td align="center" style="padding:22px 8%;font:12px/1.65 Arial,sans-serif;color:#53565d;background:#f4f2ed">Harry Taylor Golf<br>' +
    esc(address) +
    "<br>" +
    (link ? '<a style="color:#30343a" href="' + esc(link) + '">Unsubscribe</a>' : "Unsubscribe · preview only") +
    "</td></tr>";
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@media screen and (max-width:480px){.pair{display:block!important;width:100%!important}}</style></head><body style="margin:0;background:#f4f2ed"><div style="display:none;max-height:0;overflow:hidden">' +
    esc(personalize(d.preheader)) +
    '</div><table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;max-width:600px;margin:auto;background:white">' +
    content +
    footer +
    "</table></body></html>";
  return { subject: personalize(d.subject), html, text: text.filter(Boolean).join("\n\n") };
}
