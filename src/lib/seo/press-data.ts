/**
 * Database side of press releases, backlinks and tracked AI-search questions, plus the backlink checker.
 * The hub never submits anything anywhere: the team pastes the text into BrandPush by hand.
 */
import { z } from "zod";
import { isMissingTableError } from "@/lib/calendar";
import type { ServerSupabase } from "@/lib/supabase/server";
import { allowLocal } from "./config";
import { DOFOLLOW_VALUES, PRESS_STATUSES, findLinkToSite, type BacklinkRow, type PressRelease } from "./press";
import { SEO_SETUP_MESSAGE, type Loaded } from "./store";
import { safeFetch, type Lookup } from "./url-safety";

export const PRESS_COLUMNS =
  "id,item_id,topic,headline,subheadline,dateline,body,boilerplate,contact,anchors,keywords,status,submitted_on,cost_usd,package_name,report_url,drafted_at,created_at,updated_at";
export const BACKLINK_COLUMNS = "id,press_id,url,outlet,found_on,dofollow,check_status,check_rel,check_detail,checked_at,created_at";
/** Per press of "Check links"; the least recently checked go first, so repeated presses cover the rest. */
export const MAX_LINK_CHECKS = 15;

const fail = <T>(error: { code?: string; message?: string }): Loaded<T> => ({
  ok: false,
  missing: isMissingTableError(error),
  message: isMissingTableError(error) ? SEO_SETUP_MESSAGE : (error.message ?? "Couldn't read press releases."),
});

export async function listPress(supabase: ServerSupabase): Promise<Loaded<{ releases: PressRelease[]; backlinks: BacklinkRow[] }>> {
  const [{ data: releases, error }, { data: backlinks, error: e2 }] = await Promise.all([
    supabase.from("seo_press_releases").select(PRESS_COLUMNS).order("created_at", { ascending: false }).limit(200),
    supabase.from("seo_backlinks").select(BACKLINK_COLUMNS).order("created_at", { ascending: true }).limit(2000),
  ]);
  if (error) return fail(error);
  if (e2) return fail(e2);
  return { ok: true, data: { releases: (releases ?? []) as PressRelease[], backlinks: (backlinks ?? []) as BacklinkRow[] } };
}

export async function getPress(supabase: ServerSupabase, id: string): Promise<Loaded<{ release: PressRelease; backlinks: BacklinkRow[] } | null>> {
  if (!z.guid().safeParse(id).success) return { ok: true, data: null };
  const { data, error } = await supabase.from("seo_press_releases").select(PRESS_COLUMNS).eq("id", id).maybeSingle();
  if (error) return fail(error);
  if (!data) return { ok: true, data: null };
  const { data: links, error: e2 } = await supabase.from("seo_backlinks").select(BACKLINK_COLUMNS).eq("press_id", id).order("created_at", { ascending: true });
  if (e2) return fail(e2);
  return { ok: true, data: { release: data as PressRelease, backlinks: (links ?? []) as BacklinkRow[] } };
}

const text = (max: number) => z.string().max(max).transform((s) => s.trim());
export const pressEditSchema = z.object({
  topic: text(2000).optional(),
  headline: text(300).optional(),
  subheadline: text(500).optional(),
  dateline: text(200).optional(),
  body: z.string().max(20000).optional(),
  boilerplate: z.string().max(3000).optional(),
  contact: z.string().max(1000).optional(),
  keywords: z.array(text(60)).max(10).optional(),
  anchors: z.array(z.object({ text: text(80), url: text(2000) })).max(10).optional(),
});

