/**
 * What the Fix routes do: read the live values for the panel, apply one approved change, undo one, and draft with
 * the AI. Server only. Plain functions over an AdminClient and a FixDb, so the apply/undo flow is unit tested with
 * fakes.
 *
 * Every write here runs only from a route handler after a signed-in person pressed Approve or confirmed Undo;
 * nothing is called by a page load, the cron or the agents. Before any write:
 * - the app must hold the write scope for that resource (never attempted without it)
 * - the live value must still be the one the person saw when the panel opened (otherwise: refuse and reload)
 * - the change is claimed once by the browser's idempotency key (a double click can't apply twice)
 * Each change is recorded with who, when, the resource, the field, the old and the new value and the outcome.
 */
import { cleanValue, LENGTH_RULES } from "./fix-length";
import type { ChangeRow, FixDb } from "./fix-store";
import { canFixField, canWrite, missingFixScopes, resourceForUrl, scopesFor, type FixField, type ResourceRef } from "./fix-targets";
import { currentValue, loadLiveTarget, shopifyFailureText, writeField, type AdminClient, type LiveTarget } from "./shopify-seo";

export interface FixUser {
  id: string;
  name: string | null;
}

export type FixOutcome = { status: number; body: Record<string, unknown> };

const err = (status: number, error: string, code?: string, extra: Record<string, unknown> = {}): FixOutcome => ({
  status,
  body: { error, ...(code ? { code } : {}), ...extra },
});

export const SCOPE_MESSAGE = (scopes: string[]) =>
  `The Shopify app can't change this yet. Add the ${scopes.join(", ")} scope${scopes.length === 1 ? "" : "s"} to the app in the Dev Dashboard, release a new app version and approve the update on the store.`;

/** The change as the panel and the list show it. */
export function changeView(c: ChangeRow) {
  return {
    id: c.id,
    action: c.action,
    pageUrl: c.page_url,
    resourceType: c.resource_type,
    resourceTitle: c.resource_title,
    field: c.field,
    imageId: c.image_id,
    oldValue: c.old_value,
    newValue: c.new_value,
    status: c.status,
    error: c.error,
    by: c.applied_by_name,
    at: c.created_at,
    undoneAt: c.undone_at,
    undoneBy: c.undone_by_name,
  };
}
export type ChangeView = ReturnType<typeof changeView>;

function resolve(pageUrl: string, origin: string, field: FixField): { ok: true; ref: ResourceRef } | { ok: false; out: FixOutcome } {
  const ref = resourceForUrl(pageUrl, origin);
  if (!ref) return { ok: false, out: err(400, "This page isn't a product, collection, page or blog post, so it can't be changed from the hub. Follow the instructions on the fix list instead.") };
  if (!canFixField(ref.type, field)) {
    return { ok: false, out: err(400, "Images inside a page's text can't be changed from the hub. Edit the page in Shopify and add alt text to each image there.") };
  }
  return { ok: true, ref };
}

/** Scope gate: the app must hold the write scope. Never write without it. */
async function scopeGate(client: AdminClient, ref: ResourceRef, field: FixField): Promise<FixOutcome | null> {
  const granted = await client.scopes().catch(() => null);
  if (!granted) return err(503, "Couldn't read the Shopify app's permissions, so nothing was changed. Try again in a minute.", "scopes_unknown");
  if (canWrite(granted, ref.type, field)) return null;
  const missing = [scopesFor(ref.type, field)[0]];
  return err(403, SCOPE_MESSAGE(missing), "scope", { missingScopes: missing, allMissing: missingFixScopes(granted) });
}

async function live(client: AdminClient, ref: ResourceRef): Promise<{ ok: true; t: LiveTarget } | { ok: false; out: FixOutcome }> {
  try {
    const t = await loadLiveTarget(client, ref);
    if (!t) return { ok: false, out: err(404, `Shopify has no ${ref.type} with the handle "${ref.handle}". It may have been renamed or deleted.`, "not_found") };
    return { ok: true, t };
  } catch (e) {
    return { ok: false, out: err(502, shopifyFailureText(e), "shopify") };
  }
}

/** The panel's live view of one page: values straight from Shopify, never from the crawl. */
export async function readTarget(client: AdminClient, input: { pageUrl: string; field: FixField; origin: string }): Promise<FixOutcome> {
  const r = resolve(input.pageUrl, input.origin, input.field);
  if (!r.ok) return r.out;
  const gate = await scopeGate(client, r.ref, input.field);
  if (gate) return gate;
  const l = await live(client, r.ref);
  if (!l.ok) return l.out;
  const t = l.t;
  return {
    status: 200,
    body: {
      target: {
        type: t.type,
        id: t.id,
        title: t.title,
        handle: t.handle,
        field: input.field,
        pageUrl: input.pageUrl,
        seoTitle: t.seoTitle,
        seoDescription: t.seoDescription,
        images: t.images.map((i) => ({ id: i.id, alt: i.alt, url: i.url })),
      },
    },
  };
}

/** What an earlier request with this key did, as the answer to a repeat of it. */
function repeatOf(prior: ChangeRow): FixOutcome {
  if (prior.status === "applied") return { status: 200, body: { ok: true, duplicate: true, change: changeView(prior) } };
  if (prior.status === "failed") return err(409, "That attempt already failed. Try again.", "duplicate");
  return err(409, "This change is already being applied.", "duplicate");
}

