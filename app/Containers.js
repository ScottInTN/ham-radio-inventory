"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, MapPin, Plus, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabase";
import { BUCKET, check, uploadPhoto } from "../lib/photos";

export default function Containers({ items, onOpenItem, onLocate, onChange }) {
  const [containers, setContainers] = useState(null);
  const [locations, setLocations] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [marking, setMarking] = useState(null);
  const [box, setBox] = useState(null);
  const [status, setStatus] = useState("");
  const start = useRef(null);

  const load = useCallback(async () => {
    const [cData, lData] = await Promise.all([
      supabase
        .from("containers")
        .select("*, storage_locations(id, name, rooms(name)), location_photos(*, photo_hotspots(*))")
        .order("created_at"),
      supabase
        .from("storage_locations")
        .select("id, name, rooms(name)")
        .order("name"),
    ]);

    const rows = check(cData);
    setLocations(check(lData));

    const paths = rows.flatMap((c) => (c.location_photos || []).map((p) => p.storage_path));
    const links = paths.length
      ? check(await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600))
      : [];
    const urls = Object.fromEntries(links.map((link, i) => [paths[i], link.signedUrl]));

    rows.forEach((c) => {
      c.location_photos = (c.location_photos || []).sort((a, b) => a.created_at.localeCompare(b.created_at));
      c.location_photos.forEach((p) => { p.url = urls[p.storage_path]; });
    });

    setContainers(rows);
  }, []);

  useEffect(() => { load().catch((e) => setStatus(e.message)); }, [load]);

  const container = containers?.find((c) => c.id === selectedId) || null;

  async function run(work) {
    setStatus("Working…");
    try { await work(); setStatus(""); } catch (e) { setStatus(`Something went wrong: ${e.message}`); }
    await load().catch(() => {});
    onChange();
  }

  function addContainer() {
    const name = window.prompt("Container name (e.g. Emergency Go Box, Black Tote #2)")?.trim();
    if (!name) return;
    run(async () => {
      const created = check(await supabase.from("containers").insert({ name }).select("id").single());
      setSelectedId(created.id);
    });
  }

  function renameContainer() {
    const name = window.prompt("Rename container", container.name)?.trim();
    if (!name || name === container.name) return;
    run(async () => check(await supabase.from("containers").update({ name }).eq("id", container.id)));
  }

  function setShelf(storage_location_id) {
    const nextLocation = storage_location_id || null;
    run(async () => {
      check(
        await supabase
          .from("containers")
          .update({ storage_location_id: nextLocation })
          .eq("id", container.id)
      );
      check(
        await supabase
          .from("item_locations")
          .update({ storage_location_id: nextLocation })
          .eq("container_id", container.id)
      );
    });
  }

  function deleteContainer(c) {
    if (!window.confirm(`Delete "${c.name}" and its photos? Items stay in your catalog.`)) return;
    run(async () => {
      const paths = (c.location_photos || []).map((p) => p.storage_path);
      if (paths.length) check(await supabase.storage.from(BUCKET).remove(paths));
      check(await supabase.from("item_locations").delete().eq("container_id", c.id));
      check(await supabase.from("containers").delete().eq("id", c.id));
      if (selectedId === c.id) setSelectedId(null);
    });
  }

  function addPhotos(event) {
    const files = [...event.target.files];
    event.target.value = "";
    if (!files.length) return;
    run(async () => {
      for (const file of files) {
        const path = await uploadPhoto(`containers/${container.id}`, file);
        check(await supabase.from("location_photos").insert({ container_id: container.id, storage_path: path }));
      }
    });
  }

  const saveCaption = (photo, caption) =>
    run(async () => check(await supabase.from("location_photos").update({ caption }).eq("id", photo.id)));

  function removePhoto(photo) {
    if (!window.confirm("Remove this photo and the labels drawn on it?")) return;
    run(async () => {
      check(await supabase.storage.from(BUCKET).remove([photo.storage_path]));
      check(await supabase.from("location_photos").delete().eq("id", photo.id));
    });
  }

  function toggleItemInContainer(item, checked) {
    run(async () => {
      if (checked) {
        // Clear any previous shelf/container assignment so the item lives in one place
        check(
          await supabase
            .from("item_locations")
            .delete()
            .eq("item_id", item.id)
        );
        check(
          await supabase.from("item_locations").insert({
            item_id: item.id,
            container_id: container.id,
            storage_location_id: container.storage_location_id || null,
          })
        );
      } else {
        check(
          await supabase
            .from("item_locations")
            .delete()
            .eq("item_id", item.id)
            .eq("container_id", container.id)
        );
      }
    });
  }

  const point = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const clamp = (n) => Math.min(1, Math.max(0, n));
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };
  const down = (e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); start.current = point(e); };
  const move = (e) => {
    if (!start.current) return;
    const a = start.current, b = point(e);
    setBox({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
  };
  function up(photo) {
    start.current = null;
    const drawn = box;
    setBox(null);
    if (!drawn || drawn.width < 0.03 || drawn.height < 0.03) return;
    const label = window.prompt("Label this part of the container (e.g. HT radio, charger, spare battery)")?.trim();
    if (!label) return;
    setMarking(null);
    run(async () => {
      const fallbackLoc = container.storage_location_id || locations[0]?.id;
      if (!fallbackLoc) throw new Error("Create at least one room area first before drawing labels.");
      check(
        await supabase.from("photo_hotspots").insert({
          location_photo_id: photo.id,
          storage_location_id: fallbackLoc,
          label,
          ...drawn,
        })
      );
    });
  }

  const place = (b) => ({
    left: `${b.x * 100}%`,
    top: `${b.y * 100}%`,
    width: `${b.width * 100}%`,
    height: `${b.height * 100}%`,
  });

  if (!containers) return <p>{status || "Loading containers…"}</p>;

  // Detail view for an open container
  if (container) {
    const insideItems = items.filter((i) =>
      i.item_locations?.some((l) => l.container_id === container.id)
    );
    const insideIds = new Set(insideItems.map((i) => i.id));

    return (
      <div className="panel-card rooms">
        <div className="room-toolbar">
          <button type="button" className="secondary-button" onClick={() => { setSelectedId(null); setMarking(null); }}>
            <ArrowLeft size={15} /> All containers
          </button>
          <div className="room-actions">
            <button type="button" className="text-button" onClick={renameContainer}>Rename</button>
            <button type="button" className="text-button danger-text" onClick={() => deleteContainer(container)}>
              <Trash2 size={14} /> Delete
            </button>
          </div>
        </div>

        <h2 style={{ marginTop: 16 }}>{container.name}</h2>

        <div className="form-two" style={{ alignItems: "end", marginBottom: 16 }}>
          <label style={{ margin: 0 }}>
            Stored on shelf / location
            <select
              value={container.storage_location_id || ""}
              onChange={(e) => setShelf(e.target.value)}
            >
              <option value="">Not assigned to a shelf</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.rooms?.name ? `${loc.rooms.name}: ` : ""}{loc.name}
                </option>
              ))}
            </select>
          </label>
          {container.storage_location_id && (
            <button
              type="button"
              className="locate-button"
              style={{ justifyContent: "center", padding: "10px 14px" }}
              onClick={() => onLocate(container.storage_location_id)}
            >
              <MapPin size={15} /> Show shelf location
            </button>
          )}
        </div>

        {status && <p className="form-error" role="status">{status}</p>}

        <h3>Inside photos</h3>
        {container.location_photos.length === 0 ? (
          <p className="subheading">No photos inside this container yet.</p>
        ) : (
          <div className="gallery-grid" style={{ marginTop: 10 }}>
            {container.location_photos.map((photo, i) => (
              <figure key={photo.id}>
                <div
                  className={`stage ${marking === photo.id ? "marking" : ""}`}
                  {...(marking === photo.id
                    ? {
                        onPointerDown: down,
                        onPointerMove: move,
                        onPointerUp: () => up(photo),
                        onPointerCancel: () => { start.current = null; setBox(null); },
                      }
                    : {})}
                >
                  <img src={photo.url} alt={`${container.name}, photo ${i + 1}`} draggable="false" />
                  {(photo.photo_hotspots || []).map((spot) => (
                    <button
                      key={spot.id}
                      type="button"
                      className="hotspot selected"
                      style={place(spot)}
                      onClick={() => {
                        const match = items.find((it) => it.name.toLowerCase().includes(spot.label.toLowerCase()));
                        if (match) onOpenItem(match);
                      }}
                    >
                      <span>{spot.label}</span>
                    </button>
                  ))}
                  {marking === photo.id && box && <div className="hotspot selected" style={place(box)} />}
                </div>
                <figcaption>
                  <span>{i + 1} of {container.location_photos.length}</span>
                  <button type="button" onClick={() => setMarking(marking === photo.id ? null : photo.id)}>
                    {marking === photo.id ? "Cancel label" : "Label what's inside"}
                  </button>
                  <button type="button" onClick={() => removePhoto(photo)}>Remove</button>
                </figcaption>
                <input
                  className="caption-input"
                  defaultValue={photo.caption || ""}
                  placeholder="Add caption (e.g. Top tray, bottom compartment)…"
                  onBlur={(e) => {
                    if (e.target.value !== (photo.caption || "")) saveCaption(photo, e.target.value.trim());
                  }}
                />
              </figure>
            ))}
          </div>
        )}
        {marking && <p>Drag across the photo to draw a box and label an item inside.</p>}
        <label className="secondary-button photo-add">
          Add inside-the-box photos
          <input type="file" accept="image/*" multiple hidden onChange={addPhotos} />
        </label>

        <h3 style={{ marginTop: 22 }}>Items in this container ({insideItems.length})</h3>
        {insideItems.length === 0 ? (
          <p className="subheading">Check items below to put them inside {container.name}.</p>
        ) : (
          <div className="chips">
            {insideItems.map((it) => (
              <button key={it.id} type="button" className="on" onClick={() => onOpenItem(it)}>
                {it.name}
              </button>
            ))}
          </div>
        )}

        <fieldset style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 12, marginTop: 12 }}>
          <legend>Add / remove equipment</legend>
          <div style={{ maxHeight: 240, overflowY: "auto", display: "grid", gap: 6 }}>
            {items.map((it) => (
              <label key={it.id} style={{ display: "flex", alignItems: "center", gap: 8, margin: 0, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={insideIds.has(it.id)}
                  onChange={(e) => toggleItemInContainer(it, e.target.checked)}
                />
                <span>{it.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    );
  }

  // List view of all containers
  return (
    <div className="panel-card">
      <div className="section-heading" style={{ marginTop: 0 }}>
        <div>
          <h2>Storage containers</h2>
          <p>{containers.length} total boxes, go-boxes, or totes. Click one to open it.</p>
        </div>
        <button className="secondary-button" onClick={addContainer}>
          <Plus size={16} /> New container
        </button>
      </div>

      {status && <p className="form-error" role="status">{status}</p>}

      {containers.length === 0 ? (
        <p className="subheading">No containers added yet. Create one like &ldquo;Go Box&rdquo; or &ldquo;Cable Tote&rdquo;.</p>
      ) : (
        <div className="item-list">
          {containers.map((c) => {
            const count = items.filter((i) => i.item_locations?.some((l) => l.container_id === c.id)).length;
            const shelfLabel = c.storage_locations
              ? `${c.storage_locations.rooms?.name ? `${c.storage_locations.rooms.name}: ` : ""}${c.storage_locations.name}`
              : "No shelf assigned";
            return (
              <div key={c.id} className="item-row">
                <button type="button" className="item-row-main" onClick={() => setSelectedId(c.id)}>
                  <div className="item-main">
                    <strong>{c.name}</strong>
                    <span>{count} items · {c.location_photos?.length || 0} photos · {shelfLabel}</span>
                  </div>
                </button>
                {c.storage_location_id && (
                  <button type="button" className="locate-button" onClick={() => onLocate(c.storage_location_id)}>
                    <MapPin size={14} /> Locate shelf
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
