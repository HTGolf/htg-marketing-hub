import { describe, expect, it } from "vitest";
import type { ChangeRow, ClaimResult, FixDb, NewChange } from "./fix-store";
import { applyFix, readTarget, undoFix } from "./fix-service";
import type { AdminClient } from "./shopify-seo";

const O = "https://shop.example.com";
const PRODUCT_URL = `${O}/products/tour-wedge`;

/** An in-memory Shopify with one product, one page and one collection, answering the hub's operations by name. */
function fakeShopify(scopes: string[] | null = ["write_products", "write_content", "write_files"]) {
  const product = {
    id: "gid://shopify/Product/1",
    title: "Tour Wedge",
    handle: "tour-wedge",
    description: "A premium wedge.",
    seo: { title: "Old title", description: "" as string | null },
    media: [
      { id: "gid://shopify/MediaImage/11", alt: "", url: "https://cdn.example/w1.jpg" },
      { id: "gid://shopify/MediaImage/12", alt: "Sole", url: "https://cdn.example/w2.jpg" },
    ],
  };
  const page = { id: "gid://shopify/Page/5", title: "About", handle: "about", body: "<p>Hi</p>", meta: {} as Record<string, string> };
  const writes: { op: string; vars: Record<string, unknown> }[] = [];
  let userError: string | null = null;
  const op = (q: string) => /(?:query|mutation)\s+(\w+)/.exec(q)?.[1] ?? "";
  const client: AdminClient = {
    scopes: async () => scopes,
    async request<T>(q: string, v: Record<string, unknown>): Promise<T> {
      const name = op(q);
      const ue = () => (userError ? [{ field: ["seo"], message: userError }] : []);
      if (name === "SeoFixProduct") {
        if (v.handle !== product.handle) return { productByIdentifier: null } as T;
        return {
          productByIdentifier: {
            ...product,
            media: { nodes: product.media.map((m) => ({ id: m.id, alt: m.alt, mediaContentType: "IMAGE", preview: { image: { url: m.url } } })) },
          },
        } as T;
      }
      if (name === "SeoFixPage") {
        return { pages: { nodes: [{ ...page, titleTag: page.meta.title_tag ? { value: page.meta.title_tag } : null, descriptionTag: null }] } } as T;
      }
      writes.push({ op: name, vars: v });
      if (userError) {
        const key = { SeoFixProductUpdate: "productUpdate", SeoFixFileUpdate: "fileUpdate", SeoFixPageUpdate: "pageUpdate", SeoFixMetafieldsDelete: "metafieldsDelete" }[name]!;
        return { [key]: { userErrors: ue() } } as T;
      }
      if (name === "SeoFixProductUpdate") {
        const seo = (v.product as { seo: { title?: string; description?: string } }).seo;
        Object.assign(product.seo, seo);
        return { productUpdate: { product: { id: product.id }, userErrors: [] } } as T;
      }
      if (name === "SeoFixFileUpdate") {
        const [f] = v.files as { id: string; alt: string }[];
        product.media.find((m) => m.id === f.id)!.alt = f.alt;
        return { fileUpdate: { files: [f], userErrors: [] } } as T;
      }
      if (name === "SeoFixMetafieldsDelete") {
        const [m] = v.metafields as { key: string }[];
        if (m.key === "title_tag") product.seo.title = "";
        else product.seo.description = "";
        return { metafieldsDelete: { deletedMetafields: [m], userErrors: [] } } as T;
      }
      if (name === "SeoFixPageUpdate") {
        for (const m of (v.page as { metafields: { key: string; value: string }[] }).metafields) page.meta[m.key] = m.value;
        return { pageUpdate: { page: { id: page.id }, userErrors: [] } } as T;
      }
      throw new Error(`unexpected ${name}`);
    },
  };
  return { client, product, page, writes, setUserError: (m: string | null) => (userError = m) };
}

