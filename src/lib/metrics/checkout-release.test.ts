import { it } from "vitest";
import { fetchShopifyMetrics, graphql } from "./shopify";
import { abandonedSearch, readShopifyConfig } from "./shopify-parse";
import { fetchWindows, metricsToday, resolveRange } from "./range";

it.skipIf(process.env.VERCEL_ENV !== "production" || process.env.VERCEL_GIT_COMMIT_REF !== "main")("read-only checkout release check", async () => {
  const cfg = readShopifyConfig();
  if(!cfg.ok || !/^https:\/\/[a-z0-9-]+\.myshopify\.com$/.test(cfg.baseUrl))return;
  const range=resolveRange("30d",metricsToday());
  const real=globalThis.fetch;
  let page=0;
  globalThis.fetch=async(input,opts)=>{
    if(typeof opts?.body!=="string"||!opts.body.includes("abandonedCheckouts"))return real(input,opts);
    const n=++page;
    const t=Date.now();
    const res=await real(input,opts);
    const json=res.json.bind(res);
    res.json=async()=>{
      try{
        const body=await json();
        const status=body?.data?.abandonedCheckouts?.nodes?"usable":Array.isArray(body?.errors)?"graphql-errors":"unexpected";
        console.log("Cart read",n,res.status,status,Date.now()-t,"ms");
        return body;
      }catch(e){
        console.log("Cart read",n,res.status,"JSON failed",e instanceof Error?e.name:"unknown",Date.now()-t,"ms",res.headers.get("content-type")?.split(";")[0]);
        throw e;
      }
    };
    return res;
  };
  try {
    const query=abandonedSearch(fetchWindows(range)[0]);
    for(const args of ["first: 250","first: 50, sortKey: CREATED_AT"]){
      try{
        await graphql(cfg.baseUrl,cfg.auth,"query HubAbandoned($query: String!, $after: String) { abandonedCheckouts("+args+", query: $query, after: $after) { nodes { createdAt completedAt totalPriceSet { shopMoney { amount currencyCode } } } pageInfo { hasNextPage endCursor } } }",{query,after:null});
      }catch{console.log("Cart probe unsuccessful",args)}
    }
    const m=await fetchShopifyMetrics(range);
    console.log("Cart aggregate",m.abandonedError?"unavailable":m.abandonedCapped?"capped":"complete","daily rows",m.current.length);
  }catch{console.log("Cart aggregate unavailable");}
  finally{globalThis.fetch=real;}
},90000);
