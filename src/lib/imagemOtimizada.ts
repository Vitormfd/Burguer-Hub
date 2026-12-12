/**
 * Ask the image host for a copy close to the size it is shown at, instead of the original upload.
 *
 * - Supabase Storage public URLs go through its image transformation endpoint
 *   (`/render/image/`), which also serves WebP to browsers that accept it. A 600 KB photo
 *   becomes ~25 KB at 200 px wide.
 * - Unsplash URLs take `w`/`q` query parameters.
 * - Anything else is returned unchanged.
 *
 * `largura` is the displayed CSS width; it is doubled for sharp images on phone screens.
 * The whole picture is always returned (never cropped). In a square box with `object-cover`, pass
 * about 1.5x the box size: a landscape photo is scaled up until its height fills the box.
 */
const SUPABASE_OBJECT = "/storage/v1/object/public/";
const SUPABASE_RENDER = "/storage/v1/render/image/public/";

export function imagemOtimizada(url: string | null | undefined, largura: number, qualidade = 70): string {
  if (!url) return "";
  const alvo = Math.round(largura * 2);

  try {
    if (url.includes(SUPABASE_OBJECT)) {
      const u = new URL(url.replace(SUPABASE_OBJECT, SUPABASE_RENDER));
      u.searchParams.set("width", String(alvo));
      u.searchParams.set("quality", String(qualidade));
      // Without this, Supabase keeps the original height and crops the sides (its default is "cover").
      u.searchParams.set("resize", "contain");
      return u.toString();
    }

    if (url.includes("images.unsplash.com")) {
      const u = new URL(url);
      u.searchParams.set("w", String(alvo));
      u.searchParams.set("q", String(qualidade));
      u.searchParams.set("auto", "format");
      return u.toString();
    }
  } catch {
    // Malformed URL: fall back to the original.
  }

  return url;
}
