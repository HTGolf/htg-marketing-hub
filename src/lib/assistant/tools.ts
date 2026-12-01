/**
 * Server side of the assistant's tools. Read tools run straight away. Write tools only run from
 * `executeWrite`, which the API route calls after the owner approved the stored call; they go through the
 * same validated functions as the UI's server actions.
 */
import { revalidatePath } from "next/cache";
import { generateForItem } from "@/lib/ai/generate";
import { AiApiError, AiConfigError } from "@/lib/ai/run";
import { SECTION_KEYS } from "@/lib/ai/schemas";
import { SpendCapError } from "@/lib/ai/spend-cap";
import { entryToItem, overlaps, shootsToItems } from "@/lib/calendar";
import { getCalendarEntry, loadEntries, saveCalendarEntry } from "@/lib/calendar-data";
import { insertItem, updateItem } from "@/lib/items-data";
import { loadPhotoRows } from "@/lib/photos-data";
import { ruleFor } from "@/lib/seo/rules";
import { pressTotals } from "@/lib/seo/press";
import { listPress } from "@/lib/seo/press-data";
import { latestAuditSummary } from "@/lib/seo/store";
import type { MarketingItem } from "@/lib/types";
import type { ServerSupabase } from "@/lib/supabase/server";
import { listSuggestionRows, readSuggestionRow, type SuggestionRow } from "@/lib/suggestions";
import { readStoredSuggestions } from "@/lib/suggestions/output";
import type { ScopeName } from "@/lib/suggestions/names";
import { agentReportForAssistant } from "@/lib/agents/report";
import { performanceSnapshot } from "./performance";
import { buildChangeSummary } from "./summary";
import { writeSchemas, type ReadToolName, type WriteToolName } from "./tool-schemas";
import type { ChangeSummary } from "./types";

export interface ToolOutcome {
  /** Text the model sees as the tool result. */
  content: string;
  isError: boolean;
}

const ok = (value: unknown): ToolOutcome => ({ content: typeof value === "string" ? value : JSON.stringify(value), isError: false });
const fail = (message: string): ToolOutcome => ({ content: message, isError: true });

const ITEM_LIST_COLUMNS = "id,title,category,product_line,status,idea,shoot_date,shoot_location,deliverables,updated_at";

async function getItem(supabase: ServerSupabase, id: string): Promise<MarketingItem | null> {
  const { data } = await supabase.from("marketing_items").select("*").eq("id", id).maybeSingle<MarketingItem>();
  return data ?? null;
}

