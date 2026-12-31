"use client";

import { useEffect, useState } from "react";
import { MapPin, Plus, Star, Trash2, X } from "lucide-react";
import LocationPicker from "./LocationPicker";
import { supabase } from "../lib/supabase";
import { BUCKET, check, uploadPhoto } from "../lib/photos";

export default function ItemEditor({ item, allItems = [], categories, onClose, onSaved, onShow }) {
  const [name, setName] = useState(item.name || "");
  const [category, setCategory] = useState(item.category || "Ham Radios");
  const [manufacturer, setManufacturer] = useState(item.manufacturer || "");
  const [model, setModel] = useState(item.model || "");
  const [serialNumber, setSerialNumber] = useState(item.serial_number || "");
  const [quantity, setQuantity] = useState(item.quantity ?? 1);
  const [condition, setCondition] = useState(item.condition === "Not working" ? "Not working" : "Working");
  const [value, setValue] = useState(() =>
    String(item.specifications?._value ?? "").replace(/^\$/, "")
  );
  const [sold, setSold] = useState(Boolean(item.specifications?._sold?.sold));
  const [soldPrice, setSoldPrice] = useState(() =>
    String(item.specifications?._sold?.price ?? "").replace(/^\$/, "")
  );
  const [soldChannel, setSoldChannel] = useState(
    item.specifications?._sold?.channel ?? ""
  );
  const [needsText, setNeedsText] = useState(
    Array.isArray(item.specifications?._needs) ? item.specifications._needs.join(", ") : ""
  );
  const [notes, setNotes] = useState(item.notes || item.description || "");
  const [specs, setSpecs] = useState(() =>
    Object.entries(item.specifications || {})
      .filter(([k]) => k !== "_needs" && k !== "_value" && k !== "_sold")
      .map(([k, v]) => ({ key: k, value: String(v) }))
  );

  // Single location per item
  const firstLoc = item.item_locations?.[0] || null;
  const [locationId, setLocationId] = useState(firstLoc?.storage_location_id || null);
  const [containerId, setContainerId] = useState(firstLoc?.container_id || null);

  const [photos, setPhotos] = useState([]);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");

  // Build predictive suggestions from previously saved specs
  const { specKeys, specValuesByKey } = (() => {
    const keys = new Set();
    const byKey = {};
    allItems.forEach((it) => {
      Object.entries(it.specifications || {}).forEach(([k, v]) => {
        if (k === "_needs" || k === "_value" || k === "_sold") return;
        const cleanKey = k.trim();
        const cleanVal = String(v).trim();
        if (!cleanKey) return;
        keys.add(cleanKey);
        const lower = cleanKey.toLowerCase();
        if (!byKey[lower]) byKey[lower] = new Set();
        if (cleanVal) byKey[lower].add(cleanVal);
      });
    });
    const valuesMap = {};
    Object.entries(byKey).forEach(([lower, set]) => {
      valuesMap[lower] = [...set].sort((a, b) => a.localeCompare(b));
    });
    return {
      specKeys: [...keys].sort((a, b) => a.localeCompare(b)),
      specValuesByKey: valuesMap,
    };
  })();

  const soldChannels = [...new Set([
    "Facebook Marketplace",
    "Ham fest",
    "eBay",
    "Swap meet",
    "Friend / Club",
    ...allItems.map((it) => it.specifications?._sold?.channel).filter(Boolean),
  ])].sort((a, b) => a.localeCompare(b));

  async function loadPhotos() {
    try {
      const rows = check(
        await supabase
          .from("item_photos")
          .select("*")
          .eq("item_id", item.id)
          .order("is_primary", { ascending: false })
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: true })
      );
      const links = rows.length
        ? check(
            await supabase.storage
              .from(BUCKET)
              .createSignedUrls(rows.map((r) => r.storage_path), 3600)
          )
        : [];
      setPhotos(rows.map((r, i) => ({ ...r, url: links[i]?.signedUrl })));
    } catch (e) {
      setStatus(`Could not load photos: ${e.message}`);
    }
  }

  useEffect(() => {
    loadPhotos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  async function addPhotos(event) {
    const files = [...event.target.files];
    event.target.value = "";
    if (!files.length) return;
    setStatus("Uploading photos…");
    try {
      const hasPrimary = photos.some((p) => p.is_primary);
      for (let i = 0; i < files.length; i++) {
        const path = await uploadPhoto(`items/${item.id}`, files[i]);
        check(
          await supabase.from("item_photos").insert({
            item_id: item.id,
            storage_path: path,
            is_primary: !hasPrimary && i === 0,
            sort_order: photos.length + i,
          })
        );
      }
      setStatus("");
      await loadPhotos();
      onSaved();
    } catch (e) {
      setStatus(`Upload failed: ${e.message}`);
    }
  }

  async function setPrimary(photo) {
    try {
      check(await supabase.from("item_photos").update({ is_primary: false }).eq("item_id", item.id));
      check(await supabase.from("item_photos").update({ is_primary: true }).eq("id", photo.id));
      await loadPhotos();
      onSaved();
    } catch (e) {
      setStatus(e.message);
    }
  }

  async function saveCaption(photo, caption) {
    try {
      check(await supabase.from("item_photos").update({ caption }).eq("id", photo.id));
      await loadPhotos();
    } catch (e) {
      setStatus(e.message);
    }
  }

  async function removePhoto(photo) {
    if (!window.confirm("Remove this photo?")) return;
    try {
      check(await supabase.storage.from(BUCKET).remove([photo.storage_path]));
      check(await supabase.from("item_photos").delete().eq("id", photo.id));
      await loadPhotos();
      onSaved();
    } catch (e) {
      setStatus(e.message);
    }
  }

  async function save(e) {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setStatus("");

    try {
      const cat = check(
        await supabase.from("categories").select("id").eq("name", category).maybeSingle()
      );

      const nextSpecs = {};
      specs.forEach(({ key, value: specVal }) => {
        const k = key.trim();
        if (k && k !== "_needs" && k !== "_value" && k !== "_sold") nextSpecs[k] = specVal.trim();
      });
      const needsList = needsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (needsList.length > 0) nextSpecs._needs = needsList;

      const cleanVal = value.trim().replace(/^\$/, "");
      if (cleanVal !== "") nextSpecs._value = `$${cleanVal}`;

      if (sold) {
        const cleanSoldPrice = soldPrice.trim().replace(/^\$/, "");
        nextSpecs._sold = {
          sold: true,
          ...(cleanSoldPrice ? { price: `$${cleanSoldPrice}` } : {}),
          ...(soldChannel.trim() ? { channel: soldChannel.trim() } : {}),
        };
      }

      check(
        await supabase
          .from("items")
          .update({
            name: name.trim(),
            category_id: cat?.id ?? null,
            manufacturer: manufacturer.trim(),
            model: model.trim(),
            serial_number: serialNumber.trim(),
            quantity: Number(quantity) || 1,
            condition,
            description: notes.trim(),
            specifications: nextSpecs,
          })
          .eq("id", item.id)
      );

      // Enforce a single location per item (and clear it if sold)
      check(await supabase.from("item_locations").delete().eq("item_id", item.id));
      if (!sold && locationId) {
        check(
          await supabase.from("item_locations").insert({
            item_id: item.id,
            storage_location_id: locationId,
            container_id: containerId || null,
          })
        );
      }

      onSaved();
      onClose();
    } catch (err) {
      setStatus(`Could not save: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function deleteItem() {
    if (!window.confirm(`Delete "${item.name}" and its photos permanently?`)) return;
    try {
      const paths = photos.map((p) => p.storage_path);
      if (paths.length) check(await supabase.storage.from(BUCKET).remove(paths));
      check(await supabase.from("items").delete().eq("id", item.id));
      onSaved();
      onClose();
    } catch (e) {
      setStatus(e.message);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <form className="modal editor" onSubmit={save}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">EDIT EQUIPMENT</p>
            <h2>{item.name}</h2>
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <label>
          Item name <span>*</span>
          <input required value={name} onChange={(e) => setName(e.target.value)} />
        </label>

        <div className="form-two">
          <label>
            Category
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => <option key={c.name}>{c.name}</option>)}
            </select>
          </label>
          <label>
            Status
            <select value={condition} onChange={(e) => setCondition(e.target.value)}>
              <option value="Working">Working</option>
              <option value="Not working">Not working</option>
            </select>
          </label>
        </div>

        <label>
          Needs (comma-separated, e.g. Battery, Antenna, Power cord)
          <input
            value={needsText}
            onChange={(e) => setNeedsText(e.target.value)}
            placeholder="Leave blank if complete"
          />
        </label>

        <div className="form-two">
          <label>
            Manufacturer
            <input value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} />
          </label>
          <label>
            Model
            <input value={model} onChange={(e) => setModel(e.target.value)} />
          </label>
        </div>

        <div className="form-two">
          <label>
            Serial number
            <input value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} />
          </label>
          <label>
            Quantity
            <input
              type="number"
              min="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </label>
        </div>

        <label>
          Value
          <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
            <span
              style={{
                position: "absolute",
                left: 12,
                color: "var(--muted, #6b7280)",
                pointerEvents: "none",
              }}
            >
              $
            </span>
            <input
              type="text"
              inputMode="decimal"
              style={{ paddingLeft: 24, width: "100%" }}
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/^\$/, ""))}
              placeholder="Optional (e.g. 125.00)"
            />
          </div>
        </label>

        <fieldset style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 12, marginTop: 12 }}>
          <legend>Sale status</legend>
          <label style={{ display: "flex", alignItems: "center", gap: 8, margin: 0, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={sold}
              onChange={(e) => setSold(e.target.checked)}
              style={{ width: "auto" }}
            />
            <span>Mark as sold (moves this item to the Sold tab)</span>
          </label>

          {sold && (
            <div className="form-two" style={{ marginTop: 12 }}>
              <label style={{ margin: 0 }}>
                Sold for
                <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                  <span
                    style={{
                      position: "absolute",
                      left: 12,
                      color: "var(--muted, #6b7280)",
                      pointerEvents: "none",
                    }}
                  >
                    $
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    style={{ paddingLeft: 24, width: "100%" }}
                    value={soldPrice}
                    onChange={(e) => setSoldPrice(e.target.value.replace(/^\$/, ""))}
                    placeholder="Optional (e.g. 150.00)"
                  />
                </div>
              </label>

              <label style={{ margin: 0 }}>
                How it was sold
                <input
                  list="sold-channels-list"
                  value={soldChannel}
                  onChange={(e) => setSoldChannel(e.target.value)}
                  placeholder="e.g. Ham fest, Marketplace"
                />
                <datalist id="sold-channels-list">
                  {soldChannels.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>
            </div>
          )}
        </fieldset>

        <label style={{ marginTop: 12 }}>
          Notes
          <textarea rows="3" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>

        {!sold && (
          <fieldset style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 12, marginTop: 12 }}>
            <legend>Stored in (tap a box on the photo)</legend>
            <LocationPicker
              selectedIds={locationId ? [locationId] : []}
              onToggle={(id) => {
                if (locationId === id) {
                  setLocationId(null);
                  setContainerId(null);
                } else {
                  setLocationId(id);
                  setContainerId(null);
                }
              }}
            />
            {locationId && onShow && (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="locate-button"
                  onClick={() => onShow(locationId)}
                >
                  <MapPin size={14} /> Open in Storage Explorer
                </button>
              </div>
            )}
          </fieldset>
        )}

        <fieldset style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 12, marginTop: 14 }}>
          <legend>Photos ({photos.length})</legend>
          {photos.length > 0 && (
            <div className="item-photo-grid" style={{ marginBottom: 10 }}>
              {photos.map((photo) => (
                <figure key={photo.id}>
                  <img src={photo.url} alt={photo.caption || item.name} />
                  <figcaption className="photo-controls">
                    <button
                      type="button"
                      className={photo.is_primary ? "badge-main" : ""}
                      onClick={() => setPrimary(photo)}
                    >
                      <Star size={12} fill={photo.is_primary ? "currentColor" : "none"} />{" "}
                      {photo.is_primary ? "Main" : "Make main"}
                    </button>
                    <button type="button" onClick={() => removePhoto(photo)}>Remove</button>
                  </figcaption>
                  <input
                    className="caption-input"
                    defaultValue={photo.caption || ""}
                    placeholder="Add caption…"
                    onBlur={(e) => {
                      if (e.target.value !== (photo.caption || "")) saveCaption(photo, e.target.value.trim());
                    }}
                  />
                </figure>
              ))}
            </div>
          )}
          <label className="secondary-button photo-add" style={{ margin: 0 }}>
            <Plus size={15} /> Add photos
            <input type="file" accept="image/*" multiple hidden onChange={addPhotos} />
          </label>
        </fieldset>

        <fieldset style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 12, marginTop: 14 }}>
          <legend>Specifications</legend>
          <datalist id="spec-keys-list">
            {specKeys.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>

          {specs.map((row, idx) => {
            const valueOptions = specValuesByKey[row.key.trim().toLowerCase()] || [];
            const valListId = `spec-values-${idx}`;
            return (
              <div key={idx} className="form-two" style={{ marginBottom: 8, alignItems: "center" }}>
                <input
                  list="spec-keys-list"
                  placeholder="Label (e.g. Color)"
                  value={row.key}
                  onChange={(e) =>
                    setSpecs((s) => s.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r)))
                  }
                />
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    list={valListId}
                    style={{ flex: 1 }}
                    placeholder="Value (e.g. PETG)"
                    value={row.value}
                    onChange={(e) =>
                      setSpecs((s) => s.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))
                    }
                  />
                  <datalist id={valListId}>
                    {valueOptions.map((val) => (
                      <option key={val} value={val} />
                    ))}
                  </datalist>
                  <button
                    type="button"
                    className="icon-button danger-text"
                    onClick={() => setSpecs((s) => s.filter((_, i) => i !== idx))}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
          <button
            type="button"
            className="text-button"
            onClick={() => setSpecs((s) => [...s, { key: "", value: "" }])}
          >
            <Plus size={14} /> Add spec
          </button>
        </fieldset>

        {status && <p className="form-error" role="status">{status}</p>}

        <div className="modal-actions split-actions">
          <button type="button" className="text-button danger-text" onClick={deleteItem}>
            <Trash2 size={15} /> Delete item
          </button>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
            <button type="submit" className="primary-button" disabled={saving}>
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
