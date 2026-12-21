import postgres from "postgres";
import { readFile } from "node:fs/promises";

const env = process.env;
if (env.VERCEL_ENV !== "production" || env.VERCEL_GIT_COMMIT_REF !== "main") {
  console.log("Studio 0015 skipped outside production main.");
  process.exit(0);
}
let step = "target validation";
let sql;
try {
  const url = new URL(env.POSTGRES_URL);
  const ref = env.SUPABASE_PROJECT_REF?.trim();
  if (!ref || !/^[a-z0-9]{20}$/.test(ref) ||
      new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname !== ref + ".supabase.co" ||
      url.pathname !== "/postgres" ||
      !(url.hostname === "db." + ref + ".supabase.co" ||
        (url.hostname.endsWith(".pooler.supabase.com") && url.username === "postgres." + ref))) {
    throw new Error();
  }
  step = "database connection";
  url.search = "";
  sql = postgres(url.href, {
    max: 1, prepare: false, connect_timeout: 12,
    // Official prod-ca-2021 certificate distributed with supabase/cli.
    ssl: { rejectUnauthorized: true, ca: await readFile(new URL("./prod-ca-2021.crt", import.meta.url)) },
    onnotice: () => {},
  });
  const ddl = await readFile(new URL("../supabase/migrations/0015_studio.sql", import.meta.url), "utf8");
  await sql.begin(async tx => {
    step = "Hub schema check";
    await tx`set local lock_timeout = '4s'`;
    await tx`set local statement_timeout = '15s'`;
    await tx`select id, title, brief, product_line from public.marketing_items limit 0`;
    await tx`select * from public.brand_vision limit 0`;
    const [prior] = await tx`select to_regclass('public.studio_research') is not null as present`;
    if (!prior.present) {
      step = "create studio_research";
      await tx.unsafe(ddl).simple();
    }
    step = "access verification";
    const [check] = await tx`
      select relrowsecurity and
        not has_table_privilege('anon', oid, 'select,insert,update,delete') and
        has_table_privilege('authenticated', oid, 'select') and
        has_table_privilege('authenticated', oid, 'insert') and
        has_table_privilege('authenticated', oid, 'update') and
        has_table_privilege('authenticated', oid, 'delete') and
        exists(select from pg_policies where schemaname='public' and tablename='studio_research'
          and roles = array['authenticated']::name[] and cmd='ALL' and qual='true' and with_check='true')
        as ok from pg_class where oid='public.studio_research'::regclass`;
    if (!check.ok) throw new Error();
    await tx`set local role authenticated`;
    await tx`select id,data,created_at from public.studio_research limit 0`;
  });
  step = "post-commit verification";
  await sql`select id,data,created_at from public.studio_research limit 0`;
  console.log("Studio 0015 verified in production: table ready, RLS enabled, authenticated CRUD, anonymous access blocked.");
} catch (err) {
  console.error("Studio 0015 failed at", step, /^[A-Z0-9_]{1,50}$/.test(err.code) ? err.code : "");
  process.exitCode = 1;
} finally {
  if (sql) await sql.end({timeout: 2});
}
