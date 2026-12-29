"use client";

import { useEffect, useMemo, useState } from "react";
import AuthGate from "./AuthGate";
import ItemEditor from "./ItemEditor";
import ItemViewer from "./ItemViewer";
import Rooms from "./Rooms";
import { supabase } from "../lib/supabase";
import {
  Archive, Boxes, Camera, ChevronDown, ChevronRight,
  Grid2X2, LayoutDashboard, MapPin, Plus, RadioTower, Search,
  Settings, SlidersHorizontal, Wrench, X,
} from "lucide-react";

const categories = [
  { name: "Ham Radios", icon: RadioTower, color: "blue", count: 0 },
  { name: "CB Radios", icon: RadioTower, color: "violet", count: 0 },
  { name: "Accessories", icon: Wrench, color: "orange", count: 0 },
  { name: "3D Printing", icon: Boxes, color: "green", count: 0 },
  { name: "Electronics", icon: Grid2X2, color: "teal", count: 0 },
  { name: "Test Equipment", icon: SlidersHorizontal, color: "amber", count: 0 },
  { name: "Tools", icon: Wrench, color: "rose", count: 0 },
  { name: "Other", icon: Archive, color: "gray", count: 0 },
];

const navigation = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "Equipment", icon: RadioTower },
  { label: "Storage Explorer", icon: MapPin },
  { label: "Containers", icon: Boxes },
];

const toItem = (row) => ({ ...row, category: row.categories?.name || "Other", notes: row.description });
const getNeeds = (item) =>
  Array.isArray(item.specifications?._needs) ? item.specifications._needs : [];

const columns =
  "*, categories(name), item_photos(storage_path, is_primary), item_locations(storage_location_id, storage_locations(name))";

export default function Home() {
  return (
    <AuthGate>
      <Inventory />
    </AuthGate>
  );
}

