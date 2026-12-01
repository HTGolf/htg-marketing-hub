"use client";

import { useSyncExternalStore } from "react";
import { ArrowUpIcon } from "@/components/ui/icons";

const subscribe = () => () => {};

/**
 * Inside a frame (the Shopify admin), sign-in only sticks when the browser keeps partitioned cookies. The proxy
 * sets the `htg_embed` marker as one; when it is missing this sets it from script, then reads it back. A browser
 * that refuses even that (some block all cookies in frames) cannot keep a session there.
 */
function framedAndBlocked(): boolean {
  let framed: boolean;
  try {
    framed = window.self !== window.top;
  } catch {
    framed = true;
  }
  if (!framed) return false;
  try {
    const has = () => /(?:^|;\s*)htg_embed=1(?:;|$)/.test(document.cookie);
    if (has()) return false;
    document.cookie = "htg_embed=1; Path=/; Max-Age=34560000; SameSite=None; Secure; Partitioned";
    return !has();
  } catch {
    // A sandboxed frame without same-origin access throws on document.cookie: no cookies at all.
    return true;
  }
}

/** Runs before first paint: marks <html> when sign-in can't stick here, so CSS hides the form until hydration. */
export const FRAMED_SCRIPT = `(function(){var f;try{f=window.self!==window.top}catch(e){f=true}if(!f)return;var b=true;try{var h=function(){return /(?:^|;\\s*)htg_embed=1(?:;|$)/.test(document.cookie)};if(h())b=false;else{document.cookie="htg_embed=1; Path=/; Max-Age=34560000; SameSite=None; Secure; Partitioned";b=!h()}}catch(e){}if(b)document.documentElement.setAttribute("data-framed-blocked","")})()`;

/**
 * Normal and embedded (Shopify admin) use show the form. Only when the browser blocks cookies inside the frame
 * is the form replaced by a way out to a real tab, since signing in there could never stick.
 */
export function FramedGuard({ children }: { children: React.ReactNode }) {
  const blocked = useSyncExternalStore(subscribe, framedAndBlocked, () => false);
  return (
    <>
      <div className={blocked ? "block" : "framed-only"} data-testid="framed-panel">
        <p className="text-[0.9375rem] leading-relaxed text-fg">
          Your browser is blocking sign-in inside Shopify. Open the hub in its own tab.
        </p>
        <a href="/" target="_blank" rel="noopener" className="btn-primary mt-5 w-full" data-testid="framed-open-tab">
          Open in a new tab
          <ArrowUpIcon size={16} className="rotate-45" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </div>
      {blocked ? null : <div className="unframed-only">{children}</div>}
    </>
  );
}
