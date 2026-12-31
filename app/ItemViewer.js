"use client";

import { useEffect, useState } from "react";
import { Edit2, MapPin, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { BUCKET, check } from "../lib/photos";

export default function ItemViewer({ item, onClose, onEdit, onShow }) {
  const [photos, setPhotos] = useState([]);
  const [activePhoto, setActivePhoto] = useState(0);

  const needs = Array.isArray(item.specifications?._needs)
    ? item.specifications._needs
    : [];
  const value = item.specifications?._value || "";
  const soldInfo = item.specifications?._sold?.sold ? item.specifications._sold : null;
  const specs = Object.entries(item.specifications || {}).filter(
    ([k]) => k !== "_needs" && k !== "_value" && k !== "_sold"
  );

  useEffect(() => {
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
        if (!rows.length) return setPhotos([]);
        const links = check(
          await supabase.storage
            .from(BUCKET)
            .createSignedUrls(
              rows.map((r) => r.storage_path),
              3600
            )
        );
        setPhotos(rows.map((r, i) => ({ ...r, url: links[i]?.signedUrl })));
      } catch (e) {
        console.error("Could not load photos:", e);
      }
    }
    loadPhotos();
  }, [item.id]);

  const currentPhoto = photos[activePhoto];

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal viewer">
        <div className="modal-header">
          <div>
            <p className="eyebrow">{item.category}</p>
            <h2>{item.name}</h2>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button
              type="button"
              className="secondary-button"
              onClick={() => onEdit(item)}
            >
              <Edit2 size={15} /> Edit
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Close"
              onClick={onClose}
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {photos.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <div className="viewer-photo-stage">
              <img
                src={currentPhoto?.url}
                alt={currentPhoto?.caption || item.name}
                style={{
                  width: "100%",
                  maxHeight: 320,
                  objectFit: "contain",
                  borderRadius: 10,
                  background: "#f3f4f6",
                }}
              />
              {currentPhoto?.caption && (
                <p className="subheading" style={{ marginTop: 6, textAlign: "center" }}>
                  {currentPhoto.caption}
                </p>
              )}
            </div>
            {photos.length > 1 && (
              <div style={{ display: "flex", gap: 8, marginTop: 8, overflowX: "auto" }}>
                {photos.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActivePhoto(idx)}
                    style={{
                      padding: 0,
                      border: idx === activePhoto ? "2px solid #2563eb" : "1px solid #e5e7eb",
                      borderRadius: 6,
                      overflow: "hidden",
                      cursor: "pointer",
                      background: "none",
                      flexShrink: 0,
                    }}
                  >
                    <img
                      src={p.url}
                      alt=""
                      style={{ width: 56, height: 56, objectFit: "cover", display: "block" }}
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
          <span
            className={`status-pill ${
              soldInfo
                ? "sold"
                : item.condition === "Not working"
                ? "broken"
                : "working"
            }`}
          >
            {soldInfo
              ? "Sold"
              : item.condition === "Not working"
              ? "Not working"
              : "Working"}
          </span>
          {soldInfo && (soldInfo.price || soldInfo.channel) && (
            <span style={{ fontSize: 14, color: "var(--muted, #4b5563)" }}>
              {[
                soldInfo.price && `Sold for ${soldInfo.price}`,
                soldInfo.channel && `via ${soldInfo.channel}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "8px 18px",
            marginBottom: 14,
            fontSize: 15,
          }}
        >
          {item.manufacturer && (
            <span>
              <strong>Make:</strong> {item.manufacturer}
            </span>
          )}
          {item.model && (
            <span>
              <strong>Model:</strong> {item.model}
            </span>
          )}
          {item.serial_number && (
            <span>
              <strong>Serial:</strong> {item.serial_number}
            </span>
          )}
          {value && (
            <span>
              <strong>Value:</strong> {value}
            </span>
          )}
          {item.quantity > 1 && (
            <span>
              <strong>Qty:</strong> {item.quantity}
            </span>
          )}
        </div>

        {needs.length > 0 && (
          <div style={{ marginBottom: 14 }}>
            <strong>Needs:</strong> {needs.join(", ")}
          </div>
        )}

        {(item.notes || item.description) && (
          <p style={{ whiteSpace: "pre-wrap", marginBottom: 16 }}>
            {item.notes || item.description}
          </p>
        )}

        {specs.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <h3 style={{ marginBottom: 6 }}>Specifications</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {specs.map(([k, v]) => (
                <li key={k}>
                  <strong>{k}:</strong> {String(v)}
                </li>
              ))}
            </ul>
          </div>
        )}

        {!soldInfo && (
          <div>
            <h3 style={{ marginBottom: 6 }}>Stored in</h3>
            {item.item_locations?.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {item.item_locations.map((loc, idx) => {
                  const container = loc.containers?.name;
                  const shelf = loc.storage_locations?.name;
                  const label =
                    container && shelf
                      ? `${container} (on ${shelf})`
                      : container || shelf || "Assigned location";
                  return (
                    <div
                      key={idx}
                      style={{ display: "flex", alignItems: "center", gap: 10 }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <MapPin size={15} /> {label}
                      </span>
                      {loc.storage_location_id && onShow && (
                        <button
                          type="button"
                          className="locate-button"
                          onClick={() => onShow(loc.storage_location_id)}
                        >
                          <MapPin size={14} /> Locate
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="subheading">Location not assigned</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
