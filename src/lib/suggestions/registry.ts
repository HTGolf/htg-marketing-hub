/**
 * Every place suggestions can appear. To add one (SEO, Instagram, …): write a scope file next to these that
 * exports a SuggestionScope, add its name to ./names and add it here.
 */
import type { ScopeName } from "./names";
import type { SuggestionScope } from "./scope";
import { calendarScope } from "./scopes/calendar";
import { homeScope } from "./scopes/home";
import { itemScope } from "./scopes/item";
import { seoScope } from "./scopes/seo";

export const SCOPES: Record<ScopeName, SuggestionScope> = {
  home: homeScope,
  item: itemScope,
  calendar: calendarScope,
  seo: seoScope,
};
