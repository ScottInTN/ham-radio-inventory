"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, MapPin, Plus, RotateCcw, Star, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabase";
import { check } from "../lib/photos";

export default function PackingLists({ items, onOpenItem, onLocate }) {
  const [lists, setLists] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [customText, setCustomText] = useState("");
  const [pickedItemId, setPickedItemId] = useState("");
  const [status, setStatus] = useState("");

  const load = useCallback(async () => {
    const rows = check(
      await supabase
        .from("packing_lists")
        .select("*, packing_list_items(*)")
        .order("created_at", { ascending: false })
    );
    rows.forEach((l) => {
      l.packing_list_items = (l.packing_list_items || []).sort(
        (a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)
      );
    });
    setLists(rows);
  }, []);

  useEffect(() => { load().catch((e) => setStatus(e.message)); }, [load]);

  const list = lists?.find((l) => l.id === selectedId) || null;

  async function run(work) {
    setStatus("Working…");
    try { await work(); setStatus(""); } catch (e) { setStatus(`Something went wrong: ${e.message}`); }
    await load().catch(() => {});
  }

  function createList() {
    const name = window.prompt("Packing list name (e.g. Field Day, POTA Trip, Weekend)")?.trim();
    if (!name) return;
    run(async () => {
      const created = check(await supabase.from("packing_lists").insert({ name }).select("id").single());
      setSelectedId(created.id);
    });
  }

  function duplicateList(source) {
    const name = window.prompt("Name for the copy", `${source.name} (Copy)`)?.trim();
    if (!name) return;
    run(async () => {
      const copy = check(
        await supabase.from("packing_lists").insert({ name, notes: source.notes }).select("id").single()
      );
      const rows = (source.packing_list_items || []).map((entry, idx) => ({
        packing_list_id: copy.id,
        item_id: entry.item_id,
        label: entry.label,
        packed: false,
        highlighted: entry.highlighted,
        sort_order: idx,
      }));
      if (rows.length) check(await supabase.from("packing_list_items").insert(rows));
      setSelectedId(copy.id);
    });
  }

  function deleteList(target) {
    if (!window.confirm(`Delete "${target.name}"?`)) return;
    run(async () => {
      check(await supabase.from("packing_lists").delete().eq("id", target.id));
      if (selectedId === target.id) setSelectedId(null);
    });
  }

  function addInventoryItem(e) {
    e.preventDefault();
    if (!pickedItemId) return;
    const item = items.find((i) => i.id === pickedItemId);
    if (!item) return;
    run(async () => {
      check(
        await supabase.from("packing_list_items").insert({
          packing_list_id: list.id,
          item_id: item.id,
          label: item.name,
          sort_order: list.packing_list_items.length,
        })
      );
      setPickedItemId("");
    });
  }

  function addCustomItem(e) {
    e.preventDefault();
    const label = customText.trim();
    if (!label) return;
    run(async () => {
      check(
        await supabase.from("packing_list_items").insert({
          packing_list_id: list.id,
          item_id: null,
          label,
          sort_order: list.packing_list_items.length,
        })
      );
      setCustomText("");
    });
  }

  const togglePacked = (entry) =>
    run(async () =>
      check(await supabase.from("packing_list_items").update({ packed: !entry.packed }).eq("id", entry.id))
    );

  const toggleHighlight = (entry) =>
    run(async () =>
      check(
        await supabase
          .from("packing_list_items")
          .update({ highlighted: !entry.highlighted })
          .eq("id", entry.id)
      )
    );

  const removeEntry = (entry) =>
    run(async () => check(await supabase.from("packing_list_items").delete().eq("id", entry.id)));

  const resetAllPacked = () => {
    if (!window.confirm("Uncheck all items so you can reuse this list?")) return;
    run(async () =>
      check(
        await supabase
          .from("packing_list_items")
          .update({ packed: false })
          .eq("packing_list_id", list.id)
      )
    );
  };

  if (!lists) return <p>{status || "Loading packing lists…"}</p>;

  if (list) {
    const entries = list.packing_list_items || [];
    const packedCount = entries.filter((e) => e.packed).length;

    return (
      <div className="panel-card">
        <div className="room-toolbar">
          <button type="button" className="secondary-button" onClick={() => setSelectedId(null)}>
            <ArrowLeft size={15} /> All packing lists
          </button>
          <div className="room-actions">
            <button type="button" className="text-button" onClick={resetAllPacked}>
              <RotateCcw size={14} /> Reset checks
            </button>
            <button type="button" className="text-button" onClick={() => duplicateList(list)}>
              Duplicate
            </button>
            <button type="button" className="text-button danger-text" onClick={() => deleteList(list)}>
              <Trash2 size={14} /> Delete
            </button>
          </div>
        </div>

        <h2 style={{ marginTop: 16 }}>{list.name}</h2>
        <p className="subheading">
          {packedCount} of {entries.length} packed · Star an item to highlight it.
        </p>

        {status && <p className="form-error" role="status">{status}</p>}

        <form onSubmit={addInventoryItem} className="pack-add-row">
          <select value={pickedItemId} onChange={(e) => setPickedItemId(e.target.value)}>
            <option value="">Add from inventory…</option>
            {items.map((it) => (
              <option key={it.id} value={it.id}>{it.name}</option>
            ))}
          </select>
          <button type="submit" className="secondary-button" disabled={!pickedItemId}>
            <Plus size={15} /> Add
          </button>
        </form>

        <form onSubmit={addCustomItem} className="pack-add-row">
          <input
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            placeholder="Or add a custom item (e.g. Snacks, Fold-up chair)…"
          />
          <button type="submit" className="secondary-button" disabled={!customText.trim()}>
            <Plus size={15} /> Add
          </button>
        </form>

        {entries.length === 0 ? (
          <p className="subheading" style={{ marginTop: 16 }}>No items in this list yet.</p>
        ) : (
          <div className="item-list" style={{ marginTop: 16 }}>
            {entries.map((entry) => {
              const inv = entry.item_id ? items.find((i) => i.id === entry.item_id) : null;
              const locId = inv?.item_locations?.[0]?.storage_location_id;
              return (
                <div
                  key={entry.id}
                  className={`item-row pack-row ${entry.highlighted ? "highlighted" : ""} ${entry.packed ? "packed" : ""}`}
                >
                  <label className="pack-check">
                    <input
                      type="checkbox"
                      checked={entry.packed}
                      onChange={() => togglePacked(entry)}
                    />
                    <span className="pack-label">{entry.label}</span>
                  </label>
                  <div className="pack-actions">
                    <button
                      type="button"
                      className={`icon-button ${entry.highlighted ? "star-on" : ""}`}
                      aria-label={entry.highlighted ? "Remove highlight" : "Highlight item"}
                      onClick={() => toggleHighlight(entry)}
                    >
                      <Star size={16} fill={entry.highlighted ? "currentColor" : "none"} />
                    </button>
                    {inv && (
                      <button type="button" className="text-button" onClick={() => onOpenItem(inv)}>
                        View
                      </button>
                    )}
                    {locId && (
                      <button type="button" className="locate-button" onClick={() => onLocate(locId)}>
                        <MapPin size={14} /> Locate
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-button danger-text"
                      aria-label="Remove from list"
                      onClick={() => removeEntry(entry)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="panel-card">
      <div className="section-heading" style={{ marginTop: 0 }}>
        <div>
          <h2>Packing lists</h2>
          <p>{lists.length} saved lists. Reuse any list by resetting checks or duplicating it.</p>
        </div>
        <button className="secondary-button" onClick={createList}>
          <Plus size={16} /> New packing list
        </button>
      </div>

      {status && <p className="form-error" role="status">{status}</p>}

      {lists.length === 0 ? (
        <p className="subheading">No packing lists yet. Create one like &ldquo;Field Day&rdquo; or &ldquo;Weekend Trip&rdquo;.</p>
      ) : (
        <div className="item-list">
          {lists.map((l) => {
            const total = l.packing_list_items?.length || 0;
            const packed = l.packing_list_items?.filter((e) => e.packed).length || 0;
            return (
              <div key={l.id} className="item-row">
                <button type="button" className="item-row-main" onClick={() => setSelectedId(l.id)}>
                  <div className="item-main">
                    <strong>{l.name}</strong>
                    <span>{packed} / {total} packed</span>
                  </div>
                </button>
                <button type="button" className="text-button" onClick={() => duplicateList(l)}>
                  Duplicate
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
