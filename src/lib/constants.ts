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

export const CHANNELS = [
  "Social ads",
  "Google and search ads",
  "TV ads",
  "Email",
  "Organic social",
  "Other promotion",
] as const;

export const ENTRY_STATUSES = ["Planned", "Live", "Done"] as const;

export type Channel = (typeof CHANNELS)[number];
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

/** Calendar filter values: every channel plus the derived "Shoot" entries. */
export const CHANNEL_FILTERS = [...CHANNELS, "Shoot"] as const;
export type ChannelFilter = (typeof CHANNEL_FILTERS)[number];
