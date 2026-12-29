"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { supabase } from "../lib/supabase";
import { BUCKET, check, uploadPhoto } from "../lib/photos";

const STARTERS = ["Basement workstation", "3D printer room"];

export default function Rooms({ items, focus, onOpenItem, onChange }) {
  const [rooms, setRooms] = useState(null);
  const [roomId, setRoomId] = useState(null);
  const [areaId, setAreaId] = useState(focus || null);
  const [viewMode, setViewMode] = useState(focus ? "all" : "swipe");
  const [marking, setMarking] = useState(null);
  const [box, setBox] = useState(null);
  const [status, setStatus] = useState("");
  const start = useRef(null);
  const galleryRef = useRef(null);

  const load = useCallback(async () => {
    const data = check(
      await supabase
        .from("rooms")
        .select("*, storage_locations(id, name), location_photos(*, photo_hotspots(*))")
        .order("created_at")
    );
    const paths = data.flatMap((r) => r.location_photos.map((p) => p.storage_path));
    const links = paths.length
      ? check(await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600))
      : [];
    const urls = Object.fromEntries(links.map((link, i) => [paths[i], link.signedUrl]));
    data.forEach((r) => {
      r.location_photos.sort((a, b) => a.created_at.localeCompare(b.created_at));
      r.location_photos.forEach((p) => { p.url = urls[p.storage_path]; });
    });
    setRooms(data);
  }, []);

  useEffect(() => { load().catch((e) => setStatus(e.message)); }, [load]);

  const room =
    rooms?.find((r) => r.id === roomId) ||
    rooms?.find((r) => r.storage_locations.some((a) => a.id === focus)) ||
    rooms?.[0];
  const area = room?.storage_locations.find((a) => a.id === areaId);

  async function run(work) {
    setStatus("Working…");
    try { await work(); setStatus(""); } catch (e) { setStatus(`Something went wrong: ${e.message}`); }
    await load().catch(() => {});
    onChange();
  }

  const addRooms = (names) =>
    run(async () => check(await supabase.from("rooms").insert(names.map((name) => ({ name })))));

  function newRoom() {
    const name = window.prompt("Room name")?.trim();
    if (name) addRooms([name]);
  }

  function renameRoom() {
    const name = window.prompt("Rename room", room.name)?.trim();
    if (!name || name === room.name) return;
    run(async () => check(await supabase.from("rooms").update({ name }).eq("id", room.id)));
  }

  function deleteRoom() {
    if (!window.confirm(`Delete "${room.name}" and all its photos and marked areas? Items stay in your catalog.`)) return;
    run(async () => {
      const paths = room.location_photos.map((p) => p.storage_path);
      if (paths.length) check(await supabase.storage.from(BUCKET).remove(paths));
      check(await supabase.from("rooms").delete().eq("id", room.id));
      setRoomId(null);
      setAreaId(null);
    });
  }

  function addPhotos(event) {
    const files = [...event.target.files];
    event.target.value = "";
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
    if (!window.confirm("Remove this photo and the boxes drawn on it?")) return;
    run(async () => {
      check(await supabase.storage.from(BUCKET).remove([photo.storage_path]));
      check(await supabase.from("location_photos").delete().eq("id", photo.id));
    });
  }

  function removeArea() {
    if (!window.confirm(`Delete the area "${area.name}"? Items stay in your catalog.`)) return;
    run(async () => {
      check(await supabase.from("item_locations").delete().eq("storage_location_id", area.id));
      check(await supabase.from("storage_locations").delete().eq("id", area.id));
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
    const name =
      area?.name && window.confirm(`Is this box for "${area.name}"?`)
        ? area.name
        : window.prompt("Name this area (for example: Top shelf)")?.trim();
    if (!name) return;
    setMarking(null);
    run(async () => {
      const existing = room.storage_locations.find((a) => a.name.toLowerCase() === name.toLowerCase());
      const location =
        existing ||
        check(await supabase.from("storage_locations").insert({ room_id: room.id, name }).select("id").single());
      check(
        await supabase.from("photo_hotspots").insert({
          location_photo_id: photo.id,
          storage_location_id: location.id,
          label: name,
          ...drawn,
        })
      );
      setAreaId(location.id);
    });
  }

  const place = (b) => ({
    left: `${b.x * 100}%`,
    top: `${b.y * 100}%`,
    width: `${b.width * 100}%`,
    height: `${b.height * 100}%`,
  });

  if (!rooms) return <p>{status || "Loading rooms…"}</p>;
  if (!room) return <button className="primary-button" onClick={() => addRooms(STARTERS)}>Add my two rooms</button>;

  const here = items.filter((i) => i.item_locations?.some((l) => l.storage_location_id === area?.id));

  // When "All views" is active, put photos with the selected area first (or show all room photos).
  const matchingPhotos = area
    ? room.location_photos.filter((p) => p.photo_hotspots.some((s) => s.storage_location_id === area.id))
    : [];
  const photosToShow =
    viewMode === "all"
      ? matchingPhotos.length > 0
        ? matchingPhotos
        : room.location_photos
      : room.location_photos;

  return (
    <div className="rooms">
      <div className="room-toolbar">
        <div className="chips">
          {rooms.map((r) => (
            <button
              key={r.id}
              className={r.id === room.id ? "on" : ""}
              onClick={() => { setRoomId(r.id); setAreaId(null); setMarking(null); setViewMode("swipe"); }}
            >
              {r.name}
            </button>
          ))}
          <button onClick={newRoom}>+ Room</button>
        </div>
        <div className="room-actions">
          <button type="button" className="text-button" onClick={renameRoom}>Rename</button>
          <button type="button" className="text-button danger-text" onClick={deleteRoom}>Delete room</button>
        </div>
      </div>

      {status && <p className="form-error" role="status">{status}</p>}

      {room.location_photos.length > 1 && (
        <div className="gallery-nav">
          <button
            type="button"
            className="secondary-button"
            onClick={() => setViewMode(viewMode === "all" ? "swipe" : "all")}
          >
            {viewMode === "all" ? "Switch to swipe view" : "Show all photos on one page"}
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

      <div className={viewMode === "all" ? "gallery-grid" : "gallery"} key={`${room.id}-${viewMode}`} ref={galleryRef}>
        {photosToShow.map((photo, i) => (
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
              {photo.photo_hotspots.map((spot) => (
                <button
                  key={spot.id}
                  className={`hotspot ${spot.storage_location_id === area?.id ? "selected" : ""}`}
                  style={place(spot)}
                  onClick={() => setAreaId(spot.storage_location_id)}
                >
                  <span>{spot.label}</span>
                </button>
              ))}
              {marking === photo.id && box && <div className="hotspot selected" style={place(box)} />}
            </div>
            <figcaption>
              <span>{i + 1} of {photosToShow.length}</span>
              <button onClick={() => setMarking(marking === photo.id ? null : photo.id)}>
                {marking === photo.id ? "Cancel marking" : "Mark an area"}
              </button>
              <button onClick={() => removePhoto(photo)}>Remove</button>
            </figcaption>
            <input
              className="caption-input"
              defaultValue={photo.caption || ""}
              placeholder="Add caption (e.g. North wall shelving)…"
              onBlur={(e) => {
                if (e.target.value !== (photo.caption || "")) saveCaption(photo, e.target.value.trim());
              }}
            />
          </figure>
        ))}
      </div>

      {marking && <p>Drag across the photo to draw a box around an area.</p>}
      <label className="secondary-button photo-add">
        Add room photos
        <input type="file" accept="image/*" multiple hidden onChange={addPhotos} />
      </label>

      {area && (
        <section className="area-panel">
          <h2>{area.name}</h2>
          {here.length === 0 && <p>Nothing here yet. Open an item and tick this area under “Stored in”.</p>}
          {here.map((item) => (
            <button key={item.id} className="secondary-button photo-add" onClick={() => onOpenItem(item)}>
              {item.name}
            </button>
          ))}
          <button className="text-button danger-text" onClick={removeArea}>Delete this area</button>
        </section>
      )}
    </div>
  );
}
