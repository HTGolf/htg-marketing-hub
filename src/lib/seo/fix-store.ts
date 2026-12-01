/**
 * Database side of acting on the audit (migration 0010): the change log with its idempotency claim, the checklist
 * ticks and the saved AI drafts. A missing table is reported, never thrown: without the migration the fix list and
 * the downloads still work, and Fix, ticks and drafts say to run it.
 */
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Tick } from "./fix-list";
import type { FixField, ResourceType } from "./fix-targets";

export const FIX_SETUP_MESSAGE =
  "Ticking items off, Fix and Draft aren't set up yet. Run migration 0010 in Supabase (the fix list and its downloads work without it).";

export class FixMissingError extends Error {
  constructor() {
    super(FIX_SETUP_MESSAGE);
    this.name = "FixMissingError";
  }
}

export function isMissingFixTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || error.code === "42P01" || (/seo_fix_/.test(error.message ?? "") && /schema cache|does not exist/.test(error.message ?? ""));
}

// ---------------------------------------------------------------- changes

export interface ChangeRow {
  id: string;
  idempotency_key: string;
  action: "apply" | "undo";
  undo_of: string | null;
  site_url: string;
  page_url: string;
  resource_type: ResourceType;
  resource_id: string;
  resource_title: string | null;
  field: FixField;
  image_id: string | null;
  old_value: string;
  new_value: string;
  status: "applying" | "applied" | "failed";
  error: string | null;
  applied_by: string | null;
  applied_by_name: string | null;
  undone_at: string | null;
  undone_by_name: string | null;
  created_at: string;
}

export const CHANGE_COLUMNS =
  "id,idempotency_key,action,undo_of,site_url,page_url,resource_type,resource_id,resource_title,field,image_id,old_value,new_value,status,error,applied_by,applied_by_name,undone_at,undone_by_name,created_at";

export type NewChange = Pick<
  ChangeRow,
  "idempotency_key" | "action" | "undo_of" | "site_url" | "page_url" | "resource_type" | "resource_id" | "resource_title" | "field" | "image_id" | "old_value" | "new_value" | "applied_by" | "applied_by_name"
>;

export type ClaimResult = { ok: true; id: string } | { ok: false; duplicate: true } | { ok: false; duplicate: false; error: string };

/** The change log as the fix service sees it. The Supabase one is below; unit tests use an in-memory fake. */
export interface FixDb {
  byKey(key: string): Promise<ChangeRow | null>;
  get(id: string): Promise<ChangeRow | null>;
  /** Inserts the 'applying' row; a key that exists already answers duplicate. */
  claim(row: NewChange): Promise<ClaimResult>;
  finish(id: string, result: { ok: true } | { ok: false; error: string }): Promise<void>;
  /** Marks an applied change undone, once. False when it was already undone. */
  markUndone(id: string, by: string | null): Promise<boolean>;
}

export function supabaseFixDb(db: ServerSupabase): FixDb {
  const one = async (col: string, value: string) => {
    const { data, error } = await db.from("seo_fix_changes").select(CHANGE_COLUMNS).eq(col, value).maybeSingle<ChangeRow>();
    if (isMissingFixTable(error)) throw new FixMissingError();
    return data ?? null;
  };
  return {
    byKey: (key) => one("idempotency_key", key),
    get: (id) => one("id", id),
    async claim(row) {
      const { data, error } = await db.from("seo_fix_changes").insert({ ...row, status: "applying" }).select("id").maybeSingle<{ id: string }>();
      if (!error && data) return { ok: true, id: data.id };
      if (isMissingFixTable(error)) throw new FixMissingError();
      if (error?.code === "23505") return { ok: false, duplicate: true };
      console.error("[seo] fix claim failed", error?.code ?? "no row");
      return { ok: false, duplicate: false, error: "Couldn't record the change, so nothing was changed. Please try again." };
    },
    async finish(id, result) {
      const patch = result.ok
        ? { status: "applied", error: null, updated_at: new Date().toISOString() }
        : { status: "failed", error: result.error.slice(0, 1000), updated_at: new Date().toISOString() };
      const { error } = await db.from("seo_fix_changes").update(patch).eq("id", id).eq("status", "applying");
      if (error) console.error("[seo] fix update failed", error.code ?? "unknown");
    },
    async markUndone(id, by) {
      const { data, error } = await db
        .from("seo_fix_changes")
        .update({ undone_at: new Date().toISOString(), undone_by_name: by, updated_at: new Date().toISOString() })
        .eq("id", id)
        .is("undone_at", null)
        .select("id");
      if (error) console.error("[seo] fix undo mark failed", error.code ?? "unknown");
      return Boolean(data?.length);
    },
  };
}

