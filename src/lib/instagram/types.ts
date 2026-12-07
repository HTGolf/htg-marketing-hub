/** Shapes shared by the Instagram pages, API routes and the publisher. */

/** Private storage bucket for originals and the rendered JPEGs (migration 0008). */
export const INSTAGRAM_BUCKET = "instagram-media";

export const POST_FORMATS = ["feed", "carousel", "reel"] as const;
export type PostFormat = (typeof POST_FORMATS)[number];

export const CROP_RATIOS = ["1:1", "4:5", "1.91:1"] as const;
export type CropRatio = (typeof CROP_RATIOS)[number];

export const POST_STATUSES = ["draft", "scheduled", "publishing", "published", "failed"] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

/** Crop box as fractions of the original image (0..1). */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PostRow {
  id: string;
  format: PostFormat;
  caption: string;
  crop_ratio: CropRatio;
  item_id: string | null;
  status: PostStatus;
  scheduled_at: string | null;
  scheduled_by: string | null;
  scheduled_by_name: string | null;
  approved_hash: string | null;
  publishing_started_at: string | null;
  publish_requested_at: string | null;
  container_id: string | null;
  ig_media_id: string | null;
  permalink: string | null;
  published_at: string | null;
  published_via: "manual" | "schedule" | null;
  published_by: string | null;
  published_by_name: string | null;
  error: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface MediaRow {
  id: string;
  post_id: string;
  position: number;
  kind: "image" | "video";
  source: "upload" | "item_photo";
  source_photo_id: string | null;
  source_path: string;
  width: number;
  height: number;
  crop: Crop | null;
  final_path: string | null;
  final_key: string | null;
  ig_container_id: string | null;
  created_at: string;
}

/** What the browser gets for one image: the original's signed URL and the crop, never storage paths. */
export interface MediaView {
  id: string;
  position: number;
  width: number;
  height: number;
  crop: Crop;
  url: string | null;
  source: "upload" | "item_photo";
  /** Made in the slide designer (it can be opened there again). */
  designed: boolean;
}

export interface PostView {
  id: string;
  format: PostFormat;
  caption: string;
  cropRatio: CropRatio;
  itemId: string | null;
  itemTitle: string | null;
  status: PostStatus;
  scheduledAt: string | null;
  /** The day and time a draft is planned for (migration 0014); null before it runs or when not planned. */
  plannedAt: string | null;
  scheduledByName: string | null;
  publishRequestedAt: string | null;
  publishingStartedAt: string | null;
  permalink: string | null;
  publishedAt: string | null;
  publishedVia: "manual" | "schedule" | null;
  publishedByName: string | null;
  error: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  media: MediaView[];
}

/** The account the posts go to, as discovered from the token. */
export interface IgAccount {
  igUserId: string;
  username: string;
  pictureUrl: string | null;
  pageId: string | null;
  pageName: string | null;
}

export interface PublishQuota {
  used: number;
  total: number;
  windowHours: number;
}

export type InstagramConnection =
  | { status: "not_configured"; reason: string }
  | { status: "error"; reason: string }
  | { status: "connected"; account: IgAccount; quota: PublishQuota | null; quotaError: string | null };
