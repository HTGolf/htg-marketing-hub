/**
 * Every audit check, with its fixed severity, category and the plain-English copy shown to the team.
 * Written for a store owner, not a developer. Static: no AI is involved in the audit.
 */
import type { Category, Severity } from "./types";

export interface Rule {
  title: string;
  severity: Severity;
  category: Category;
  why: string;
  fix: string;
  /** Override the default points for its severity (e.g. 0 for purely informational checks). */
  points?: number;
  /** Site-wide checks always take their full points; page checks scale with how many pages are affected. */
  site?: boolean;
}

export const RULES = {
  // ------------------------------------------------------------ Technical
  page_error: {
    title: "Pages that return an error",
    severity: "critical",
    category: "technical",
    why: "Google can't index a page that answers with an error, and visitors who land there leave. Error pages in your sitemap or menus waste the attention search engines give your site.",
    fix: "Open each address. If the product or page was removed, add a redirect in Shopify admin, Online Store, Navigation, URL Redirects, pointing it at the closest live page. If it should exist, republish it.",
  },
  redirect_chain: {
    title: "Pages reached through several redirects",
    severity: "warning",
    category: "technical",
    why: "Every extra hop slows the page down and some search engines stop following after a few, so the final page can lose ranking signals.",
    fix: "Point the first address straight at the final one. In Shopify: Online Store, Navigation, URL Redirects. Also update any menu links or sitemap entries to the final address.",
  },
  offsite_redirect: {
    title: "Pages that redirect to another website",
    severity: "info",
    category: "technical",
    why: "The audit doesn't follow redirects that leave your site. A link that sends shoppers to another website is usually a leftover from an old campaign or app.",
    fix: "Check each address is meant to leave the store. If not, change or delete the redirect in Online Store, Navigation, URL Redirects.",
  },
  sitemap_redirects: {
    title: "Sitemap lists addresses that redirect",
    severity: "info",
    category: "technical",
    why: "A sitemap should only list final addresses. Redirecting entries make search engines do extra work.",
    fix: "Shopify builds the sitemap itself; this usually means a product or page handle was changed. Update links that use the old address.",
  },
  home_noindex: {
    title: "The home page tells search engines not to index it",
    severity: "critical",
    category: "technical",
    site: true,
    why: "With noindex on the home page, Google will drop your store's main page from search results.",
    fix: "Check the theme for a robots meta tag (Online Store, Themes, Edit code, theme.liquid) and any SEO app settings. Remove noindex from the home page.",
  },
  noindex: {
    title: "Pages marked noindex",
    severity: "warning",
    category: "technical",
    why: "These pages won't appear in Google. That is right for things like thank-you pages, but a mistake for products and collections.",
    fix: "If a page should be found in search, remove the noindex (theme code or your SEO app). In Shopify, a product's 'Search engine listing' section and the theme's robots meta tag are the usual places.",
  },
  canonical_missing: {
    title: "Pages without a canonical address",
    severity: "warning",
    category: "technical",
    why: "A canonical tag tells search engines which address is the main version of a page. Without it, duplicates (with ?variant= and similar) can split ranking signals.",
    fix: "Shopify themes add this with {{ canonical_url }} in theme.liquid. If it's missing, ask your theme developer to add <link rel=\"canonical\" href=\"{{ canonical_url }}\"> to the <head>.",
  },
  canonical_multiple: {
    title: "Pages with more than one canonical tag",
    severity: "warning",
    category: "technical",
    why: "Conflicting canonical tags confuse search engines, which may then ignore all of them.",
    fix: "Usually an app and the theme both add one. Remove the duplicate from the theme or turn it off in the app.",
  },
  canonical_elsewhere: {
    title: "Pages whose canonical points to a different address",
    severity: "info",
    category: "technical",
    why: "This is normal for duplicates (for example a product reached through a collection), but if a page you want ranked points elsewhere, it won't rank itself.",
    fix: "Check each page is meant to defer to the address shown. If not, fix the canonical in the theme or SEO app.",
  },
  no_viewport: {
    title: "Pages without a mobile viewport tag",
    severity: "warning",
    category: "technical",
    why: "Without it, phones show a shrunk desktop page. Google ranks on the mobile version of your site.",
    fix: "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"> to theme.liquid. All current Shopify themes include it.",
  },
  no_lang: {
    title: "Pages without a language set",
    severity: "info",
    category: "technical",
    why: "The lang attribute helps search engines and screen readers know the page language.",
    fix: "In theme.liquid the <html> tag should read <html lang=\"{{ request.locale.iso_code }}\">.",
  },
  hreflang: {
    title: "Language versions (hreflang) look wrong",
    severity: "warning",
    category: "technical",
    why: "Broken hreflang tags can show shoppers the wrong country or language version, or be ignored entirely.",
    fix: "If you use Shopify Markets, let Shopify add these tags and remove any manual ones from the theme. Each value should be a language code like en or en-US, with a full https address.",
  },
  mixed_content: {
    title: "Secure pages loading insecure (http) files",
    severity: "warning",
    category: "technical",
    why: "Browsers block or warn about http files on https pages, which can break images or scripts and lowers trust.",
    fix: "Change the http:// links to https:// in the theme, page content or app settings that added them.",
  },
  slow_page: {
    title: "Slow server response",
    severity: "warning",
    category: "technical",
    why: "Pages that take more than 1.5 seconds to start arriving feel slow and can rank lower. This measures the HTML only, from the server running this audit.",
    fix: "Remove apps you no longer use (they often add code to every page) and check the theme speed report in Online Store, Themes. Re-run the audit, as one slow moment can be a blip.",
  },
  heavy_page: {
    title: "Very large page HTML",
    severity: "info",
    category: "technical",
    why: "HTML over 600 KB takes longer to download and parse, especially on phones.",
    fix: "Large inline scripts from apps and very long collection pages are the usual cause. Paginate long collections and review apps.",
  },
  robots_missing: {
    title: "No robots.txt",
    severity: "warning",
    category: "technical",
    site: true,
    why: "robots.txt tells search engines what to crawl and where the sitemap is. Shopify provides one automatically, so a missing one points to a setup problem.",
    fix: "Check that the address in SEO_SITE_URL is your live store domain. Shopify serves robots.txt automatically; a custom robots.txt.liquid template can override it.",
  },
  robots_blocks_all: {
    title: "robots.txt blocks the whole site",
    severity: "critical",
    category: "technical",
    site: true,
    why: "Search engines are told not to crawl any page, so the store will disappear from search results.",
    fix: "Edit or delete templates/robots.txt.liquid in Online Store, Themes, Edit code so it no longer has 'Disallow: /' for all user agents. Also check the store isn't password protected.",
  },
  sitemap_missing: {
    title: "No sitemap found",
    severity: "warning",
    category: "technical",
    site: true,
    why: "The sitemap lists every product and page so search engines find them quickly.",
    fix: "Shopify creates /sitemap.xml automatically. Make sure robots.txt lists it and submit it in Google Search Console.",
  },
  sitemap_bad_urls: {
    title: "Sitemap lists addresses that don't work",
    severity: "warning",
    category: "technical",
    why: "Search engines lose trust in a sitemap that lists broken pages.",
    fix: "Usually removed products or hidden pages. Redirect them (Online Store, Navigation, URL Redirects) or republish them.",
  },
  https_redirect_missing: {
    title: "http:// doesn't redirect to https://",
    severity: "critical",
    category: "technical",
    site: true,
    why: "Visitors and search engines that use the old http address should land on the secure version.",
    fix: "Shopify does this automatically once the domain's SSL certificate is active. Check Settings, Domains.",
  },
  www_inconsistent: {
    title: "www and non-www versions don't agree",
    severity: "warning",
    category: "technical",
    site: true,
    why: "If both versions show the site, search engines may see two copies of every page.",
    fix: "In Settings, Domains, set one primary domain and make sure the other redirects to it.",
  },
  // ------------------------------------------------------------ On-page content
  title_missing: {
    title: "Pages without a title",
    severity: "critical",
    category: "content",
    why: "The title is the blue headline in Google results. Without one, Google invents one and clicks drop.",
    fix: "Products, collections and pages each have a 'Search engine listing' section at the bottom of their edit screen in Shopify admin. Fill in the page title there.",
  },
  title_length: {
    title: "Titles that are too short or too long",
    severity: "warning",
    category: "content",
    why: "Google shows about 50 to 60 characters. Short titles waste space; long ones get cut off.",
    fix: "Aim for 30 to 60 characters: the product or page name, a key detail and the brand, e.g. 'Tour Grind 56 Degree Wedge | Harry Taylor Golf'. Edit it in the 'Search engine listing' section.",
  },
  title_duplicate: {
    title: "Several pages share the same title",
    severity: "warning",
    category: "content",
    why: "Identical titles make it hard for Google to tell pages apart, so they compete with each other.",
    fix: "Give each page a title that says what is unique about it (loft, size, age range, colour).",
  },
  description_missing: {
    title: "Pages without a meta description",
    severity: "warning",
    category: "content",
    why: "The description is the grey text under the title in Google. A good one gets more clicks.",
    fix: "Fill in the 'Search engine listing' description on each product, collection and page in Shopify admin. The home page's is in Online Store, Preferences.",
  },
  description_length: {
    title: "Meta descriptions that are too short or too long",
    severity: "info",
    category: "content",
    why: "About 70 to 160 characters shows fully in results.",
    fix: "Write one or two plain sentences on what the page offers and why it's worth a click.",
  },
  description_duplicate: {
    title: "Several pages share the same meta description",
    severity: "warning",
    category: "content",
    why: "Copy-pasted descriptions don't help shoppers choose between your pages.",
    fix: "Write a specific description for each page in its 'Search engine listing' section.",
  },
  h1_missing: {
    title: "Pages without a main heading (H1)",
    severity: "warning",
    category: "content",
    why: "The H1 tells readers and search engines what the page is about.",
    fix: "Most themes use the product or page title as the H1. If a section hides it, ask the theme developer to output the title in an <h1>.",
  },
  h1_multiple: {
    title: "Pages with more than one H1",
    severity: "info",
    category: "content",
    why: "One clear main heading is easiest for search engines to understand.",
    fix: "Keep one H1 per page and use H2 for the other section headings (usually in the theme's section settings or code).",
  },
  heading_order: {
    title: "Headings skip levels",
    severity: "info",
    category: "content",
    why: "Jumping from H2 to H4 makes the page outline harder to follow for screen readers and search engines.",
    fix: "Use headings in order (H1, then H2, then H3). This is usually a theme section using a heading size for styling.",
  },
  images_missing_alt: {
    title: "Images without alt text",
    severity: "warning",
    category: "content",
    why: "Alt text describes the image for people using screen readers and for Google Images.",
    fix: "In Shopify admin, open the product, click each image and add alt text (e.g. 'Harry Taylor 56 degree wedge, sole view'). Theme images have an alt field in the theme editor.",
  },
  thin_content: {
    title: "Pages with very little text",
    severity: "info",
    category: "content",
    why: "Pages with under about 200 words give search engines and AI assistants little to understand or quote.",
    fix: "Add useful detail: who the product is for, fitting advice, specs, care, and a short FAQ.",
  },
  // ------------------------------------------------------------ Links
  broken_links: {
    title: "Links to pages that don't work",
    severity: "critical",
    category: "links",
    why: "Broken links frustrate shoppers and waste the crawl time search engines give your site.",
    fix: "Update the link (menus are in Online Store, Navigation; other links are in page or product descriptions or theme sections), or redirect the old address in Navigation, URL Redirects.",
  },
  links_redirect: {
    title: "Links that go through a redirect",
    severity: "info",
    category: "links",
    why: "Linking straight to the final address is a little faster and passes signals more cleanly.",
    fix: "Update menu and content links to the final address shown.",
  },
  // ------------------------------------------------------------ Structured data
  jsonld_invalid: {
    title: "Structured data that can't be read",
    severity: "warning",
    category: "structured",
    why: "Structured data (JSON-LD) powers rich results like price and stock in Google. If it has a syntax error, it is ignored entirely.",
    fix: "Usually from a theme edit or an app. Paste the page address into Google's Rich Results Test to see the error, then fix it in the theme code or the app.",
  },
  product_schema_missing: {
    title: "Product pages without Product data",
    severity: "warning",
    category: "structured",
    why: "Product structured data lets Google show price, stock and reviews right in the results, which gets more clicks.",
    fix: "Current Shopify themes include it on product pages. If missing, the theme may be old or edited; ask the developer to add {{ product | structured_data }} or a JSON-LD block.",
  },
  schema_incomplete: {
    title: "Structured data missing key fields",
    severity: "warning",
    category: "structured",
    why: "Rich results need certain fields (for a product: name and offers with a price).",
    fix: "Check the page in Google's Rich Results Test and fill in the missing fields in the theme or app.",
  },
  organization_missing: {
    title: "No Organization data on the home page",
    severity: "info",
    category: "structured",
    site: true,
    why: "Organization data tells Google and AI assistants your brand name, logo and social profiles.",
    fix: "Ask the theme developer to add an Organization JSON-LD block (name, url, logo, sameAs links to your social pages) to the home page.",
  },
  breadcrumb_missing: {
    title: "Product and collection pages without breadcrumbs data",
    severity: "info",
    category: "structured",
    why: "BreadcrumbList data shows the page's place in your store in Google results instead of a bare address.",
    fix: "Add BreadcrumbList JSON-LD in the theme's product and collection templates.",
  },
  og_missing: {
    title: "Pages without social sharing tags (Open Graph)",
    severity: "warning",
    category: "structured",
    why: "When someone shares a page on Facebook, iMessage or WhatsApp, these tags set the title, text and image of the preview.",
    fix: "Shopify themes add these in a 'social meta tags' snippet. Set a default sharing image in Online Store, Preferences.",
  },
  twitter_missing: {
    title: "Pages without an X (Twitter) card tag",
    severity: "info",
    category: "structured",
    why: "Sets how shared links look on X. It falls back to Open Graph, so this is minor.",
    fix: "Add <meta name=\"twitter:card\" content=\"summary_large_image\"> to the theme's social meta tags snippet.",
  },
  // ------------------------------------------------------------ AI search readiness
  ai_crawlers_blocked: {
    title: "robots.txt blocks AI search crawlers",
    severity: "warning",
    category: "ai",
    site: true,
    why: "AI assistants such as ChatGPT, Claude and Perplexity can only describe and link to pages their crawlers can read. Blocking them can be a deliberate choice; it also means they are less likely to recommend you.",
    fix: "If you want to appear in AI answers, remove the Disallow lines for these crawlers in templates/robots.txt.liquid (Online Store, Themes, Edit code).",
  },
  ai_nosnippet: {
    title: "Pages that forbid snippets",
    severity: "warning",
    category: "ai",
    why: "nosnippet or max-snippet:0 stops Google and AI answers from quoting the page.",
    fix: "Remove the nosnippet setting from the page's robots meta tag (theme code or SEO app) unless it is deliberate.",
  },
  llms_txt_missing: {
    title: "No llms.txt file (optional)",
    severity: "info",
    category: "ai",
    site: true,
    points: 0,
    why: "llms.txt is a proposed, not yet standard, plain-text summary of a site for AI tools. No major AI search engine is confirmed to use it, so this does not affect the score.",
    fix: "Optional. If you want one, Shopify can't serve files at the root directly; it would need a redirect from /llms.txt to a file uploaded in Content, Files.",
  },
} as const satisfies Record<string, Rule>;

export type RuleCode = keyof typeof RULES;

export const SEVERITY_POINTS: Record<Severity, number> = { critical: 25, warning: 10, info: 3 };

export function ruleFor(code: string): Rule | null {
  return (RULES as Record<string, Rule>)[code] ?? null;
}
