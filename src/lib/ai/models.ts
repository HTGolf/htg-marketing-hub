/**
 * Single place for model ids and per-million-token prices (USD).
 * Source: claude-api skill model table (cached 2026-11-03). Cache writes use the
 * 5-minute TTL multiplier of 1.25x input; cache reads are the skill's stated rates.
 */

export type ModelKey = "sonnet" | "opus" | "haiku";

export interface ModelPricing {
  /** USD per 1M uncached input tokens */
  input: number;
  /** USD per 1M output tokens */
  output: number;
  /** USD per 1M cache-read tokens */
  cacheRead: number;
  /** USD per 1M cache-write tokens (5 minute TTL) */
  cacheWrite: number;
}

export interface ModelConfig {
  id: string;
  label: string;
  pricing: ModelPricing;
  effort: "low" | "medium" | "high";
}

// TODO(pricing): the claude-api skill does not state the cache-read price for
// claude-haiku-5-5. Until confirmed, bill cache reads at the full input price,
// which is a conservative over-estimate. Replace with the real rate.
export const HAIKU_CACHE_READ_PRICE_TODO = 0.1;

// Haiku 5.5 prices are for prompts up to 100K tokens (higher beyond); our prompts are far smaller.
export const MODELS: Record<ModelKey, ModelConfig> = {
  sonnet: {
    id: "claude-sonnet-5-5",
    label: "Claude Sonnet 5.5",
    pricing: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2 * 1.25 },
    effort: "medium",
  },
  opus: {
    id: "claude-opus-5-5",
    label: "Claude Opus 5.5",
    pricing: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 4 * 1.25 },
    effort: "high",
  },
  haiku: {
    id: "claude-haiku-5-5",
    label: "Claude Haiku 5.5",
    pricing: {
      input: 0.1,
      output: 0.5,
      cacheRead: HAIKU_CACHE_READ_PRICE_TODO,
      cacheWrite: 0.1 * 1.25,
    },
    effort: "low",
  },
};
