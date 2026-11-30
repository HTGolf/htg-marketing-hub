export const CATEGORIES = [
  "Commercial",
  "TV ad",
  "Social ad",
  "Search ad",
  "Email",
  "Organic video",
  "Photo shoot",
] as const;

export const PRODUCT_LINES = [
  "Wedges",
  "Junior Sets",
  "Gloves and Accessories",
  "HT University",
  "Brand",
] as const;

export const STATUSES = ["Idea", "Planned", "Shooting", "Editing", "Live"] as const;

export type Category = (typeof CATEGORIES)[number];
export type ProductLine = (typeof PRODUCT_LINES)[number];
export type Status = (typeof STATUSES)[number];