export interface ApplyInput {
  pageUrl: string;
  field: FixField;
  imageId?: string | null;
  /** The live value the person saw when the panel opened. */
  expected: string;
  value: string;
  key: string;
  origin: string;
}

/** Approve: change one field of one resource, exactly once. */
export async function applyFix(deps: { client: AdminClient; db: FixDb }, user: FixUser, input: ApplyInput): Promise<FixOutcome> {
  const value = cleanValue(input.value);
  if ([...value].length > LENGTH_RULES[input.field].hardMax) return err(400, `That's too long to save (at most ${LENGTH_RULES[input.field].hardMax} characters).`);
  if (input.field === "image_alt" && !input.imageId) return err(400, "Pick the image to change.");
  const r = resolve(input.pageUrl, input.origin, input.field);
  if (!r.ok) return r.out;

  // The same click again (a double click, a retried request): answer with what happened, never apply twice.
  const prior = await deps.db.byKey(input.key);
  if (prior) return repeatOf(prior);

  const gate = await scopeGate(deps.client, r.ref, input.field);
  if (gate) return gate;
  const l = await live(deps.client, r.ref);
  if (!l.ok) return l.out;
  const t = l.t;
  const current = currentValue(t, input.field, input.imageId);
  if (current === null) return err(409, "That image is no longer on this page in Shopify. The panel has been reloaded.", "stale", { current: null });
  if (current !== input.expected) {
    return err(409, "This was changed in Shopify after you opened the panel, so nothing was overwritten. The panel now shows the current value.", "stale", { current });
  }
  if (value === current) return err(400, "That's the same as the current value, so there's nothing to change.");

  const claim = await deps.db.claim({
    idempotency_key: input.key,
    action: "apply",
    undo_of: null,
    site_url: input.origin,
    page_url: input.pageUrl,
    resource_type: t.type,
    resource_id: t.id,
    resource_title: t.title.slice(0, 500),
    field: input.field,
    image_id: input.field === "image_alt" ? (input.imageId ?? null) : null,
    old_value: current,
    new_value: value,
    applied_by: user.id,
    applied_by_name: user.name,
  });
  if (!claim.ok) {
    if (claim.duplicate) {
      const again = await deps.db.byKey(input.key);
      return again ? repeatOf(again) : err(409, "This change is already being applied.", "duplicate");
    }
    return err(500, claim.error);
  }
  const result = await writeField(deps.client, t, input.field, value, input.imageId).catch((e) => ({ ok: false as const, error: shopifyFailureText(e) }));
  await deps.db.finish(claim.id, result);
  const row = await deps.db.get(claim.id);
  if (!result.ok) return err(422, result.error, "shopify", { change: row ? changeView(row) : null });
  return { status: 200, body: { ok: true, change: row ? changeView(row) : null } };
}

/** Undo: put back the old value of one applied change, once, if nobody changed it in Shopify since. */
export async function undoFix(
  deps: { client: AdminClient; db: FixDb },
  user: FixUser,
  input: { changeId: string; key: string; origin: string },
): Promise<FixOutcome> {
  const prior = await deps.db.byKey(input.key);
  if (prior) return repeatOf(prior);
  const change = await deps.db.get(input.changeId);
  if (!change || change.action !== "apply") return err(404, "That change isn't in the log.");
  if (change.status !== "applied") return err(409, "Only an applied change can be undone.");
  if (change.undone_at) return err(409, `Already undone${change.undone_by_name ? ` by ${change.undone_by_name}` : ""}.`, "already_undone");
  if (change.site_url !== input.origin) return err(409, "That change was made for a different site address.");
  const r = resolve(change.page_url, input.origin, change.field);
  if (!r.ok) return r.out;
  const gate = await scopeGate(deps.client, r.ref, change.field);
  if (gate) return gate;
  const l = await live(deps.client, r.ref);
  if (!l.ok) return l.out;
  const t = l.t;
  if (t.id !== change.resource_id) return err(409, "The page now points at a different item in Shopify, so nothing was changed.", "stale");
  const current = currentValue(t, change.field, change.image_id);
  if (current !== change.new_value) {
    return err(409, "This was changed in Shopify after the hub's change, so Undo won't overwrite it. Open Fix to see the current value.", "stale", { current });
  }
  const claim = await deps.db.claim({
    idempotency_key: input.key,
    action: "undo",
    undo_of: change.id,
    site_url: change.site_url,
    page_url: change.page_url,
    resource_type: change.resource_type,
    resource_id: change.resource_id,
    resource_title: change.resource_title,
    field: change.field,
    image_id: change.image_id,
    old_value: change.new_value,
    new_value: change.old_value,
    applied_by: user.id,
    applied_by_name: user.name,
  });
  if (!claim.ok) {
    if (claim.duplicate) {
      const again = await deps.db.byKey(input.key);
      return again ? repeatOf(again) : err(409, "This undo is already running.", "duplicate");
    }
    return err(500, claim.error);
  }
  const result = await writeField(deps.client, t, change.field, change.old_value, change.image_id).catch((e) => ({ ok: false as const, error: shopifyFailureText(e) }));
  await deps.db.finish(claim.id, result);
  if (!result.ok) return err(422, result.error, "shopify");
  await deps.db.markUndone(change.id, user.name);
  const row = await deps.db.get(claim.id);
  const original = await deps.db.get(change.id);
  return { status: 200, body: { ok: true, change: row ? changeView(row) : null, original: original ? changeView(original) : null } };
}
