"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import AuthGate from "./AuthGate";
import Containers from "./Containers";
import ItemEditor from "./ItemEditor";
import ItemViewer from "./ItemViewer";
import PackingLists from "./PackingLists";
import Rooms from "./Rooms";
import TodoList from "./TodoList";
import { supabase } from "../lib/supabase";
import {
  Archive, BadgeDollarSign, Boxes, Camera, CheckSquare, ChevronDown, ChevronRight,
  Grid2X2, LayoutDashboard, ListTodo, MapPin, Plus, RadioTower, Search,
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
  { label: "Packing Lists", icon: CheckSquare },
  { label: "Sold", icon: BadgeDollarSign },
  { label: "To Do", icon: ListTodo },
];

const toItem = (row) => ({ ...row, category: row.categories?.name || "Other", notes: row.description });
const getNeeds = (item) =>
  Array.isArray(item.specifications?._needs) ? item.specifications._needs : [];
const isSold = (item) => Boolean(item.specifications?._sold?.sold);

const parseCurrency = (rawValue) => {
  const raw = String(rawValue ?? "").replace(/[$,\s]/g, "");
  const num = parseFloat(raw);
  return Number.isFinite(num) ? num : 0;
};

const parseValue = (item) => parseCurrency(item.specifications?._value);
const parseSoldPrice = (item) => parseCurrency(item.specifications?._sold?.price);

const formatCurrency = (amount) =>
  amount.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });

const formatLocation = (loc) => {
  const container = loc.containers?.name;
  const shelf = loc.storage_locations?.name;
  if (container && shelf) return `${container} (on ${shelf})`;
  if (container) return container;
  if (shelf) return shelf;
  return "";
};