export type Loaded<T> = { ok: true; data: T } | { ok: false; missing: boolean };

/** Recent changes made from the hub for this site, newest first (for the "Changes made from the hub" list). */
export async function recentChanges(db: ServerSupabase, site: string, limit = 30): Promise<Loaded<ChangeRow[]>> {
  try {
    const { data, error } = await db.from("seo_fix_changes").select(CHANGE_COLUMNS).eq("site_url", site).order("created_at", { ascending: false }).limit(limit);
    if (error) return { ok: false, missing: isMissingFixTable(error) };
    return { ok: true, data: (data ?? []) as ChangeRow[] };
  } catch {
    return { ok: false, missing: false };
  }
}

// ---------------------------------------------------------------- ticks

export async function loadTicks(db: ServerSupabase, site: string): Promise<Loaded<Tick[]>> {
  try {
    const { data, error } = await db.from("seo_fix_ticks").select("issue_code,page_url,ticked_at,ticked_by_name").eq("site_url", site).limit(2000);
    if (error) return { ok: false, missing: isMissingFixTable(error) };
    return { ok: true, data: (data ?? []) as Tick[] };
  } catch {
    return { ok: false, missing: false };
  }
}

export async function setTick(db: ServerSupabase, row: { site: string; code: string; url: string; on: boolean; userId: string; userName: string | null }): Promise<void> {
  if (row.on) {
    const { error } = await db
      .from("seo_fix_ticks")
      .insert({ site_url: row.site, issue_code: row.code, page_url: row.url, ticked_by: row.userId, ticked_by_name: row.userName });
    if (!error || error.code === "23505") return;
    if (isMissingFixTable(error)) throw new FixMissingError();
    throw new Error("Couldn't save the tick.");
  }
  const { error } = await db.from("seo_fix_ticks").delete().eq("site_url", row.site).eq("issue_code", row.code).eq("page_url", row.url);
  if (isMissingFixTable(error)) throw new FixMissingError();
  if (error) throw new Error("Couldn't remove the tick.");
}

// ---------------------------------------------------------------- drafts

export interface DraftRow {
  id: string;
  resource_id: string;
  field: FixField;
  resource_type: ResourceType;
  page_url: string;
  draft: { text?: string; alts?: Record<string, string> };
  source_hash: string;
  created_by_name: string | null;
  created_at: string;
}
const DRAFT_COLUMNS = "id,resource_id,field,resource_type,page_url,draft,source_hash,created_by_name,created_at";

export async function loadDraft(db: ServerSupabase, resourceId: string, field: FixField): Promise<DraftRow | null> {
  const { data, error } = await db.from("seo_fix_drafts").select(DRAFT_COLUMNS).eq("resource_id", resourceId).eq("field", field).maybeSingle<DraftRow>();
  if (isMissingFixTable(error)) throw new FixMissingError();
  return data ?? null;
}

/** Saved drafts for the page's badges and the Draft all count (by address and field). */
export async function listDrafts(db: ServerSupabase): Promise<Loaded<Pick<DraftRow, "page_url" | "field" | "created_at">[]>> {
  try {
    const { data, error } = await db.from("seo_fix_drafts").select("page_url,field,created_at").order("created_at", { ascending: false }).limit(1000);
    if (error) return { ok: false, missing: isMissingFixTable(error) };
    return { ok: true, data: (data ?? []) as DraftRow[] };
  } catch {
    return { ok: false, missing: false };
  }
}

export async function saveDraft(
  db: ServerSupabase,
  row: Omit<DraftRow, "id" | "created_at"> & { usage_id: string | null; created_by: string },
): Promise<void> {
  const { error } = await db
    .from("seo_fix_drafts")
    .upsert({ ...row, created_at: new Date().toISOString() }, { onConflict: "resource_id,field" });
  if (isMissingFixTable(error)) throw new FixMissingError();
  if (error) console.error("[seo] draft save failed", error.code ?? "unknown");
}

/** True when migration 0010 has run. */
export async function fixTablesReady(db: ServerSupabase): Promise<boolean> {
  try {
    const { error } = await db.from("seo_fix_changes").select("id").limit(1);
    return !isMissingFixTable(error);
  } catch {
    return true;
  }
}
