"use client";

import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { BUCKET, check, uploadPhoto } from "../lib/photos";

export default function ItemEditor({ item, categories, onClose, onSaved, onShow }) {
  const saved = (item.item_locations || []).map((l) => l.storage_location_id);
  const [areas, setAreas] = useState([]);
  const [picked, setPicked] = useState(saved);
  useEffect(() => {
    supabase.from("storage_locations").select("id, name, rooms(name)").order("name").then(({ data }) => setAreas(data || []));
  }, []);
  const [form, setForm] = useState({
    name: item.name, category: item.category, manufacturer: item.manufacturer || "",
    model: item.model || "", serial_number: item.serial_number || "", notes: item.description || "",
  });
  const [photos, setPhotos] = useState([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const loadPhotos = useCallback(async () => {
    const rows = check(await supabase.from("item_photos").select("*").eq("item_id", item.id)
      .order("is_primary", { ascending: false }).order("created_at"));
    const links = rows.length
      ? check(await supabase.storage.from(BUCKET).createSignedUrls(rows.map((row) => row.storage_path), 3600))
      : [];
    setPhotos(rows.map((row, i) => ({ ...row, url: links[i]?.signedUrl })));
  }, [item.id]);

  useEffect(() => { loadPhotos().catch((e) => setStatus(e.message)); }, [loadPhotos]);

  async function run(message, work) {
    setBusy(true);
    setStatus(message);
    try {
      await work();
      setStatus("");
    } catch (e) {
      setStatus(`Something went wrong: ${e.message}`);
    }
    await loadPhotos().catch(() => {});
    onSaved();
    setBusy(false);
  }

  function addPhotos(event) {
    const files = [...event.target.files];
    event.target.value = "";
    if (!files.length) return;
    run("Uploading…", async () => {
      let hasMain = photos.some((photo) => photo.is_primary);
      for (const file of files) {
        const path = await uploadPhoto(item.id, file);
        check(await supabase.from("item_photos").insert({ item_id: item.id, storage_path: path, is_primary: !hasMain }));
        hasMain = true;
      }
    });
  }

  const makeMain = (photo) => run("Saving…", async () => {
    check(await supabase.from("item_photos").update({ is_primary: false }).eq("item_id", item.id));
    check(await supabase.from("item_photos").update({ is_primary: true }).eq("id", photo.id));
  });

  function removePhoto(photo) {
    if (!window.confirm("Remove this photo?")) return;
    run("Removing…", async () => {
      check(await supabase.storage.from(BUCKET).remove([photo.storage_path]));
      check(await supabase.from("item_photos").delete().eq("id", photo.id));
      const next = photos.find((other) => other.id !== photo.id);
      if (photo.is_primary && next) check(await supabase.from("item_photos").update({ is_primary: true }).eq("id", next.id));
    });
  }

  async function save(event) {
    event.preventDefault();
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      const category = check(await supabase.from("categories").select("id").eq("name", form.category).maybeSingle());
      check(await supabase.from("items").update({
        name: form.name.trim(), category_id: category?.id ?? null,
        manufacturer: form.manufacturer.trim(), model: form.model.trim(),
        serial_number: form.serial_number.trim(), description: form.notes.trim(),
        updated_at: new Date().toISOString(),
      }).eq("id", item.id).select("id").single());
      const added = picked.filter((id) => !saved.includes(id));
      const removed = saved.filter((id) => !picked.includes(id));
      if (added.length) check(await supabase.from("item_locations").insert(added.map((id) => ({ item_id: item.id, storage_location_id: id }))));
      if (removed.length) check(await supabase.from("item_locations").delete().eq("item_id", item.id).in("storage_location_id", removed));
      onSaved();
      onClose();
    } catch (e) {
      setStatus(`Could not save: ${e.message}`);
      setBusy(false);
    }
  }

  const field = (key, label) => (
    <label>{label}<input value={form[key]} required={key === "name"} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>
  );

  return (
    <div className="modal-backdrop">
      <form className="modal editor" onSubmit={save}>
        <div className="modal-header"><h2>Edit equipment</h2><button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={20}/></button></div>

        {photos.length > 0 && (
          <div className="gallery">
            {photos.map((photo, i) => (
              <figure key={photo.id}>
                <img src={photo.url} alt={`${item.name}, photo ${i + 1}`} />
                <figcaption>
                  <span>{i + 1} of {photos.length}</span>
                  {photo.is_primary ? <span>Main photo</span> : <button type="button" disabled={busy} onClick={() => makeMain(photo)}>Make main</button>}
                  <button type="button" disabled={busy} onClick={() => removePhoto(photo)}>Remove</button>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
        <label className="secondary-button photo-add">Add photos
          <input type="file" accept="image/*" multiple hidden disabled={busy} onChange={addPhotos} />
        </label>
        {status && <p role="status" className="form-error">{status}</p>}

        {field("name", "Item name")}
        <label>Category<select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{categories.map((c) => <option key={c.name}>{c.name}</option>)}</select></label>
        {field("manufacturer", "Manufacturer")}
        {field("model", "Model")}
        {field("serial_number", "Serial number")}
        <label>Notes<textarea rows="3" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
        <fieldset>
          <legend>Stored in</legend>
          {areas.length === 0 && <p>Mark areas on your room photos first.</p>}
          {areas.map((a) => (
            <div key={a.id} className="area-row">
              <label><input type="checkbox" checked={picked.includes(a.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, a.id] : picked.filter((id) => id !== a.id))} /> {a.rooms?.name}: {a.name}</label>
              {saved.includes(a.id) && <button type="button" className="text-button" onClick={() => onShow(a.id)}>Show me</button>}
            </div>
          ))}
        </fieldset>
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={busy}>Save changes</button></div>
      </form>
    </div>
  );
}
