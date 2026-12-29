"use client";

import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { BUCKET, check } from "../lib/photos";

export default function LocationPicker({ selectedIds = [], onToggle }) {
  const [rooms, setRooms] = useState(null);
  const [roomId, setRoomId] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const data = check(
          await supabase
            .from("rooms")
            .select("*, location_photos(*, photo_hotspots(*))")
            .order("created_at")
        );
        const paths = data.flatMap((r) => (r.location_photos || []).map((p) => p.storage_path));
        const links = paths.length
          ? check(await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600))
          : [];
        const urls = Object.fromEntries(links.map((l, i) => [paths[i], l.signedUrl]));

        data.forEach((r) => {
          r.location_photos = (r.location_photos || []).sort((a, b) => a.created_at.localeCompare(b.created_at));
          r.location_photos.forEach((p) => { p.url = urls[p.storage_path]; });
        });

        if (active) {
          setRooms(data);
          setRoomId(data[0]?.id || null);
        }
      } catch (e) {
        if (active) setError(e.message);
      }
    }
    load();
    return () => { active = false; };
  }, []);

  if (error) return <p className="form-error">{error}</p>;
  if (!rooms) return <p className="subheading">Loading room photos…</p>;
  if (!rooms.length) return <p className="subheading">No rooms yet. Add one in Storage Explorer first.</p>;

  const room = rooms.find((r) => r.id === roomId) || rooms[0];
  const selectedSet = new Set(selectedIds);

  const place = (b) => ({
    left: `${b.x * 100}%`,
    top: `${b.y * 100}%`,
    width: `${b.width * 100}%`,
    height: `${b.height * 100}%`,
  });

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="chips" style={{ margin: 0 }}>
        {rooms.map((r) => (
          <button
            key={r.id}
            type="button"
            className={r.id === room.id ? "on" : ""}
            onClick={() => setRoomId(r.id)}
          >
            {r.name}
          </button>
        ))}
      </div>

      {room.location_photos.length === 0 ? (
        <p className="subheading">No photos in {room.name} yet.</p>
      ) : (
        <div className="gallery">
          {room.location_photos.map((photo, i) => (
            <figure key={photo.id}>
              <div className="stage">
                <img src={photo.url} alt={`${room.name}, photo ${i + 1}`} draggable="false" />
                {(photo.photo_hotspots || []).map((spot) => {
                  const isOn = selectedSet.has(spot.storage_location_id);
                  return (
                    <button
                      key={spot.id}
                      type="button"
                      title={spot.label}
                      aria-label={spot.label}
                      className={`hotspot ${isOn ? "selected" : ""}`}
                      style={place(spot)}
                      onClick={() => onToggle(spot.storage_location_id, spot.label)}
                    />
                  );
                })}
              </div>
              {photo.caption && <figcaption><span>{photo.caption}</span></figcaption>}
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
