import { supabase } from "./supabase";

export const BUCKET = "inventory-photos";
export const check = ({ data, error }) => { if (error) throw error; return data; };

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
