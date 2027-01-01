import { supabase } from "./supabase";

export const BUCKET = "inventory-photos";
export const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

// Shared 24-hour cache so browsers reuse the exact same signed URL and hit local cache
const URL_CACHE = new Map();
const TTL_SECONDS = 86400; // 24 hours
const REFRESH_BUFFER_MS = 5 * 60 * 1000; // refresh 5 min before expiry

export async function getSignedUrls(paths) {
  const uniquePaths = [...new Set((paths || []).filter(Boolean))];
  if (!uniquePaths.length) return {};

  const now = Date.now();
  const missing = uniquePaths.filter((p) => {
    const entry = URL_CACHE.get(p);
    return !entry || entry.expiresAt - REFRESH_BUFFER_MS <= now;
  });

  if (missing.length) {
    const links = check(
      await supabase.storage.from(BUCKET).createSignedUrls(missing, TTL_SECONDS)
    );
    const expiresAt = now + TTL_SECONDS * 1000;
    links.forEach((link, i) => {
      if (link?.signedUrl) {
        URL_CACHE.set(missing[i], { url: link.signedUrl, expiresAt });
      }
    });
  }

  return Object.fromEntries(
    uniquePaths.map((p) => [p, URL_CACHE.get(p)?.url || ""])
  );
}

export async function uploadPhoto(folder, file) {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not read that photo"))),
      "image/jpeg",
      0.78
    )
  );
  const path = `${folder}/${crypto.randomUUID()}.jpg`;
  check(
    await supabase.storage
      .from(BUCKET)
      .upload(path, blob, {
        contentType: "image/jpeg",
        cacheControl: "31536000",
      })
  );
  return path;
}
