import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured } from "@/lib/ai/run";
import { getPerformance } from "@/lib/metrics/load";
import { getSuggestionState } from "@/lib/suggestions";
import { homeInput, homeScopeKey } from "@/lib/suggestions/scopes/home";
import { createClient } from "@/lib/supabase/server";
import type { PerformanceProps } from "@/components/metrics/performance";
import { SuggestionsPanel } from "./suggestions-panel";

/**
 * Home's suggestions for the range on screen. Uses the numbers the page already loaded (same request cache)
 * to tell whether the saved set is out of date; reads the table and never calls a model.
 */
export async function HomeSuggestions({ rangeKey, compare, today }: PerformanceProps) {
  const { range, shopify, meta } = await getPerformance(rangeKey, compare, today);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const key = homeScopeKey(range);
  const state = await getSuggestionState(supabase, "home", key, { userId: data.user?.id ?? null, input: homeInput(range, shopify, meta) });
  return (
    <SuggestionsPanel
      key={key}
      scope="home"
      scopeKey={key}
      initial={state}
      aiConfigured={isAiConfigured()}
      aiNotConnectedMessage={AI_NOT_CONNECTED_MESSAGE}
      intro={`Based only on the numbers above: ${range.label}${range.compare === "none" ? "" : ` vs ${range.baseline}`}.`}
      busyText="Reading the numbers and writing suggestions…"
      className="mt-10"
    />
  );
}
