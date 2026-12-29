"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Edit2, Grid2X2, MapPin, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { BUCKET, check } from "../lib/photos";

export default function ItemViewer({ item, onClose, onEdit, onShow }) {
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState("swipe");
  const [status, setStatus] = useState("");
  const galleryRef = useRef(null);

  useEffect(() => {
    let active = true;
    async function load() {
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
        if (active) {
          setPhotos(rows.map((r, i) => ({ ...r, url: links[i]?.signedUrl })));
        }
      } catch (e) {
        if (active) setStatus(`Could not load photos: ${e.message}`);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [item.id]);

  const scrollGallery = (dir) => {
    const el = galleryRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth, behavior: "smooth" });
  };

  const specEntries = Object.entries(item.specifications || {}).filter(([k]) => k !== "_needs");
  const itemNeeds = Array.isArray(item.specifications?._needs)
    ? item.specifications._needs
    : [];
  const locations = (item.item_locations || []).filter(
    (l) => l.storage_locations?.name || l.containers?.name
  );

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="modal editor viewer-modal">
        <div className="modal-header">
          <div>
            <p className="eyebrow">{item.category}</p>
            <h2>{item.name}</h2>
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        {loading ? (
          <p className="subheading">Loading photos…</p>
        ) : status ? (
          <p className="form-error" role="alert">{status}</p>
        ) : photos.length === 0 ? (
          <p className="subheading">No photos yet for this item.</p>
        ) : (
          <>
            {photos.length > 1 && (
              <div className="gallery-nav">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setViewMode(viewMode === "gallery" ? "swipe" : "gallery")}
                >
                  <Grid2X2 size={15} />{" "}
                  {viewMode === "gallery" ? "Swipe view" : `Gallery (${photos.length})`}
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
              className={viewMode === "gallery" ? "item-photo-grid" : "gallery"}
              ref={galleryRef}
            >
              {photos.map((photo, i) => (
                <figure key={photo.id}>
                  <img src={photo.url} alt={photo.caption || `${item.name}, photo ${i + 1}`} />
                  <figcaption className="photo-controls">
                    <span>{i + 1} of {photos.length}</span>
                    {photo.is_primary && <span className="badge-main">Main</span>}
                  </figcaption>
                  {photo.caption && <p className="photo-caption-text">{photo.caption}</p>}
                </figure>
              ))}
            </div>
          </>
        )}

        <div className="viewer-details">
          <div className="viewer-status-row">
            <span className={`status-pill ${item.condition === "Not working" ? "broken" : "working"}`}>
              {item.condition === "Not working" ? "Not working" : "Working"}
            </span>
            {itemNeeds.map((need) => (
              <span key={need} className="need-pill">Needs: {need}</span>
            ))}
          </div>

          {(item.manufacturer || item.model || item.serial_number || item.quantity > 1) && (
            <div className="viewer-meta">
              {item.manufacturer && <span><strong>Make:</strong> {item.manufacturer}</span>}
              {item.model && <span><strong>Model:</strong> {item.model}</span>}
              {item.serial_number && <span><strong>Serial:</strong> {item.serial_number}</span>}
              {item.quantity > 1 && <span><strong>Qty:</strong> {item.quantity}</span>}
            </div>
          )}

          {item.notes && <p className="viewer-notes">{item.notes}</p>}

          {specEntries.length > 0 && (
            <div className="viewer-specs">
              <strong>Specifications</strong>
              <ul>
                {specEntries.map(([k, v]) => (
                  <li key={k}><span>{k}:</span> {String(v)}</li>
                ))}
              </ul>
            </div>
          )}

          {locations.length > 0 && (
            <div className="viewer-locations">
              <strong>Stored in</strong>
              <div className="chips" style={{ margin: "8px 0 0" }}>
                {locations.map((loc) => {
                  const box = loc.containers?.name;
                  const shelf = loc.storage_locations?.name;
                  const label = box && shelf ? `${box} (on ${shelf})` : box || shelf;
                  return (
                    <button
                      key={`${loc.storage_location_id || "none"}-${loc.container_id || "none"}`}
                      type="button"
                      className="locate-button"
                      onClick={() => loc.storage_location_id && onShow(loc.storage_location_id)}
                    >
                      <MapPin size={14} /> {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="modal-actions split-actions">
          <button type="button" className="secondary-button" onClick={onClose}>Close</button>
          <button type="button" className="primary-button" onClick={() => onEdit(item)}>
            <Edit2 size={15} /> Edit item
          </button>
        </div>
      </div>
    </div>
  );
}
