import { supabase } from "./supabase";

export const BUCKET = "inventory-photos";
export const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const STORAGE_KEY = "inventory_signed_url_cache_v1";
const TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days (change to * 7 for weekly)
const REFRESH_BUFFER_MS = 60 * 60 * 1000; // refresh 1 hour before expiry

let URL_CACHE = null;

function loadCache() {
  if (URL_CACHE) return URL_CACHE;
  URL_CACHE = new Map();
  if (typeof window === "undefined") return URL_CACHE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const entries = JSON.parse(raw);
      const now = Date.now();
      for (const [path, entry] of Object.entries(entries)) {
        if (entry?.url && entry.expiresAt > now) {
          URL_CACHE.set(path, entry);
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return URL_CACHE;
}

function saveCache(cache) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(Object.fromEntries(cache))
    );
  } catch {
    // Ignore quota errors
  }
}

export async function getSignedUrls(paths) {
  const uniquePaths = [...new Set((paths || []).filter(Boolean))];
  if (!uniquePaths.length) return {};

  const cache = loadCache();
  const now = Date.now();
  const missing = uniquePaths.filter((p) => {
    const entry = cache.get(p);
    return !entry || entry.expiresAt - REFRESH_BUFFER_MS <= now;
  });

  if (missing.length) {
    const links = check(
      await supabase.storage.from(BUCKET).createSignedUrls(missing, TTL_SECONDS)
    );
    const expiresAt = now + TTL_SECONDS * 1000;
    links.forEach((link, i) => {
      if (link?.signedUrl) {
        cache.set(missing[i], { url: link.signedUrl, expiresAt });
      }
    });
    saveCache(cache);
  }

  return Object.fromEntries(
    uniquePaths.map((p) => [p, cache.get(p)?.url || ""])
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
