"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Plus, Trash2, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { BUCKET, check, uploadPhoto } from "../lib/photos";

const toSpecRows = (specs) =>
  Object.entries(specs || {})
    .filter(([key]) => key !== "_needs")
    .map(([key, value]) => ({ key, value: String(value ?? "") }));

export default function ItemEditor({ item, categories, onClose, onSaved, onShow }) {
  const saved = (item.item_locations || []).map((l) => l.storage_location_id).filter(Boolean);
  const [areas, setAreas] = useState([]);
  const [picked, setPicked] = useState(saved);
  useEffect(() => {
    supabase.from("storage_locations").select("id, name, rooms(name)").order("name")
      .then(({ data }) => setAreas(data || []));
  }, []);

  const [form, setForm] = useState({
    name: item.name,
    category: item.category,
    manufacturer: item.manufacturer || "",
    model: item.model || "",
    serial_number: item.serial_number || "",
    condition: item.condition === "Not working" ? "Not working" : "Working",
    quantity: item.quantity || 1,
    notes: item.description || "",
  });
  const [needs, setNeeds] = useState(
    Array.isArray(item.specifications?._needs)
      ? item.specifications._needs.join(", ")
      : item.specifications?._needs || ""
  );
  const [specs, setSpecs] = useState(() => toSpecRows(item.specifications));
  const [photos, setPhotos] = useState([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const loadPhotos = useCallback(async () => {
    const rows = check(
      await supabase
        .from("item_photos")
        .select("*")
        .eq("item_id", item.id)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true })
    );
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
      let nextOrder = photos.length;
      for (const file of files) {
        const path = await uploadPhoto(item.id, file);
        check(
          await supabase.from("item_photos").insert({
            item_id: item.id,
            storage_path: path,
            is_primary: !hasMain,
            sort_order: nextOrder++,
          })
        );
        hasMain = true;
      }
    });
  }

  const makeMain = (photo) =>
    run("Saving…", async () => {
      check(await supabase.from("item_photos").update({ is_primary: false }).eq("item_id", item.id));
      check(await supabase.from("item_photos").update({ is_primary: true }).eq("id", photo.id));
    });

  const saveCaption = (photo, caption) =>
    run("Saving caption…", async () => {
      check(await supabase.from("item_photos").update({ caption }).eq("id", photo.id));
    });

  const movePhoto = (index, direction) =>
    run("Reordering…", async () => {
      const target = index + direction;
      if (target < 0 || target >= photos.length) return;
      const reordered = [...photos];
      [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
      for (let i = 0; i < reordered.length; i++) {
        check(await supabase.from("item_photos").update({ sort_order: i }).eq("id", reordered[i].id));
      }
    });

  function removePhoto(photo) {
    if (!window.confirm("Remove this photo?")) return;
    run("Removing…", async () => {
      check(await supabase.storage.from(BUCKET).remove([photo.storage_path]));
      check(await supabase.from("item_photos").delete().eq("id", photo.id));
      const next = photos.find((other) => other.id !== photo.id);
      if (photo.is_primary && next) {
        check(await supabase.from("item_photos").update({ is_primary: true }).eq("id", next.id));
      }
    });
  }

  async function deleteItem() {
    if (!window.confirm(`Delete "${item.name}" and all its photos?`)) return;
    setBusy(true);
    setStatus("Deleting…");
    try {
      const paths = photos.map((p) => p.storage_path);
      if (paths.length) check(await supabase.storage.from(BUCKET).remove(paths));
      check(await supabase.from("items").delete().eq("id", item.id));
      onSaved();
      onClose();
    } catch (e) {
      setStatus(`Could not delete: ${e.message}`);
      setBusy(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      const specifications = {};
      specs.forEach(({ key, value }) => {
        const k = key.trim();
        if (k && k !== "_needs") specifications[k] = value.trim();
      });
      const parsedNeeds = needs
        .split(",")
        .map((n) => n.trim())
        .filter(Boolean);
      if (parsedNeeds.length) specifications._needs = parsedNeeds;

      const category = check(
        await supabase.from("categories").select("id").eq("name", form.category).maybeSingle()
      );
      check(
        await supabase
          .from("items")
          .update({
            name: form.name.trim(),
            category_id: category?.id ?? null,
            manufacturer: form.manufacturer.trim(),
            model: form.model.trim(),
            serial_number: form.serial_number.trim(),
            condition: form.condition,
            quantity: Math.max(1, Number(form.quantity) || 1),
            description: form.notes.trim(),
            specifications,
            updated_at: new Date().toISOString(),
          })
          .eq("id", item.id)
          .select("id")
          .single()
      );

      const added = picked.filter((id) => !saved.includes(id));
      const removed = saved.filter((id) => !picked.includes(id));
      if (added.length) {
        check(
          await supabase
            .from("item_locations")
            .insert(added.map((id) => ({ item_id: item.id, storage_location_id: id })))
        );
      }
      if (removed.length) {
        check(
          await supabase
            .from("item_locations")
            .delete()
            .eq("item_id", item.id)
            .in("storage_location_id", removed)
        );
      }
      onSaved();
      onClose();
    } catch (e) {
      setStatus(`Could not save: ${e.message}`);
      setBusy(false);
    }
  }

  const field = (key, label, type = "text") => (
    <label>
      {label}
      <input
        type={type}
        value={form[key]}
        required={key === "name"}
        min={type === "number" ? 1 : undefined}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </label>
  );

  return (
    <div className="modal-backdrop">
      <form className="modal editor" onSubmit={save}>
        <div className="modal-header">
          <h2>Edit equipment</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        {photos.length > 0 && (
          <div className="gallery">
            {photos.map((photo, i) => (
              <figure key={photo.id}>
                <img src={photo.url} alt={`${item.name}, photo ${i + 1}`} />
                <figcaption className="photo-controls">
                  <span>{i + 1} of {photos.length}</span>
                  <div>
                    <button type="button" disabled={busy || i === 0} aria-label="Move left" onClick={() => movePhoto(i, -1)}><ArrowLeft size={14} /></button>
                    <button type="button" disabled={busy || i === photos.length - 1} aria-label="Move right" onClick={() => movePhoto(i, 1)}><ArrowRight size={14} /></button>
                    {photo.is_primary ? (
                      <span className="badge-main">Main</span>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => makeMain(photo)}>Make main</button>
                    )}
                    <button type="button" disabled={busy} onClick={() => removePhoto(photo)}>Remove</button>
                  </div>
                </figcaption>
                <input
                  className="caption-input"
                  defaultValue={photo.caption || ""}
                  placeholder="Add caption (e.g. Front panel, serial label)…"
                  onBlur={(e) => {
                    if (e.target.value !== (photo.caption || "")) saveCaption(photo, e.target.value.trim());
                  }}
                />
              </figure>
            ))}
          </div>
        )}
        <label className="secondary-button photo-add">
          Add photos
          <input type="file" accept="image/*" multiple hidden disabled={busy} onChange={addPhotos} />
        </label>
        {status && <p role="status" className="form-error">{status}</p>}

        {field("name", "Item name")}
        <div className="form-two">
          <label>
            Category
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {categories.map((c) => <option key={c.name}>{c.name}</option>)}
            </select>
          </label>
          {field("quantity", "Quantity", "number")}
        </div>
        <div className="form-two">
          {field("manufacturer", "Manufacturer")}
          {field("model", "Model")}
        </div>
        <div className="form-two">
          {field("serial_number", "Serial number")}
          <label>
            Status
            <select
              value={form.condition}
              onChange={(e) => setForm({ ...form, condition: e.target.value })}
            >
              <option value="Working">Working</option>
              <option value="Not working">Not working</option>
            </select>
          </label>
        </div>
        <label>
          Needs (comma-separated, e.g. power cord, antenna, fuse)
          <input
            value={needs}
            onChange={(e) => setNeeds(e.target.value)}
            placeholder="Optional — leave blank if complete"
          />
        </label>
        <label>
          Notes
          <textarea rows="3" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </label>

        <fieldset>
          <legend>Specifications</legend>
          {specs.map((row, idx) => (
            <div key={idx} className="spec-row">
              <input
                placeholder="Spec (e.g. Bands)"
                value={row.key}
                onChange={(e) => setSpecs(specs.map((s, i) => (i === idx ? { ...s, key: e.target.value } : s)))}
              />
              <input
                placeholder="Value (e.g. HF/VHF/UHF)"
                value={row.value}
                onChange={(e) => setSpecs(specs.map((s, i) => (i === idx ? { ...s, value: e.target.value } : s)))}
              />
              <button
                type="button"
                className="icon-button"
                aria-label="Remove spec"
                onClick={() => setSpecs(specs.filter((_, i) => i !== idx))}
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="text-button"
            onClick={() => setSpecs([...specs, { key: "", value: "" }])}
          >
            <Plus size={14} /> Add specification
          </button>
        </fieldset>

        <fieldset>
          <legend>Stored in</legend>
          {areas.length === 0 && <p>Mark areas on your room photos first.</p>}
          {areas.map((a) => (
            <div key={a.id} className="area-row">
              <label>
                <input
                  type="checkbox"
                  checked={picked.includes(a.id)}
                  onChange={(e) =>
                    setPicked(e.target.checked ? [...picked, a.id] : picked.filter((id) => id !== a.id))
                  }
                />{" "}
                {a.rooms?.name}: {a.name}
              </label>
              {saved.includes(a.id) && (
                <button type="button" className="text-button" onClick={() => onShow(a.id)}>
                  Show me
                </button>
              )}
            </div>
          ))}
        </fieldset>

        <div className="modal-actions split-actions">
          <button type="button" className="danger-button" disabled={busy} onClick={deleteItem}>
            <Trash2 size={15} /> Delete
          </button>
          <div>
            <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
            <button type="submit" className="primary-button" disabled={busy}>Save changes</button>
          </div>
        </div>
      </form>
    </div>
  );
}
