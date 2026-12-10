/** URL pública de la tienda, sin barra final (sitemap y event_source_url de Meta). */
export function storeUrl() {
  return (process.env.STORE_URL || "https://bruval.ec").replace(/\/+$/, "");
}