function fakeDb(): FixDb & { rows: ChangeRow[] } {
  const rows: ChangeRow[] = [];
  let n = 0;
  return {
    rows,
    byKey: async (key) => rows.find((r) => r.idempotency_key === key) ?? null,
    get: async (id) => rows.find((r) => r.id === id) ?? null,
    async claim(row: NewChange): Promise<ClaimResult> {
      if (rows.some((r) => r.idempotency_key === row.idempotency_key)) return { ok: false, duplicate: true };
      const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
      rows.push({ ...row, id, status: "applying", error: null, undone_at: null, undone_by_name: null, created_at: new Date().toISOString() });
      return { ok: true, id };
    },
    async finish(id, result) {
      const r = rows.find((x) => x.id === id)!;
      if (r.status !== "applying") return;
      r.status = result.ok ? "applied" : "failed";
      r.error = result.ok ? null : result.error;
    },
    async markUndone(id, by) {
      const r = rows.find((x) => x.id === id)!;
      if (r.undone_at) return false;
      r.undone_at = new Date().toISOString();
      r.undone_by_name = by;
      return true;
    },
  };
}

const user = { id: "u1", name: "sam" };
const key = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;

describe("readTarget", () => {
  it("reads the live values, not the crawl", async () => {
    const s = fakeShopify();
    const out = await readTarget(s.client, { pageUrl: PRODUCT_URL, field: "seo_title", origin: O });
    expect(out.status).toBe(200);
    expect(out.body.target).toMatchObject({ type: "product", seoTitle: "Old title", images: [{ alt: "" }, { alt: "Sole" }] });
  });
  it("refuses unmapped pages and a missing scope, with the scope named", async () => {
    expect((await readTarget(fakeShopify().client, { pageUrl: `${O}/`, field: "seo_title", origin: O })).status).toBe(400);
    const out = await readTarget(fakeShopify(["read_reports"]).client, { pageUrl: PRODUCT_URL, field: "seo_title", origin: O });
    expect(out.status).toBe(403);
    expect(out.body).toMatchObject({ code: "scope", missingScopes: ["write_products"], allMissing: ["write_products", "write_content", "write_files"] });
  });
});