const columns =
  "*, categories(name), item_photos(storage_path, is_primary), item_locations(storage_location_id, container_id, storage_locations(name), containers(name))";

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
  const thumbsRef = useRef({});
  const [focus, setFocus] = useState(null);
  const [openContainerId, setOpenContainerId] = useState(null);
  const [roomCount, setRoomCount] = useState(0);
  const [containerCount, setContainerCount] = useState(0);

  async function loadItems() {
    const { data, error } = await supabase.from("items").select(columns).order("created_at", { ascending: false });
    if (error) return setError(`Could not load equipment: ${error.message}`);
    setItems(data.map(toItem));
    supabase.from("rooms").select("id", { count: "exact", head: true }).then(({ count }) => setRoomCount(count || 0));
    supabase.from("containers").select("id", { count: "exact", head: true }).then(({ count }) => setContainerCount(count || 0));

    const paths = data.flatMap((row) => row.item_photos.filter((p) => p.is_primary).map((p) => p.storage_path));
    if (!paths.length) {
      thumbsRef.current = {};
      return setThumbs({});
    }

    // Only request signed URLs for primary photos not already cached in memory
    const missingPaths = paths.filter((p) => !thumbsRef.current[p]);
    if (!missingPaths.length) return;

    const links = await supabase.storage
      .from("inventory-photos")
      .createSignedUrls(missingPaths, 86400); // 24 hours
    if (links.data) {
      const additions = Object.fromEntries(
        links.data.map((link, i) => [missingPaths[i], link.signedUrl])
      );
      thumbsRef.current = { ...thumbsRef.current, ...additions };
      setThumbs({ ...thumbsRef.current });
    }
  }

  useEffect(() => { loadItems(); }, []);

  const activeItems = useMemo(() => items.filter((item) => !isSold(item)), [items]);
  const soldItems = useMemo(() => items.filter((item) => isSold(item)), [items]);
  const totalSoldRevenue = useMemo(
    () => soldItems.reduce((sum, item) => sum + parseSoldPrice(item), 0),
    [soldItems]
  );

  const thumbFor = (item) => thumbs[item.item_photos?.find((p) => p.is_primary)?.storage_path];
  const photoCount = activeItems.reduce((total, item) => total + (item.item_photos?.length || 0), 0);

  const allNeeds = useMemo(() => {
    const counts = {};
    activeItems.forEach((item) => {
      getNeeds(item).forEach((n) => {
        const key = n.trim();
        if (key) counts[key] = (counts[key] || 0) + 1;
      });
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [activeItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeItems.filter((item) => {
      const itemNeeds = getNeeds(item);
      if (statusFilter === "working" && item.condition === "Not working") return false;
      if (statusFilter === "broken" && item.condition !== "Not working") return false;
      if (statusFilter === "needs" && itemNeeds.length === 0) return false;
      if (needFilter && !itemNeeds.some((n) => n.toLowerCase() === needFilter.toLowerCase())) {
        return false;
      }
      if (!q) return true;
      const locs = (item.item_locations || []).map(formatLocation).join(" ");
      const specsText = Object.entries(item.specifications || {})
        .filter(([k]) => k !== "_needs" && k !== "_sold")
        .map(([k, v]) => `${k} ${v}`)
        .join(" ");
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
        specsText,
      ].some((value) => (value || "").toLowerCase().includes(q));
    });
  }, [activeItems, search, statusFilter, needFilter]);

  const groupedByNeed = useMemo(() => {
    if (statusFilter !== "needs" || needFilter) return [];
    const groups = {};
    filteredItems.forEach((item) => {
      getNeeds(item).forEach((raw) => {
        const key = raw.trim();
        if (!key) return;
        if (!groups[key]) groups[key] = [];
        groups[key].push(item);
      });
    });
    return Object.entries(groups).sort((a, b) => b[1].length - a[1].length);
  }, [filteredItems, statusFilter, needFilter]);

  const filteredTotalValue = useMemo(
    () => filteredItems.reduce((sum, item) => sum + parseValue(item), 0),
    [filteredItems]
  );

  const valueByCategory = (category) =>
    activeItems
      .filter((item) => item.category === category)
      .reduce((sum, item) => sum + parseValue(item), 0);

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

  const locate = (locationId) => {
    setFocus(locationId);
    setActiveNav("Storage Explorer");
  };

  const openContainer = (containerId) => {
    setOpenContainerId(containerId);
    setActiveNav("Containers");
  };

  const totalByCategory = (category) => activeItems.filter((item) => item.category === category).length;

  const renderItemRow = (item) => {
    const firstLoc = item.item_locations?.[0]?.storage_location_id;
    const itemNeeds = getNeeds(item);
    const soldInfo = item.specifications?._sold?.sold ? item.specifications._sold : null;
    const isUnlocated =
      !soldInfo &&
      !item.item_locations?.some((l) => l.storage_location_id || l.container_id);

    return (
      <div
        className={`item-row ${isUnlocated ? "unlocated" : ""}`}
        key={item.id}
      >
        <button type="button" className="item-row-main" onClick={() => setViewing(item)}>
          <div className="item-placeholder">
            {thumbFor(item) ? <img src={thumbFor(item)} alt="" /> : <RadioTower size={22} />}
          </div>
          <div className="item-main">
            <strong>
              {item.name}
              {!soldInfo && (
                <>
                  {" "}
                  <span
                    className={`status-pill ${
                      item.condition === "Not working" ? "broken" : "working"
                    }`}
                  >
                    {item.condition === "Not working" ? "Not working" : "Working"}
                  </span>
                </>
              )}
            </strong>
            <span>
              {soldInfo ? (
                [
                  item.manufacturer,
                  item.model,
                  soldInfo.price && `Sold for ${soldInfo.price}`,
                  soldInfo.channel && `via ${soldInfo.channel}`,
                ]
                  .filter(Boolean)
                  .join(" · ")
              ) : (
                <>
                  {item.manufacturer} {item.model}
                  {itemNeeds.length > 0 && ` · Needs: ${itemNeeds.join(", ")}`}
                </>
              )}
            </span>
          </div>
          <span className="item-category">{item.category}</span>
          {!soldInfo && (
            <span className="item-location">
              <MapPin size={14} />{" "}
              {item.item_locations?.map(formatLocation).filter(Boolean).join(", ") ||
                "Location not assigned"}
            </span>
          )}
        </button>
        {!soldInfo && firstLoc && (
          <button type="button" className="locate-button" onClick={() => locate(firstLoc)}>
            <MapPin size={14} /> Locate
          </button>
        )}
      </div>
    );
  };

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
              onClick={() => {
                if (label === "Containers") setOpenContainerId(null);
                if (label === "Dashboard") {
                  setStatusFilter("all");
                  setNeedFilter("");
                }
                setActiveNav(label);
              }}
            >
              <Icon size={18} />
              <span>{label}</span>
              {label === "Equipment" && <span className="nav-count">{activeItems.length}</span>}
              {label === "Containers" && <span className="nav-count">{containerCount}</span>}
              {label === "Sold" && soldItems.length > 0 && (
                <span className="nav-count">{soldItems.length}</span>
              )}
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
                  ? "Open a container to see inside photos, label what's in it, and locate its shelf."
                  : activeNav === "Packing Lists"
                  ? "Build reusable checklists, highlight priority gear, and locate items to pack."
                  : activeNav === "Sold"
                  ? "Keep a history of equipment you've sold, what it went for, and how it sold."
                  : activeNav === "To Do"
                  ? "Keep a running list of projects and ideas you want to work on."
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
            <Rooms
              key={focus || "all"}
              items={activeItems}
              focus={focus}
              onOpenItem={setViewing}
              onOpenContainer={openContainer}
              onChange={loadItems}
            />
          ) : activeNav === "Containers" ? (
            <Containers
              key={openContainerId || "list"}
              initialContainerId={openContainerId}
              items={activeItems}
              onOpenItem={setViewing}
              onLocate={locate}
              onChange={loadItems}
            />
          ) : activeNav === "Packing Lists" ? (
            <PackingLists
              items={activeItems}
              onOpenItem={setViewing}
              onLocate={locate}
            />
          ) : activeNav === "Sold" ? (
            <>
              <div className="section-heading recent-heading" style={{ marginTop: 0 }}>
                <div>
                  <h2>Sold equipment</h2>
                  <p>
                    {soldItems.length} {soldItems.length === 1 ? "item" : "items"} sold
                    {totalSoldRevenue > 0 && ` · Total sold: ${formatCurrency(totalSoldRevenue)}`}
                  </p>
                </div>
              </div>

              {soldItems.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-illustration"><BadgeDollarSign size={31} /></div>
                  <h3>No sold items yet</h3>
                  <p>Edit any item and check &ldquo;Mark as sold&rdquo; to move it here with the sale price and how it was sold.</p>
                </div>
              ) : (
                <div className="item-list">
                  {soldItems.map(renderItemRow)}
                </div>
              )}
            </>
          ) : activeNav === "To Do" ? (
            <TodoList />
          ) : activeNav === "Settings" ? (
            <div className="panel-card">
              <h2>Workspace details</h2>
              <p className="subheading">Connected to Supabase Auth, Postgres, and private photo storage.</p>
              <div className="stats-grid" style={{ marginTop: 18 }}>
                <div className="stat-card"><div className="stat-icon blue-bg"><RadioTower size={20} /></div><div><span>Items</span><strong>{activeItems.length}</strong></div></div>
                <div className="stat-card"><div className="stat-icon green-bg"><MapPin size={20} /></div><div><span>Rooms</span><strong>{roomCount}</strong></div></div>
                <div className="stat-card"><div className="stat-icon orange-bg"><Camera size={20} /></div><div><span>Photos</span><strong>{photoCount}</strong></div></div>
                <div className="stat-card"><div className="stat-icon violet-bg"><Boxes size={20} /></div><div><span>Containers</span><strong>{containerCount}</strong></div></div>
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
                  placeholder="Search equipment, model, serial, specs, needs, notes, container, or location..."
                />
                {search && <button className="clear-search" onClick={() => setSearch("")}><X size={17} /></button>}
                <span className="search-shortcut">SEARCH</span>
              </div>

              {activeNav === "Equipment" && (
                <>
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
                        className={statusFilter === tab.id ? "on" : ""}
                        onClick={() => {
                          setStatusFilter(tab.id);
                          setNeedFilter("");
                        }}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {statusFilter === "needs" && allNeeds.length > 0 && (
                    <div className="chips" style={{ margin: "0 0 12px" }}>
                      <button
                        type="button"
                        className={!needFilter ? "on" : ""}
                        onClick={() => setNeedFilter("")}
                      >
                        All needed parts ({allNeeds.length})
                      </button>
                      {allNeeds.map(([label, count]) => (
                        <button
                          key={label}
                          type="button"
                          className={needFilter === label ? "on" : ""}
                          onClick={() =>
                            setNeedFilter(needFilter === label ? "" : label)
                          }
                        >
                          {label} ({count})
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              {activeNav === "Dashboard" && (
                <>
                  <div className="stats-grid">
                    <div className="stat-card"><div className="stat-icon blue-bg"><RadioTower size={20} /></div><div><span>Total equipment</span><strong>{activeItems.length}</strong><small>Items cataloged</small></div></div>
                    <div className="stat-card"><div className="stat-icon green-bg"><MapPin size={20} /></div><div><span>Storage spaces</span><strong>{roomCount}</strong><small>Rooms and areas</small></div></div>
                    <div className="stat-card"><div className="stat-icon orange-bg"><Camera size={20} /></div><div><span>Photos</span><strong>{photoCount}</strong><small>Equipment and storage</small></div></div>
                    <div className="stat-card"><div className="stat-icon violet-bg"><Archive size={20} /></div><div><span>Unlocated items</span><strong>{activeItems.filter((i) => !i.item_locations?.some((l) => l.storage_location_id || l.container_id)).length}</strong><small>Need a storage location</small></div></div>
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
                        <span className="category-card-count">
                          {totalByCategory(name)} items
                          {valueByCategory(name) > 0 && ` · ${formatCurrency(valueByCategory(name))}`}
                        </span>
                        <ChevronRight size={16} className="card-chevron" />
                      </button>
                    ))}
                  </div>
                </>
              )}

              {(activeNav === "Equipment" || search) && (
                <>
                  <div className="section-heading recent-heading">
                    <div>
                      <h2>
                        {search || statusFilter !== "all" || needFilter
                          ? "Filtered results"
                          : "All equipment"}
                      </h2>
                      <p>
                        {search || statusFilter !== "all" || needFilter
                          ? `${filteredItems.length} matching items`
                          : "Click an item to view photos, or tap Locate to highlight it."}
                        {filteredTotalValue > 0 && ` · Total value: ${formatCurrency(filteredTotalValue)}`}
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
                  ) : statusFilter === "needs" && !needFilter ? (
                    <div style={{ display: "grid", gap: 22 }}>
                      {groupedByNeed.map(([part, groupItems]) => (
                        <section key={part}>
                          <div className="section-heading" style={{ marginBottom: 8 }}>
                            <div>
                              <h3 style={{ margin: 0 }}>{part}</h3>
                              <p>{groupItems.length} {groupItems.length === 1 ? "item" : "items"}</p>
                            </div>
                          </div>
                          <div className="item-list">
                            {groupItems.map(renderItemRow)}
                          </div>
                        </section>
                      ))}
                    </div>
                  ) : (
                    <div className="item-list">
                      {filteredItems.map(renderItemRow)}
                    </div>
                  )}
                </>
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
          allItems={items}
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
