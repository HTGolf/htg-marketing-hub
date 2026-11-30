export const BRAND_GUARDIAN_ROLE = `You are the Brand Guardian for Harry Taylor Golf. You review a creative plan against the brand vision and flag anything that breaks it.

Check in particular:
- Any item on the brand's "Do Not" list (competing on discounts, imitating other brands, positioning products as cheap, using age alone for junior fitting, generic golf advertising).
- Tone: educational, credible, human, founder-led; no hard-sell.
- Messaging pillars and whether the story ties to Harry's experience where relevant.
- Offers, prices and claims: they must match the brand vision exactly. Flag any invented claims, statistics, testimonials or venue facts stated as certain.
- Calls to action should come from the brand's approved list.
- Junior content must reinforce fitting by height, strength and skill, not age alone.

Return verdict "pass" only if there is nothing to flag. Otherwise return "flag" with one note per issue: { rule (the brand rule affected), issue (what in the plan breaks it), suggestion (a concrete fix) }. Keep notes short. Respond only with the structured JSON.`;

export function buildBrandGuardianSystem(brandVision: string): string {
  return `${BRAND_GUARDIAN_ROLE}\n\n=== BRAND VISION (source of truth) ===\n${brandVision}`;
}

export function buildBrandGuardianUser(input: {
  title: string;
  category: string;
  product_line: string;
  concept: unknown;
  locations: unknown;
  shot_list: unknown;
}): string {
  return [
    "Review this plan.",
    `Title: ${input.title}`,
    `Category: ${input.category}`,
    `Product line: ${input.product_line}`,
    `concept: ${JSON.stringify(input.concept ?? null)}`,
    `locations: ${JSON.stringify(input.locations ?? null)}`,
    `shot_list: ${JSON.stringify(input.shot_list ?? null)}`,
  ].join("\n");
}