describe("applyFix and undoFix", () => {
  it("applies once, records who/what/old/new, and undo restores the old value once", async () => {
    const s = fakeShopify();
    const db = fakeDb();
    const deps = { client: s.client, db };
    const input = { pageUrl: PRODUCT_URL, field: "seo_title" as const, expected: "Old title", value: "  Tour Wedge 56 Degree Sand Wedge  |  Harry Taylor Golf ", key: key(1), origin: O };
    const out = await applyFix(deps, user, input);
    expect(out.status).toBe(200);
    expect(s.product.seo.title).toBe("Tour Wedge 56 Degree Sand Wedge | Harry Taylor Golf");
    expect(db.rows[0]).toMatchObject({
      action: "apply",
      status: "applied",
      resource_id: "gid://shopify/Product/1",
      field: "seo_title",
      old_value: "Old title",
      new_value: "Tour Wedge 56 Degree Sand Wedge | Harry Taylor Golf",
      applied_by: "u1",
      applied_by_name: "sam",
      site_url: O,
    });

    // A double click (same key) never applies twice.
    const again = await applyFix(deps, user, input);
    expect(again).toMatchObject({ status: 200, body: { duplicate: true } });
    expect(s.writes.filter((w) => w.op === "SeoFixProductUpdate")).toHaveLength(1);
    expect(db.rows).toHaveLength(1);

    const undo = await undoFix(deps, user, { changeId: db.rows[0].id, key: key(2), origin: O });
    expect(undo.status).toBe(200);
    expect(s.product.seo.title).toBe("Old title");
    expect(db.rows[1]).toMatchObject({ action: "undo", undo_of: db.rows[0].id, old_value: "Tour Wedge 56 Degree Sand Wedge | Harry Taylor Golf", new_value: "Old title", status: "applied" });
    expect(db.rows[0].undone_at).toBeTruthy();
    expect(db.rows[0].undone_by_name).toBe("sam");

    const twice = await undoFix(deps, user, { changeId: db.rows[0].id, key: key(3), origin: O });
    expect(twice).toMatchObject({ status: 409, body: { code: "already_undone" } });
  });

  it("refuses and reports the live value when Shopify changed since the panel opened", async () => {
    const s = fakeShopify();
    const db = fakeDb();
    s.product.seo.title = "Someone else's title";
    const out = await applyFix({ client: s.client, db }, user, { pageUrl: PRODUCT_URL, field: "seo_title", expected: "Old title", value: "New", key: key(1), origin: O });
    expect(out).toMatchObject({ status: 409, body: { code: "stale", current: "Someone else's title" } });
    expect(s.writes).toHaveLength(0);
    expect(db.rows).toHaveLength(0);
  });

  it("never writes without the write scope", async () => {
    const s = fakeShopify(["write_products"]);
    const db = fakeDb();
    const out = await applyFix({ client: s.client, db }, user, {
      pageUrl: PRODUCT_URL,
      field: "image_alt",
      imageId: "gid://shopify/MediaImage/11",
      expected: "",
      value: "Tour Wedge face",
      key: key(1),
      origin: O,
    });
    expect(out).toMatchObject({ status: 403, body: { code: "scope", missingScopes: ["write_files"] } });
    expect(s.writes).toHaveLength(0);
    const unknown = await applyFix({ client: fakeShopify(null).client, db }, user, { pageUrl: PRODUCT_URL, field: "seo_title", expected: "Old title", value: "x", key: key(2), origin: O });
    expect(unknown.status).toBe(503);
  });

  it("records Shopify's userErrors as a failed change and shows them", async () => {
    const s = fakeShopify();
    const db = fakeDb();
    s.setUserError("Title is too long");
    const out = await applyFix({ client: s.client, db }, user, { pageUrl: PRODUCT_URL, field: "seo_title", expected: "Old title", value: "New title", key: key(1), origin: O });
    expect(out.status).toBe(422);
    expect(String(out.body.error)).toMatch(/Shopify didn't accept the change: Title is too long/);
    expect(db.rows[0]).toMatchObject({ status: "failed" });
    // The failed key answers as failed; a new key may try again.
    expect((await applyFix({ client: s.client, db }, user, { pageUrl: PRODUCT_URL, field: "seo_title", expected: "Old title", value: "New title", key: key(1), origin: O })).body.code).toBe("duplicate");
  });

  it("image alt text goes through fileUpdate; clearing a title deletes its metafield; undo refuses when changed since", async () => {
    const s = fakeShopify();
    const db = fakeDb();
    const deps = { client: s.client, db };
    const alt = await applyFix(deps, user, { pageUrl: PRODUCT_URL, field: "image_alt", imageId: "gid://shopify/MediaImage/11", expected: "", value: "Tour Wedge, face view", key: key(1), origin: O });
    expect(alt.status).toBe(200);
    expect(s.product.media[0].alt).toBe("Tour Wedge, face view");
    expect(s.writes.at(-1)).toEqual({ op: "SeoFixFileUpdate", vars: { files: [{ id: "gid://shopify/MediaImage/11", alt: "Tour Wedge, face view" }] } });

    const cleared = await applyFix(deps, user, { pageUrl: PRODUCT_URL, field: "seo_title", expected: "Old title", value: "", key: key(2), origin: O });
    expect(cleared.status).toBe(200);
    expect(s.writes.at(-1)!.op).toBe("SeoFixMetafieldsDelete");

    s.product.media[0].alt = "Edited in the admin";
    const undo = await undoFix(deps, user, { changeId: db.rows[0].id, key: key(3), origin: O });
    expect(undo).toMatchObject({ status: 409, body: { code: "stale", current: "Edited in the admin" } });
    expect(s.product.media[0].alt).toBe("Edited in the admin");
  });

  it("pages get their SEO title through the global.title_tag metafield", async () => {
    const s = fakeShopify();
    const out = await applyFix({ client: s.client, db: fakeDb() }, user, { pageUrl: `${O}/pages/about`, field: "seo_title", expected: "", value: "About Harry Taylor | Harry Taylor Golf", key: key(1), origin: O });
    expect(out.status).toBe(200);
    expect(s.writes[0].vars).toEqual({ id: "gid://shopify/Page/5", page: { metafields: [{ namespace: "global", key: "title_tag", type: "single_line_text_field", value: "About Harry Taylor | Harry Taylor Golf" }] } });
  });

  it("refuses values that are too long or unchanged before calling Shopify", async () => {
    const s = fakeShopify();
    const db = fakeDb();
    expect((await applyFix({ client: s.client, db }, user, { pageUrl: PRODUCT_URL, field: "seo_title", expected: "Old title", value: "x".repeat(300), key: key(1), origin: O })).status).toBe(400);
    expect((await applyFix({ client: s.client, db }, user, { pageUrl: PRODUCT_URL, field: "seo_title", expected: "Old title", value: "Old title ", key: key(2), origin: O })).status).toBe(400);
    expect(s.writes).toHaveLength(0);
  });
});
