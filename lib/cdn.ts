// Product photos are uploaded to Supabase Storage but served through the
// Cloudflare worker, which caches them so Supabase isn't hit on every view.
export const getCdnUrl = (originalUrl: string) => {
  if (!originalUrl) return "https://placehold.co/600x600/171717/FFFFFF/webp?text=MenuItem";

  // This replaces the Supabase domain with your CDN domain
  return originalUrl.replace(
    /https:\/\/[^/]+/,
    "https://cdn.akaaxon.workers.dev"
  );
};
