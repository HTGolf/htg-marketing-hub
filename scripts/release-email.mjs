import postgres from "postgres";
import { readFile } from "node:fs/promises";

const env = process.env;
if (env.VERCEL_ENV !== "production" || env.VERCEL_GIT_COMMIT_REF !== "main") {
  console.log("Email 0016-0018 skipped outside production main.");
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

  const files=["0016_email.sql","0017_email_images.sql","0018_email_ses.sql"];
  const migrations=await Promise.all(files.map(async file=>{
    const body=await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8");
    // Run the three reviewed files in one atomic release transaction.
    return body.replace(/^begin;\s*$/im,"").replace(/^commit;\s*$/im,"");
  }));
  await sql.begin(async tx=>{
    step="Hub schema";
    await tx`set local lock_timeout = '4s'`;
    await tx`set local statement_timeout = '20s'`;
    await tx`select pg_advisory_xact_lock(hashtextextended('HTG email 0016-0018',0))`;
    await tx`select id, title, brief from public.marketing_items limit 0`;
    await tx`select id, data from public.studio_research limit 0`;
    const [prior]=await tx`select to_regclass('public.email_campaigns') is not null as present`;
    if(!prior.present) {
      for(const [i,body] of migrations.entries()){
        step=files[i];
        await tx.unsafe(body).simple();
      }
    }
    step="bucket verification";
    const [bucket]=await tx`select public and file_size_limit=4194304 and allowed_mime_types=array['image/jpeg','image/png'] as ok
      from storage.buckets where id='htg-email-images'`;
    if(!bucket?.ok)throw new Error();
    step="email role verification";
    const [tables]=await tx`select count(*)=3 and bool_and(relrowsecurity
      and not has_table_privilege('anon',oid,'select,insert,update,delete')
      and not has_table_privilege('authenticated',oid,'select,insert,update,delete')
      and has_table_privilege('service_role',oid,'select')
      and has_table_privilege('service_role',oid,'insert')
      and has_table_privilege('service_role',oid,'update')) as ok
      from pg_class where relnamespace='public'::regnamespace and relname in ('email_campaigns','email_contacts','email_deliveries')`;
    if(!tables.ok)throw new Error();
    step="email function verification";
    const [functions]=await tx`select count(*)=6 and bool_and(
      not has_function_privilege('anon',oid,'execute')
      and not has_function_privilege('authenticated',oid,'execute')
      and has_function_privilege('service_role',oid,'execute')) as ok
      from pg_proc where pronamespace='public'::regnamespace and proname in
      ('email_dashboard','email_import','email_approve_ses','email_claim_ses','email_feedback','email_ses_feedback')`;
    if(!functions.ok)throw new Error();
    step="campaign and dashboard smoke test";
    await tx`set local role service_role`;
    await tx`savepoint test_email`;
    await tx`insert into public.email_campaigns(draft,owner_id) values ('{"subject":"temporary rollout check"}',gen_random_uuid())`;
    const [board]=await tx`select jsonb_array_length(public.email_dashboard()->'campaigns')>0 as ok`;
    if(!board.ok)throw new Error();
    await tx`rollback to test_email`;
    await tx`notify pgrst, 'reload schema'`;
  });
  console.log("Email migrations verified: 0016-0018 committed, RLS and RPC grants correct, image bucket ready, test draft rolled back.");
  step="dashboard API";
  console.log("Email configuration: service role", Boolean(env.SUPABASE_SERVICE_ROLE_KEY?.trim()), "operator list", Boolean(env.EMAIL_OPERATOR_IDS?.trim()), "live", env.EMAIL_LIVE==="true");
  if (env.SUPABASE_SERVICE_ROLE_KEY) {
    const {createClient}=await import("@supabase/supabase-js");
    const admin=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY.trim(),{auth:{persistSession:false,autoRefreshToken:false}});
    for(let i=0;i<6;i++){
      const {data}=await admin.rpc("email_dashboard");
      if(data?.counts && Array.isArray(data.campaigns)){
        const images=await admin.storage.from("htg-email-images").list("",{limit:1});
        console.log("Email dashboard API verified, image library accessible:",!images.error);
        break;
      }
      if(i===5)throw new Error();
      await new Promise(resolve=>setTimeout(resolve,1200));
    }
  }
} catch(err){
  console.error("Email release failed at", step, /^[A-Z0-9_]{1,50}$/.test(err.code)?err.code:"");
  process.exitCode=1;
} finally {
  if(sql)await sql.end({timeout:2});
}