export const trackerSchema = z.object({
  status: z.enum(PRESS_STATUSES),
  submitted_on: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Date must be YYYY-MM-DD")
    .transform((s) => s || null),
  cost_usd: z
    .string()
    .trim()
    .transform((s) => (s === "" ? null : Number(s.replace(/[$,]/g, ""))))
    .refine((n) => n === null || (Number.isFinite(n) && n >= 0 && n < 1e7), "Cost must be a number"),
  package_name: text(200),
  report_url: text(1000).refine((s) => !s || /^https:\/\//i.test(s), "The report link must start with https://"),
});

export const backlinkSchema = z.object({
  url: z
    .string()
    .trim()
    .max(2000)
    .refine((s) => {
      try {
        return new URL(s).protocol === "https:";
      } catch {
        return false;
      }
    }, "Each link must be a full https:// address"),
  outlet: text(200).default(""),
  found_on: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .default(null),
  dofollow: z.enum(DOFOLLOW_VALUES).default("unknown"),
});

export interface LinkCheckDeps {
  fetchImpl?: typeof fetch;
  lookup?: Lookup;
  allowLocal?: boolean;
}

/**
 * Fetches one backlink page (public https hosts only, size capped, no scheme changes on redirect) and says
 * whether it is live and still links to the site, and with which rel.
 */
export async function checkBacklink(url: string, siteHost: string, deps: LinkCheckDeps = {}) {
  const r = await safeFetch(url, {
    allowLocal: deps.allowLocal ?? allowLocal(),
    accept: ["text/html", "application/xhtml+xml"],
    fetchImpl: deps.fetchImpl,
    lookup: deps.lookup,
  });
  if (!r.ok) {
    return r.refused
      ? { check_status: "refused" as const, check_rel: null, check_detail: `Not checked: ${r.error}.` }
      : { check_status: "error" as const, check_rel: null, check_detail: `Couldn't load the page (${r.error}).` };
  }
  if (r.status >= 400) return { check_status: "gone" as const, check_rel: null, check_detail: `The page returned status ${r.status}.` };
  if (r.body === null) return { check_status: "error" as const, check_rel: null, check_detail: "The address isn't a web page." };
  const found = findLinkToSite(r.body, r.finalUrl, siteHost);
  if (!found.linked) return { check_status: "no_link" as const, check_rel: null, check_detail: "The page is live but no longer links to the site." };
  return {
    check_status: "live" as const,
    check_rel: found.rel,
    check_detail: found.dofollow ? "Live, followed link." : `Live, link marked ${found.rel}.`,
  };
}

export async function checkPressBacklinks(supabase: ServerSupabase, pressId: string, siteHost: string, deps: LinkCheckDeps = {}) {
  const { data, error } = await supabase.from("seo_backlinks").select(BACKLINK_COLUMNS).eq("press_id", pressId).order("checked_at", { ascending: true, nullsFirst: true }).limit(MAX_LINK_CHECKS);
  if (error) return fail<BacklinkRow[]>(error);
  const rows = (data ?? []) as BacklinkRow[];
  const results: BacklinkRow[] = [];
  // Three at a time, like the audit, to stay polite to the outlets.
  for (let i = 0; i < rows.length; i += 3) {
    const batch = rows.slice(i, i + 3);
    const checked = await Promise.all(batch.map((b) => checkBacklink(b.url, siteHost, deps)));
    for (const [j, b] of batch.entries()) {
      const patch = { ...checked[j], checked_at: new Date().toISOString() };
      await supabase.from("seo_backlinks").update(patch).eq("id", b.id);
      results.push({ ...b, ...patch });
    }
  }
  return { ok: true as const, data: results };
}

// ---------------------------------------------------------------- tracked questions

export const AI_ENGINES = ["ChatGPT", "Google AI Overviews", "Gemini", "Perplexity", "Claude", "Copilot", "Other"] as const;

export interface QuestionRow {
  id: string;
  question: string;
  created_at: string;
}
export interface QuestionResultRow {
  id: string;
  question_id: string;
  checked_on: string;
  engine: (typeof AI_ENGINES)[number];
  mentioned: boolean;
  notes: string;
  created_at: string;
}

export async function listQuestions(supabase: ServerSupabase): Promise<Loaded<{ questions: QuestionRow[]; results: QuestionResultRow[] }>> {
  const [{ data: q, error }, { data: r, error: e2 }] = await Promise.all([
    supabase.from("seo_questions").select("id,question,created_at").order("created_at", { ascending: true }).limit(200),
    supabase.from("seo_question_results").select("id,question_id,checked_on,engine,mentioned,notes,created_at").order("checked_on", { ascending: false }).limit(2000),
  ]);
  if (error) return fail(error);
  if (e2) return fail(e2);
  return { ok: true, data: { questions: (q ?? []) as QuestionRow[], results: (r ?? []) as QuestionResultRow[] } };
}

export const questionSchema = z.object({ question: z.string().trim().min(1, "Write the question").max(300) });
export const questionResultSchema = z.object({
  question_id: z.guid(),
  checked_on: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  engine: z.enum(AI_ENGINES),
  mentioned: z.enum(["yes", "no"]).transform((v) => v === "yes"),
  notes: z.string().trim().max(1000).default(""),
});
