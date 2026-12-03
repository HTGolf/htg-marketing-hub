import { ProductBrowser } from "@/components/products/product-browser";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { isAiConfigured } from "@/lib/ai/run";
import { isImageGenerationConfigured } from "@/lib/images";
import { listProducts } from "@/lib/products/shopify-products";

export const dynamic = "force-dynamic";
export const metadata = { title: "Products" };

/** Every product in the Shopify store, with "Create ads". Opening this page never calls a model. */
export default async function ProductsPage() {
  const list = await listProducts();

  return (
    <div>
      <PageHeader
        eyebrow="Shopify"
        title="Products"
        description="Everything in the store, with the photos from the website. Pick a product and Create ads: AI ad copy, an Instagram post with its photos, or a video ad plan."
      />
      {list.status === "not_connected" ? (
        <Banner tone="info" role="status">
          <span data-testid="products-not-connected">
            Shopify isn&apos;t connected, so there are no products to show. Add {list.missing.join(" and ")} in Vercel and redeploy. See the
            README under &ldquo;Connecting Shopify and Meta&rdquo;.
          </span>
        </Banner>
      ) : list.status === "error" ? (
        <Banner tone="error" role="alert">
          <span data-testid="products-error">{list.message}</span>
        </Banner>
      ) : (
        <>
          {list.capped ? (
            <div className="mb-6">
              <Banner tone="info" role="status">
                Showing the first {list.products.length} products.
              </Banner>
            </div>
          ) : null}
          <ProductBrowser products={list.products} aiConfigured={isAiConfigured()} imagesConfigured={isImageGenerationConfigured()} />
        </>
      )}
    </div>
  );
}