export async function runReadTool(supabase: ServerSupabase, name: ReadToolName, input: Record<string, unknown>): Promise<ToolOutcome> {
  switch (name) {
    case "get_performance":
      return ok(await performanceSnapshot(input.range as "today" | "7d" | "30d" | "90d"));

    case "list_items": {
      let q = supabase.from("marketing_items").select(ITEM_LIST_COLUMNS).order("updated_at", { ascending: false });
      if (input.status) q = q.eq("status", String(input.status));
      if (input.product_line) q = q.eq("product_line", String(input.product_line));
      if (input.category) q = q.eq("category", String(input.category));
      const { data, error } = await q.limit(500);
      if (error) return fail(`Could not read items: ${error.message}`);
      const words = String(input.search ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      const rows = (data ?? []).filter((r) => {
        if (!words.length) return true;
        const hay = `${r.title} ${r.idea ?? ""}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      });
      const limit = Number(input.limit ?? 30);
      const short = (t: string | null) => (t && t.length > 280 ? `${t.slice(0, 280)}…` : t);
      return ok({ total: rows.length, items: rows.slice(0, limit).map((r) => ({ ...r, idea: short(r.idea) })) });
    }

    case "get_item": {
      const item = await getItem(supabase, String(input.id));
      if (!item) return fail("No item with that id. Use list_items to find it.");
      const { data: entries } = await supabase
        .from("calendar_entries")
        .select("id,title,channel,start_date,end_date,status")
        .eq("item_id", item.id);
      return ok({ ...item, link: `/items/${item.id}`, calendar_entries: entries ?? [] });
    }

    case "list_calendar": {
      const from = String(input.from);
      const to = String(input.to);
      const channel = input.channel ? String(input.channel) : null;
      const loaded = await loadEntries(supabase);
      if (!loaded.ok) return fail(loaded.missing ? "The calendar isn't set up yet (migration 0002 has not been run)." : loaded.message);
      const { data: shoots } = await supabase
        .from("marketing_items")
        .select("id,title,shoot_date")
        .gte("shoot_date", from)
        .lte("shoot_date", to);
      const entries = loaded.entries
        .filter((e) => overlaps(entryToItem(e), from, to))
        .filter((e) => !channel || e.channel === channel)
        .map((e) => ({ ...e }));
      const shootDays = shootsToItems((shoots ?? []) as { id: string; title: string; shoot_date: string | null }[])
        .filter(() => !channel || channel === "Shoot")
        .map((s) => ({ item_id: s.itemId, title: s.title, shoot_date: s.start }));
      return ok({ from, to, entries: channel === "Shoot" ? [] : entries, shoots: shootDays });
    }

    case "list_item_photos": {
      const item = await getItem(supabase, String(input.item_id));
      if (!item) return fail("No item with that id. Use list_items to find it.");
      const loaded = await loadPhotoRows(supabase, item.id);
      if (!loaded.ok) return fail(loaded.missing ? "Reference photos aren't set up yet (migration 0004 has not been run)." : loaded.message);
      return ok({
        item: item.title,
        total: loaded.rows.length,
        photos: loaded.rows.map((p) => ({
          caption: p.caption || null,
          tag: p.tag,
          source: p.source === "generated" ? "AI example" : "upload",
          status: p.status,
          added: p.created_at.slice(0, 10),
        })),
      });
    }

    case "list_suggestions": {
      const scope = input.scope as ScopeName;
      const key = typeof input.key === "string" && input.key ? input.key : null;
      const view = (r: SuggestionRow) => ({
        scope: r.scope,
        key: r.scope_key,
        written_at: r.created_at,
        written_by: r.created_by_name,
        note: r.note,
        suggestions: readStoredSuggestions(r.suggestions),
      });
      if (key) {
        const read = await readSuggestionRow(supabase, scope, key);
        if (!read.ok) return fail(read.missing ? "Saved suggestions aren't set up yet (migration 0005 has not been run)." : "Could not read saved suggestions.");
        return ok(read.row ? view(read.row) : { scope, key, saved: null, note: "Nothing saved yet. The team can press Get suggestions on the page." });
      }
      const list = await listSuggestionRows(supabase, scope);
      if (!list.ok) return fail(list.missing ? "Saved suggestions aren't set up yet (migration 0005 has not been run)." : "Could not read saved suggestions.");
      return ok({ scope, total: list.rows.length, saved: list.rows.map(view) });
    }

    case "get_seo_audit": {
      const r = await latestAuditSummary(supabase);
      if (!r.ok) return fail(r.missing ? "The SEO area isn't set up yet (migration 0006 has not been run)." : r.message);
      if (!r.data) return ok("No SEO audit has been run yet. The team can run one on the SEO page.");
      const a = r.data;
      return ok({
        audited_at: a.finished_at ?? a.started_at,
        site: a.site_url,
        score: a.score,
        categories: a.summary?.categories.map((c) => ({ category: c.category, score: c.score, weight_percent: c.weight })),
        pages_checked: a.summary?.pagesChecked,
        counts: a.summary?.counts,
        ...(a.summary?.prelaunch
          ? {
              pre_launch: "Audited behind the Shopify storefront password (store not launched). Issues marked expected_until_launch are caused by the password, are not scored and clear at launch.",
            }
          : {}),
        ai_crawlers_blocked: a.site.robots.aiCrawlers.filter((c) => c.blocked).map((c) => c.agent),
        top_issues: a.issues.slice(0, 12).map((i) => ({
          ...(i.expected ? { expected_until_launch: true } : {}),
          severity: i.severity,
          category: i.category,
          issue: i.title,
          affected: i.count,
          examples: i.items.slice(0, 3).map((x) => (x.note ? `${x.url} (${x.note})` : x.url)),
          how_to_fix: ruleFor(i.code)?.fix ?? null,
        })),
        link: "/seo",
      });
    }

    case "list_press_releases": {
      const r = await listPress(supabase);
      if (!r.ok) return fail(r.missing ? "The SEO area isn't set up yet (migration 0006 has not been run)." : r.message);
      const { releases, backlinks } = r.data;
      return ok({
        totals: pressTotals(releases, backlinks),
        releases: releases.slice(0, 30).map((p) => ({
          headline: p.headline || p.topic.slice(0, 120) || "(untitled)",
          status: p.status,
          submitted_on: p.submitted_on,
          cost_usd: p.cost_usd === null ? null : Number(p.cost_usd),
          package: p.package_name || null,
          link: `/seo/press/${p.id}`,
          backlinks: backlinks
            .filter((b) => b.press_id === p.id)
            .map((b) => ({ url: b.url, outlet: b.outlet || null, found_on: b.found_on, entered_dofollow: b.dofollow, last_check: b.check_status, rel: b.check_rel })),
        })),
      });
    }

    case "get_brand_vision": {
      const { data, error } = await supabase.from("brand_vision").select("content").maybeSingle();
      if (error || !data) return fail("The brand vision is missing.");
      return ok(data.content as string);
    }

    case "get_agent_report":
      return agentReportForAssistant(supabase, String(input.run_id));
  }
}

/**
 * The card for a proposed write. Reads the current record so updates show old -> new.
 * Returns an error outcome (sent back to the model, no card) when the target does not exist.
 */
export async function proposeWrite(
  supabase: ServerSupabase,
  name: WriteToolName,
  input: Record<string, unknown>,
): Promise<{ ok: true; summary: ChangeSummary } | { ok: false; outcome: ToolOutcome }> {
  const itemTitles: Record<string, string> = {};
  const linked = typeof input.item_id === "string" ? input.item_id : null;
  let current: Record<string, unknown> | null = null;

  if (name === "update_item" || name === "generate_item_plan") {
    const item = await getItem(supabase, String(input.id));
    if (!item) return { ok: false, outcome: fail("No item with that id. Use list_items to find it.") };
    current = item as unknown as Record<string, unknown>;
  }
  if (name === "update_calendar_entry") {
    const entry = await getCalendarEntry(supabase, String(input.id));
    if (!entry) return { ok: false, outcome: fail("No calendar entry with that id. Use list_calendar to find it.") };
    current = entry as unknown as Record<string, unknown>;
  }
  const ids = [linked, typeof current?.item_id === "string" ? current.item_id : null].filter(Boolean) as string[];
  for (const id of ids) {
    const item = await getItem(supabase, id);
    if (!item && id === linked) return { ok: false, outcome: fail("No item with that item_id. Use list_items to find it.") };
    if (item) itemTitles[id] = item.title;
  }
  return { ok: true, summary: buildChangeSummary(name, input, { current, itemTitles }) };
}

function refresh(paths: string[]) {
  for (const p of paths) revalidatePath(p);
}

/**
 * Runs an approved write. The input comes from the stored call (never from the browser) and is validated
 * again here before it reaches the shared write functions, which validate it once more.
 */
export async function executeWrite(supabase: ServerSupabase, name: WriteToolName, stored: unknown): Promise<ToolOutcome> {
  const parsed = writeSchemas[name].safeParse(stored);
  if (!parsed.success) return fail(`The stored change is no longer valid: ${parsed.error.issues[0]?.message ?? "invalid input"}`);
  const input = parsed.data as Record<string, unknown>;

  switch (name) {
    case "create_item": {
      const r = await insertItem(supabase, input);
      if (!r.ok) return fail(`Could not create the item: ${r.error}`);
      refresh(["/items", "/", "/calendar"]);
      return ok(`Created the item "${String(input.title)}" (id ${r.id}, link /items/${r.id}).`);
    }
    case "update_item": {
      const { id, ...patch } = input;
      const r = await updateItem(supabase, String(id), patch);
      if (!r.ok) return fail(`Could not update the item: ${r.error}`);
      refresh([`/items/${String(id)}`, "/items", "/", "/calendar"]);
      return ok(`Updated the item (id ${String(id)}): ${Object.keys(patch).join(", ")}.`);
    }
    case "create_calendar_entry": {
      const r = await saveCalendarEntry(supabase, input);
      if (!r.ok) return fail(`Could not add the calendar entry: ${r.error}`);
      refresh(["/calendar", "/"]);
      return ok(`Added "${String(input.title)}" to the calendar (id ${r.id}) on ${String(input.start_date)}.`);
    }
    case "update_calendar_entry": {
      const { id, ...patch } = input;
      const existing = await getCalendarEntry(supabase, String(id));
      if (!existing) return fail("That calendar entry no longer exists.");
      const merged = { ...existing, ...patch };
      const r = await saveCalendarEntry(supabase, merged, String(id));
      if (!r.ok) return fail(`Could not update the calendar entry: ${r.error}`);
      refresh(["/calendar", "/"]);
      return ok(`Updated the calendar entry (id ${String(id)}): ${Object.keys(patch).join(", ")}.`);
    }
    case "generate_item_plan": {
      try {
        const sections = (input.sections as (typeof SECTION_KEYS)[number][] | undefined) ?? SECTION_KEYS;
        const result = await generateForItem(supabase, String(input.id), {
          sections,
          instruction: typeof input.instruction === "string" ? input.instruction : undefined,
        });
        refresh([`/items/${String(input.id)}`]);
        const note = result.brandCheckWarning ? ` Note: ${result.brandCheckWarning}` : "";
        return ok(`Generated ${sections.join(", ")} for "${result.item.title}" (link /items/${result.item.id}).${note}`);
      } catch (e) {
        if (e instanceof SpendCapError || e instanceof AiApiError || e instanceof AiConfigError) return fail(e.message);
        return fail(`Generation failed: ${e instanceof Error ? e.message : "unknown error"}`);
      }
    }
  }
}
