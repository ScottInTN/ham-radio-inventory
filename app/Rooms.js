"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Boxes, ChevronLeft, ChevronRight, Grid2X2, Plus, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabase";
import { BUCKET, check, uploadPhoto } from "../lib/photos";

export default function Rooms({ items, focus, onOpenItem, onOpenContainer, onChange }) {
  const [rooms, setRooms] = useState(null);
  const [roomId, setRoomId] = useState(null);
  const [areaId, setAreaId] = useState(focus || null);
  const [marking, setMarking] = useState(null);
  const [box, setBox] = useState(null);
  const [viewMode, setViewMode] = useState("swipe");
  const [status, setStatus] = useState("");
  const start = useRef(null);
  const galleryRef = useRef(null);

  const load = useCallback(async () => {
    const data = check(
      await supabase
        .from("rooms")
        .select("*, storage_locations(id, name, containers(id, name)), location_photos(*, photo_hotspots(*))")
        .order("created_at")
    );

    const paths = data.flatMap((r) => (r.location_photos || []).map((p) => p.storage_path));
    const links = paths.length
      ? check(await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600))
      : [];
    const urls = Object.fromEntries(links.map((link, i) => [paths[i], link.signedUrl]));

    data.forEach((r) => {
      r.location_photos = (r.location_photos || []).sort((a, b) => a.created_at.localeCompare(b.created_at));
      r.location_photos.forEach((p) => { p.url = urls[p.storage_path]; });
      r.storage_locations = (r.storage_locations || []).sort((a, b) => a.name.localeCompare(b.name));
    });

    setRooms(data);

    if (focus) {
      const owner = data.find((r) => r.storage_locations?.some((a) => a.id === focus));
      if (owner) {
        setRoomId(owner.id);
        setAreaId(focus);
        return;
      }
    }
    setRoomId((prev) => (data.some((r) => r.id === prev) ? prev : data[0]?.id || null));
  }, [focus]);

  useEffect(() => { load().catch((e) => setStatus(e.message)); }, [load]);

  const room = rooms?.find((r) => r.id === roomId) || null;
  const area = room?.storage_locations?.find((a) => a.id === areaId) || null;
  const here = area
    ? items.filter((i) => i.item_locations?.some((l) => l.storage_location_id === area.id))
    : [];

  async function run(work) {
    setStatus("Working…");
    try { await work(); setStatus(""); } catch (e) { setStatus(`Something went wrong: ${e.message}`); }
    await load().catch(() => {});
    onChange();
  }

  function addRoom() {
    const name = window.prompt("Room name (e.g. Garage, Basement workstation, Office)")?.trim();
    if (!name) return;
    run(async () => {
      const created = check(await supabase.from("rooms").insert({ name }).select("id").single());
      setRoomId(created.id);
      setAreaId(null);
    });
  }

  function renameRoom() {
    const name = window.prompt("Rename room", room.name)?.trim();
    if (!name || name === room.name) return;
    run(async () => check(await supabase.from("rooms").update({ name }).eq("id", room.id)));
  }

  function removeRoom() {
    if (!window.confirm(`Delete "${room.name}" and all its photos and areas? Items stay in your catalog.`)) return;
    run(async () => {
      const paths = (room.location_photos || []).map((p) => p.storage_path);
      if (paths.length) check(await supabase.storage.from(BUCKET).remove(paths));
      check(await supabase.from("rooms").delete().eq("id", room.id));
      setRoomId(null);
      setAreaId(null);
    });
  }

  function addPhotos(event) {
    const files = [...event.target.files];
    event.target.value = "";
    if (!files.length) return;
    run(async () => {
      for (const file of files) {
        const path = await uploadPhoto(`rooms/${room.id}`, file);
        check(await supabase.from("location_photos").insert({ room_id: room.id, storage_path: path }));
      }
    });
  }

  const saveCaption = (photo, caption) =>
    run(async () => check(await supabase.from("location_photos").update({ caption }).eq("id", photo.id)));

  function removePhoto(photo) {
    if (!window.confirm("Remove this photo and all areas drawn on it?")) return;
    run(async () => {
      check(await supabase.storage.from(BUCKET).remove([photo.storage_path]));
      check(await supabase.from("location_photos").delete().eq("id", photo.id));
    });
  }

  function renameArea() {
    if (!area) return;
    const name = window.prompt("Rename shelf / area", area.name)?.trim();
    if (!name || name === area.name) return;
    run(async () => {
      check(await supabase.from("storage_locations").update({ name }).eq("id", area.id));
      check(await supabase.from("photo_hotspots").update({ label: name }).eq("storage_location_id", area.id));
    });
  }

  function removeArea() {
    if (!area) return;
    if (!window.confirm(`Delete just the "${area.name}" area? The photo and other areas will stay, and items here will be set to no location.`)) return;
    run(async () => {
      // Unassign any containers sitting on this shelf
      check(
        await supabase
          .from("containers")
          .update({ storage_location_id: null })
          .eq("storage_location_id", area.id)
      );
      // Items directly on this shelf (not in a container) -> revert to no location set
      check(
        await supabase
          .from("item_locations")
          .delete()
          .eq("storage_location_id", area.id)
          .is("container_id", null)
      );
      // Items inside a container that was on this shelf -> keep their container, clear the deleted shelf
      check(
        await supabase
          .from("item_locations")
          .update({ storage_location_id: null })
          .eq("storage_location_id", area.id)
          .not("container_id", "is", null)
      );
      // Remove only the hotspot box(es) for this specific area
      check(
        await supabase
          .from("photo_hotspots")
          .delete()
          .eq("storage_location_id", area.id)
      );
      // Remove only this storage_location row
      check(
        await supabase
          .from("storage_locations")
          .delete()
          .eq("id", area.id)
      );
      setAreaId(null);
    });
  }

  const scrollGallery = (dir) => {
    const el = galleryRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth, behavior: "smooth" });
  };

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
    const label = window.prompt("Name this shelf or area (e.g. Top shelf, Left drawer)")?.trim();
    if (!label) return;
    setMarking(null);
    run(async () => {
      const target = check(
        await supabase
          .from("storage_locations")
          .insert({ room_id: room.id, name: label })
          .select("id, name")
          .single()
      );
      check(
        await supabase.from("photo_hotspots").insert({
          location_photo_id: photo.id,
          storage_location_id: target.id,
          label,
          ...drawn,
        })
      );
      setAreaId(target.id);
    });
  }

  const place = (b) => ({
    left: `${b.x * 100}%`,
    top: `${b.y * 100}%`,
    width: `${b.width * 100}%`,
    height: `${b.height * 100}%`,
  });

  if (!rooms) return <p>{status || "Loading rooms…"}</p>;

  return (
    <div className="panel-card rooms">
      <div className="room-toolbar">
        <div className="chips" style={{ margin: 0 }}>
          {rooms.map((r) => (
            <button
              key={r.id}
              type="button"
              className={r.id === roomId ? "on" : ""}
              onClick={() => { setRoomId(r.id); setAreaId(null); setMarking(null); }}
            >
              {r.name}
            </button>
          ))}
        </div>
        <button type="button" className="secondary-button" onClick={addRoom}>
          <Plus size={16} /> Add room
        </button>
      </div>

      {status && <p className="form-error" role="status">{status}</p>}

      {!room ? (
        <p className="subheading" style={{ marginTop: 14 }}>
          No rooms yet. Add a room (like &ldquo;Garage&rdquo; or &ldquo;Basement&rdquo;) to start uploading photos.
        </p>
      ) : (
        <>
          <div className="room-toolbar" style={{ marginTop: 14 }}>
            <h2 style={{ margin: 0 }}>{room.name}</h2>
            <div className="room-actions">
              <button type="button" className="text-button" onClick={renameRoom}>Rename room</button>
              <button type="button" className="text-button danger-text" onClick={removeRoom}>
                <Trash2 size={14} /> Delete room
              </button>
            </div>
          </div>

          {room.location_photos.length === 0 ? (
            <p className="subheading">No photos for this room yet.</p>
          ) : (
            <>
              {room.location_photos.length > 1 && (
                <div className="gallery-nav">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setViewMode(viewMode === "gallery" ? "swipe" : "gallery")}
                  >
                    <Grid2X2 size={15} />{" "}
                    {viewMode === "gallery" ? "Swipe view" : `Gallery (${room.location_photos.length})`}
                  </button>
                  {viewMode === "swipe" && (
                    <>
                      <button type="button" className="secondary-button" onClick={() => scrollGallery(-1)}>
                        <ChevronLeft size={16} /> Prev
                      </button>
                      <button type="button" className="secondary-button" onClick={() => scrollGallery(1)}>
                        Next <ChevronRight size={16} />
                      </button>
                    </>
                  )}
                </div>
              )}

              <div
                className={viewMode === "gallery" ? "gallery-grid" : "gallery"}
                ref={galleryRef}
              >
                {room.location_photos.map((photo, i) => (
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
                      <img src={photo.url} alt={`${room.name}, photo ${i + 1}`} draggable="false" />
                      {(photo.photo_hotspots || []).map((spot) => (
                        <button
                          key={spot.id}
                          type="button"
                          title={spot.label}
                          aria-label={spot.label}
                          className={`hotspot ${spot.storage_location_id === areaId ? "selected" : ""}`}
                          style={place(spot)}
                          onClick={() => setAreaId(spot.storage_location_id)}
                        />
                      ))}
                      {marking === photo.id && box && <div className="hotspot selected" style={place(box)} />}
                    </div>
                    <figcaption>
                      <span>{i + 1} of {room.location_photos.length}</span>
                      <button type="button" onClick={() => setMarking(marking === photo.id ? null : photo.id)}>
                        {marking === photo.id ? "Cancel" : "Mark area"}
                      </button>
                      <button type="button" onClick={() => removePhoto(photo)}>Remove photo</button>
                    </figcaption>
                    <input
                      className="caption-input"
                      defaultValue={photo.caption || ""}
                      placeholder="Add caption (e.g. North wall shelves)…"
                      onBlur={(e) => {
                        if (e.target.value !== (photo.caption || "")) saveCaption(photo, e.target.value.trim());
                      }}
                    />
                  </figure>
                ))}
              </div>
            </>
          )}

          {marking && <p>Drag across the photo to draw a box around a shelf or area.</p>}
          <label className="secondary-button photo-add">
            Add room photos
            <input type="file" accept="image/*" multiple hidden onChange={addPhotos} />
          </label>

          {area && (
            <section className="area-panel">
              <div className="room-toolbar" style={{ marginBottom: 8 }}>
                <h2 style={{ margin: 0 }}>{area.name}</h2>
                <div className="room-actions">
                  <button type="button" className="text-button" onClick={renameArea}>
                    Rename area
                  </button>
                  <button type="button" className="text-button danger-text" onClick={removeArea}>
                    <Trash2 size={14} /> Delete area
                  </button>
                </div>
              </div>

              {area.containers?.length > 0 && (
                <>
                  <p style={{ margin: "8px 0 6px", fontWeight: 600 }}>Containers on this shelf</p>
                  <div className="chips" style={{ marginTop: 0 }}>
                    {area.containers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="on"
                        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                        onClick={() => onOpenContainer(c.id)}
                      >
                        <Boxes size={14} /> {c.name}
                      </button>
                    ))}
                  </div>
                </>
              )}

              {here.length === 0 && !area.containers?.length && (
                <p>Nothing here yet. Open an item and tap this box on the photo to assign it here.</p>
              )}

              {here.map((item) => {
                const boxName = item.item_locations?.find(
                  (l) => l.storage_location_id === area.id && l.containers?.name
                )?.containers?.name;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="secondary-button photo-add"
                    onClick={() => onOpenItem(item)}
                  >
                    {item.name} {boxName ? `— in ${boxName}` : ""}
                  </button>
                );
              })}
            </section>
          )}
        </>
      )}
    </div>
  );
}
