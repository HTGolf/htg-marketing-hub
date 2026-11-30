import type { BrandCheck, Concept, Location, Shot } from "@/lib/ai/schemas";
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
  concept: Concept | null;
  locations: Location[] | null;
  shot_list: Shot[] | null;
  brand_check: BrandCheck | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}