function Inventory() {
  const [activeNav, setActiveNav] = useState("Dashboard");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [needFilter, setNeedFilter] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ name: "", category: "Ham Radios", manufacturer: "", model: "", notes: "" });

  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [viewing, setViewing] = useState(null);
  const [editing, setEditing] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const [focus, setFocus] = useState(null);
  const [roomCount, setRoomCount] = useState(0);
  const [containers, setContainers] = useState([]);

  async function loadItems() {
    const { data, error } = await supabase.from("items").select(columns).order("created_at", { ascending: false });
    if (error) return setError(`Could not load equipment: ${error.message}`);
    setItems(data.map(toItem));
    supabase.from("rooms").select("id", { count: "exact", head: true }).then(({ count }) => setRoomCount(count || 0));
    supabase.from("containers").select("*, storage_locations(name)").order("created_at").then(({ data }) => setContainers(data || []));
    const paths = data.flatMap((row) => row.item_photos.filter((p) => p.is_primary).map((p) => p.storage_path));
    if (!paths.length) return setThumbs({});
    const links = await supabase.storage.from("inventory-photos").createSignedUrls(paths, 3600);
    if (links.data) setThumbs(Object.fromEntries(links.data.map((link, i) => [paths[i], link.signedUrl])));
  }

  useEffect(() => { loadItems(); }, []);

  const thumbFor = (item) => thumbs[item.item_photos?.find((p) => p.is_primary)?.storage_path];
  const photoCount = items.reduce((total, item) => total + (item.item_photos?.length || 0), 0);

  const allNeeds = useMemo(() => {
    const counts = {};
    items.forEach((item) => {
      getNeeds(item).forEach((n) => {
        const key = n.trim();
        if (key) counts[key] = (counts[key] || 0) + 1;
      });
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const itemNeeds = getNeeds(item);
      if (statusFilter === "working" && item.condition === "Not working") return false;
      if (statusFilter === "broken" && item.condition !== "Not working") return false;
      if (statusFilter === "needs" && itemNeeds.length === 0) return false;
      if (needFilter && !itemNeeds.some((n) => n.toLowerCase() === needFilter.toLowerCase())) {
        return false;
      }
      if (!q) return true;
      const locs = (item.item_locations || []).map((l) => l.storage_locations?.name || "").join(" ");
      return [
        item.name,
        item.category,
        item.manufacturer,
        item.model,
        item.serial_number,
        item.notes,
        item.condition,
        locs,
        itemNeeds.join(" "),
      ].some((value) => (value || "").toLowerCase().includes(q));
    });
  }, [items, search, statusFilter, needFilter]);

  async function addItem(event) {
    event.preventDefault();
    if (!form.name.trim() || saving) return;
    setSaving(true);
    setError("");
    const category = await supabase.from("categories").select("id").eq("name", form.category).maybeSingle();
    const result = category.error
      ? category
      : await supabase
          .from("items")
          .insert({
            name: form.name.trim(),
            category_id: category.data?.id ?? null,
            manufacturer: form.manufacturer.trim(),
            model: form.model.trim(),
            description: form.notes.trim(),
            condition: "Working",
          })
          .select(columns)
          .single();
    setSaving(false);
    if (result.error) return setError(`Could not save: ${result.error.message}`);
    setItems((current) => [toItem(result.data), ...current]);
    setForm({ name: "", category: "Ham Radios", manufacturer: "", model: "", notes: "" });
    setShowAdd(false);
    setActiveNav("Equipment");
    setEditing(toItem(result.data));
  }

  async function addContainer() {
    const name = window.prompt("Container / bin name (e.g. Black Tote #3)")?.trim();
    if (!name) return;
    const { error } = await supabase.from("containers").insert({ name });
    if (error) return setError(`Could not create container: ${error.message}`);
    loadItems();
  }

  async function deleteContainer(id) {
    if (!window.confirm("Delete this container?")) return;
    await supabase.from("containers").delete().eq("id", id);
    loadItems();
  }

  const locate = (locationId) => {
    setFocus(locationId);
    setActiveNav("Storage Explorer");
  };

  const totalByCategory = (category) => items.filter((item) => item.category === category).length;

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><RadioTower size={23} /></div>
          <div><strong>Radio Inventory</strong><span>Collection manager</span></div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {navigation.map(({ label, icon: Icon }) => (
            <button
              key={label}
              className={`nav-item ${activeNav === label ? "active" : ""}`}
              onClick={() => setActiveNav(label)}
            >
              <Icon size={18} />
              <span>{label}</span>
              {label === "Equipment" && <span className="nav-count">{items.length}</span>}
            </button>
          ))}
        </nav>
        <div className="nav-label category-label">CATEGORIES</div>
        <div className="category-nav">
          {categories.map(({ name, icon: Icon, color }) => (
            <button
              key={name}
              className="category-link"
              onClick={() => { setActiveNav("Equipment"); setSearch(name); }}
            >
              <span className={`category-dot ${color}`}><Icon size={14} /></span>
              <span>{name}</span>
              <span className="category-count">{totalByCategory(name)}</span>
            </button>
          ))}
        </div>
        <div className="sidebar-bottom">
          <button
            className={`nav-item ${activeNav === "Settings" ? "active" : ""}`}
            onClick={() => setActiveNav("Settings")}
          >
            <Settings size={18} /><span>Settings</span>
          </button>
          <div className="profile">
            <div className="avatar">D</div>
            <div><strong>Dad&apos;s Collection</strong><span>Personal inventory</span></div>
            <ChevronDown size={15} className="muted-icon" />
          </div>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb">Workspace <ChevronRight size={14} /> <strong>{activeNav}</strong></div>
          <div className="top-actions">
            <span className="sync-status"><span className="status-dot" /> Signed in</span>
            <button className="text-button" onClick={() => supabase.auth.signOut()}>Sign out</button>
            <div className="avatar small">D</div>
          </div>
        </header>

        <div className="page-content">
          <div className="welcome-row">
            <div>
              <p className="eyebrow">YOUR COLLECTION</p>
              <h1>{activeNav === "Dashboard" ? "Good to see you." : activeNav}</h1>
              <p className="subheading">
                {activeNav === "Dashboard"
                  ? "Keep track of your equipment and always know where to find it."
                  : activeNav === "Storage Explorer"
                  ? "Swipe through room photos and tap or draw areas to locate gear."
                  : activeNav === "Containers"
                  ? "Track totes, bins, and storage boxes across your spaces."
                  : activeNav === "Settings"
                  ? "Account and workspace overview."
                  : "Browse, search, filter by parts needed, and locate items."}
              </p>
            </div>
            <button className="primary-button" onClick={() => setShowAdd(true)}>
              <Plus size={18} /> Add equipment
            </button>
          </div>

          {error && !showAdd && <p className="form-error" role="alert">{error}</p>}

          {activeNav === "Storage Explorer" ? (
            <Rooms key={focus || "all"} items={items} focus={focus} onOpenItem={setViewing} onChange={loadItems} />
          ) : activeNav === "Containers" ? (
            <div className="panel-card">
              <div className="section-heading" style={{ marginTop: 0 }}>
                <div><h2>Storage containers</h2><p>{containers.length} total bins or totes</p></div>
                <button className="secondary-button" onClick={addContainer}><Plus size={16} /> New container</button>
              </div>
              {containers.length === 0 ? (
                <p className="subheading">No containers added yet.</p>
              ) : (
                <div className="item-list">
                  {containers.map((c) => (
                    <div key={c.id} className="item-row">
                      <div className="item-placeholder"><Boxes size={20} /></div>
                      <div className="item-main">
                        <strong>{c.name}</strong>
                        <span>{c.storage_locations?.name || "Unassigned location"}</span>
                      </div>
                      <button className="text-button danger-text" onClick={() => deleteContainer(c.id)}>Delete</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : activeNav === "Settings" ? (
            <div className="panel-card">
              <h2>Workspace details</h2>
              <p className="subheading">Connected to Supabase Auth, Postgres, and private photo storage.</p>
              <div className="stats-grid" style={{ marginTop: 18 }}>
                <div className="stat-card"><div className="stat-icon blue-bg"><RadioTower size={20} /></div><div><span>Items</span><strong>{items.length}</strong></div></div>
                <div className="stat-card"><div className="stat-icon green-bg"><MapPin size={20} /></div><div><span>Rooms</span><strong>{roomCount}</strong></div></div>
                <div className="stat-card"><div className="stat-icon orange-bg"><Camera size={20} /></div><div><span>Photos</span><strong>{photoCount}</strong></div></div>
                <div className="stat-card"><div className="stat-icon violet-bg"><Boxes size={20} /></div><div><span>Containers</span><strong>{containers.length}</strong></div></div>
              </div>
              <div style={{ marginTop: 22 }}>
                <button className="secondary-button" onClick={() => supabase.auth.signOut()}>Sign out</button>
              </div>
            </div>
          ) : (
            <>
              <div className="search-panel">
                <Search size={20} />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search equipment, model, serial, needs, notes, or location..."
                />
                {search && <button className="clear-search" onClick={() => setSearch("")}><X size={17} /></button>}
                <span className="search-shortcut">SEARCH</span>
              </div>

              <div className="chips" style={{ margin: "12px 0" }}>
                {[
                  { id: "all", label: "All" },
                  { id: "working", label: "Working" },
                  { id: "broken", label: "Not working" },
                  { id: "needs", label: "Needs parts" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={statusFilter === tab.id && !needFilter ? "on" : ""}
                    onClick={() => { setStatusFilter(tab.id); setNeedFilter(""); }}
                  >
                    {tab.label}
                  </button>
                ))}
                {allNeeds.map(([label, count]) => (
                  <button
                    key={label}
                    type="button"
                    className={needFilter === label ? "on" : ""}
                    onClick={() => {
                      setNeedFilter(needFilter === label ? "" : label);
                      setStatusFilter("all");
                    }}
                  >
                    Needs: {label} ({count})
                  </button>
                ))}
              </div>

              {activeNav === "Dashboard" && (
                <>
                  <div className="stats-grid">
                    <div className="stat-card"><div className="stat-icon blue-bg"><RadioTower size={20} /></div><div><span>Total equipment</span><strong>{items.length}</strong><small>Items cataloged</small></div></div>
                    <div className="stat-card"><div className="stat-icon green-bg"><MapPin size={20} /></div><div><span>Storage spaces</span><strong>{roomCount}</strong><small>Rooms and areas</small></div></div>
                    <div className="stat-card"><div className="stat-icon orange-bg"><Camera size={20} /></div><div><span>Photos</span><strong>{photoCount}</strong><small>Equipment and storage</small></div></div>
                    <div className="stat-card"><div className="stat-icon violet-bg"><Archive size={20} /></div><div><span>Unlocated items</span><strong>{items.filter((i) => !i.item_locations?.length).length}</strong><small>Need a storage location</small></div></div>
                  </div>

                  <div className="section-heading">
                    <div><h2>Browse categories</h2><p>Explore equipment by type.</p></div>
                    <button className="text-button" onClick={() => { setActiveNav("Equipment"); setSearch(""); }}>
                      View all equipment <ChevronRight size={16} />
                    </button>
                  </div>
                  <div className="category-grid">
                    {categories.map(({ name, icon: Icon, color }) => (
                      <button
                        className="category-card"
                        key={name}
                        onClick={() => { setActiveNav("Equipment"); setSearch(name); }}
                      >
                        <span className={`category-tile-icon ${color}`}><Icon size={21} /></span>
                        <span className="category-card-name">{name}</span>
                        <span className="category-card-count">{totalByCategory(name)} items</span>
                        <ChevronRight size={16} className="card-chevron" />
                      </button>
                    ))}
                  </div>
                </>
              )}

              <div className="section-heading recent-heading">
                <div>
                  <h2>
                    {search || statusFilter !== "all" || needFilter
                      ? "Filtered results"
                      : activeNav === "Equipment"
                      ? "All equipment"
                      : "Recently added"}
                  </h2>
                  <p>
                    {search || statusFilter !== "all" || needFilter
                      ? `${filteredItems.length} matching items`
                      : "Click an item to view photos, or tap Locate to highlight it."}
                  </p>
                </div>
              </div>

              {filteredItems.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-illustration"><RadioTower size={31} /></div>
                  <h3>{search || statusFilter !== "all" || needFilter ? "No matching equipment" : "Your collection starts here"}</h3>
                  <p>
                    {search || statusFilter !== "all" || needFilter
                      ? "Try clearing a filter or search term."
                      : "Add your first radio, accessory, or piece of equipment to begin building the catalog."}
                  </p>
                  <button className="secondary-button" onClick={() => setShowAdd(true)}>
                    <Plus size={17} /> Add your first item
                  </button>
                </div>
              ) : (
                <div className="item-list">
                  {filteredItems.map((item) => {
                    const firstLoc = item.item_locations?.[0]?.storage_location_id;
                    const itemNeeds = getNeeds(item);
                    return (
                      <div className="item-row" key={item.id}>
                        <button type="button" className="item-row-main" onClick={() => setViewing(item)}>
                          <div className="item-placeholder">
                            {thumbFor(item) ? <img src={thumbFor(item)} alt="" /> : <RadioTower size={22} />}
                          </div>
                          <div className="item-main">
                            <strong>
                              {item.name}{" "}
                              <span className={`status-pill ${item.condition === "Not working" ? "broken" : "working"}`}>
                                {item.condition === "Not working" ? "Not working" : "Working"}
                              </span>
                            </strong>
                            <span>
                              {item.manufacturer} {item.model}
                              {itemNeeds.length > 0 && ` · Needs: ${itemNeeds.join(", ")}`}
                            </span>
                          </div>
                          <span className="item-category">{item.category}</span>
                          <span className="item-location">
                            <MapPin size={14} />{" "}
                            {item.item_locations?.map((l) => l.storage_locations?.name).filter(Boolean).join(", ") ||
                              "Location not assigned"}
                          </span>
                        </button>
                        {firstLoc && (
                          <button type="button" className="locate-button" onClick={() => locate(firstLoc)}>
                            <MapPin size={14} /> Locate
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
          <footer>Ham Radio Inventory <span>·</span> Built to keep your collection connected.</footer>
        </div>
      </section>

      {viewing && (
        <ItemViewer
          key={viewing.id}
          item={viewing}
          onClose={() => setViewing(null)}
          onEdit={(item) => {
            setViewing(null);
            setEditing(item);
          }}
          onShow={(id) => {
            setViewing(null);
            locate(id);
          }}
        />
      )}

      {editing && (
        <ItemEditor
          key={editing.id}
          item={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={loadItems}
          onShow={(id) => {
            setEditing(null);
            locate(id);
          }}
        />
      )}

      {showAdd && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowAdd(false); }}>
          <form className="modal" onSubmit={addItem}>
            <div className="modal-header">
              <div><p className="eyebrow">NEW RECORD</p><h2>Add equipment</h2></div>
              <button type="button" className="icon-button" onClick={() => setShowAdd(false)}><X size={20} /></button>
            </div>
            <label>
              Item name <span>*</span>
              <input
                required
                autoFocus
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Yaesu FT-991A"
              />
            </label>
            <label>
              Category
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {categories.map((category) => <option key={category.name}>{category.name}</option>)}
              </select>
            </label>
            <div className="form-two">
              <label>
                Manufacturer
                <input
                  value={form.manufacturer}
                  onChange={(e) => setForm({ ...form, manufacturer: e.target.value })}
                  placeholder="Optional"
                />
              </label>
              <label>
                Model
                <input
                  value={form.model}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                  placeholder="Optional"
                />
              </label>
            </div>
            <label>
              Notes
              <textarea
                rows="3"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Condition, specifications, or other details..."
              />
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setShowAdd(false)}>Cancel</button>
              <button type="submit" className="primary-button" disabled={saving}>
                <Plus size={17} /> {saving ? "Saving…" : "Add equipment"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
