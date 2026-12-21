import { z } from "zod";
import { blocksSchema, visualProblem, renderVisual } from "./blocks";

export const audiences = {
  all: "All subscribers",
  buyers: "Past buyers",
  prelaunch: "Pre-launch list",
  welcome: "New Shopify signups",
};
export const copySchema = z.object({
  subject: z.string(),
  preheader: z.string(),
  headline: z.string(),
  body: z.string(),
  button: z.string(),
});
export const draftSchema = z.object({
  blocks: blocksSchema.optional(),
  subject: z
    .string()
    .trim()
    .max(140)
    .regex(/^[^\r\n]*$/),
  preheader: z.string().trim().max(180),
  headline: z.string().trim().max(140),
  body: z.string().trim().max(6000),
  button: z.string().trim().max(55),
  url: z.string().trim().max(2000),
  image: z.string().trim().max(2000),
  segment: z.enum(["all", "buyers", "prelaunch", "welcome"]),
});
export type Draft = z.infer<typeof draftSchema>;
export const emptyDraft: Draft = {
  subject: "",
  preheader: "",
  headline: "",
  body: "",
  button: "Shop Harry Taylor Golf",
  url: "https://www.harrytaylorgolf.com/",
  image: "",
  segment: "all",
};
export type Campaign = {
  id: string;
  revision: number;
  draft: Draft;
  state: "draft" | "scheduled" | "active" | "stopped";
  starts_at: string | null;
  total: number;
  accepted: number;
  delivered: number;
  bounced: number;
  failed: number;
  complained: number;
  opted_out: number;
  skipped: number;
};
export type Board = {
  counts: Record<"all" | "prelaunch" | "buyers" | "unknown" | "blocked", number>;
  campaigns: Campaign[];
};
export type Setup = {
  storage: boolean;
  ai: boolean;
  operator: boolean;
  test: boolean;
  live: boolean;
  shopify: boolean;
  address: string;
};

export function https(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}
export function problem(d: Draft) {
  if (d.blocks) return !d.subject.trim() ? "Add a subject line." : visualProblem(d);
  if (!d.subject.trim() || !d.headline.trim() || !d.body.trim()) return "Add a subject, headline and message.";
  if (d.button && !https(d.url)) return "Add an HTTPS destination for the button.";
  if (d.image && !https(d.image)) return "Use an HTTPS image URL.";
  return "";
}
function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
export function renderEmail(d: Draft, address: string, unsubscribe: string, firstName: string) {
  if (d.blocks) return renderVisual(d, address, unsubscribe, firstName);
  const personalize = (s: string) =>
    s.replaceAll("{{first_name}}", () => firstName.replace(/[\r\n]/g, " ").trim() || "there");
  const e = (s: string) => escape(personalize(s));
  const url = https(d.url),
    photo = https(d.image);
  const subject = personalize(d.subject);
  const text = [
    personalize(d.headline),
    personalize(d.body),
    d.button && url ? personalize(d.button) + " → " + url : "",
    "Harry Taylor Golf",
    address,
    unsubscribe ? "Unsubscribe " + unsubscribe : "Preview only",
  ]
    .filter(Boolean)
    .join("\n\n");
  const html = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"></head>
<body style="margin:0;background:#f4f2ed;font:16px/1.6 Arial,sans-serif;color:#17191d;overflow-wrap:anywhere">
<div style="display:none;max-height:0;overflow:hidden">${e(d.preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:auto;background:white">
<tr><td align="center" style="background:#10161b;color:white;letter-spacing:3px;padding:22px 8px;font:bold 13px Arial;border-bottom:3px solid #b9183d">HARRY TAYLOR GOLF</td></tr>
${photo ? '<tr><td><img alt="" src="' + escape(photo) + '" width="600" style="display:block;width:100%;height:auto"></td></tr>' : ""}
<tr><td style="padding:34px 7% 40px"><h1 style="margin:0 0 20px;font:normal 36px/1.1 Georgia,serif">${e(d.headline)}</h1>
<div style="color:#323a41">${e(d.body).replace(/\r?\n/g, "<br>")}</div>
${d.button && url ? '<p style="margin:28px 0 0"><a style="display:inline-block;background:#ad1537;color:white;text-decoration:none;font:bold 14px Arial;padding:16px 24px;border-radius:3px" href="' + escape(url) + '">' + e(d.button) + "</a></p>" : ""}
</td></tr><tr><td align="center" style="padding:24px 8%;background:#f4f2ed;font:12px/1.65 Arial;color:#53565d">Harry Taylor Golf<br>${escape(address)}<br>
${unsubscribe ? '<a style="color:#30343a" href="' + escape(unsubscribe) + '">Unsubscribe</a>' : "Unsubscribe · preview only"}</td></tr></table></body></html>`;
  return { subject, html, text };
}
