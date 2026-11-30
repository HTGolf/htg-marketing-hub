import type { ModelPricing } from "./models";

export interface UsageTokens {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/**
 * Cost in USD. Anthropic reports `input_tokens` EXCLUDING cached tokens, so the
 * four buckets are disjoint and simply summed.
 */
export function computeCostUsd(usage: UsageTokens, pricing: ModelPricing): number {
  const total =
    usage.inputTokens * pricing.input +
    usage.outputTokens * pricing.output +
    usage.cacheReadTokens * pricing.cacheRead +
    usage.cacheWriteTokens * pricing.cacheWrite;
  // 6 decimals matches the numeric(12,6) column.
  return Math.round((total / 1_000_000) * 1e6) / 1e6;
}
