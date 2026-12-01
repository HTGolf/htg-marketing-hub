import type { BrandCheck, Concept, Location, Shot } from "@/lib/ai/schemas";
import type { Brief } from "@/lib/brief";
import type { Category, ProductLine, Status } from "@/lib/constants";

export interface MarketingItem {
  id: string;
  title: string;
  category: Category;
  product_line: ProductLine;
  idea: string;
  status: Status;
  shoot_date: string | null;
  shoot_location: string | null;
  deliverables: string | null;
  /** Optional in-depth brief (migration 0004). Missing on databases that have not run it. */
  brief?: Brief | null;
  concept: Concept | null;
  locations: Location[] | null;
  shot_list: Shot[] | null;
  brand_check: BrandCheck | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}
