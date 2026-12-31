"use client";

import { useEffect, useState } from "react";
import { Check, Edit2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabase";

export default function TodoList() {
  const [todos, setTodos] = useState([]);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [filter, setFilter] = useState("open");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  async function loadTodos() {
    const { data, error } = await supabase
      .from("todos")
      .select("*")
      .order("done", { ascending: true })
      .order("created_at", { ascending: false });
    if (error) return setError(`Could not load ideas: ${error.message}`);
    setTodos(data || []);
  }

  useEffect(() => {
    loadTodos();
  }, []);

  async function addTodo(e) {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setError("");
    const { data, error } = await supabase
      .from("todos")
      .insert({ title: title.trim(), notes: notes.trim(), done: false })
      .select()
      .single();
    setSaving(false);
    if (error) return setError(`Could not save: ${error.message}`);
    setTodos((cur) => [data, ...cur]);
    setTitle("");
    setNotes("");
  }

  function startEdit(todo) {
    setEditingId(todo.id);
    setEditTitle(todo.title || "");
    setEditNotes(todo.notes || "");
    setError("");
  }

  function cancelEdit() {
    setEditingId(null);
    setEditTitle("");
    setEditNotes("");
  }

  async function saveEdit(e, id) {
    e.preventDefault();
    if (!editTitle.trim() || savingEdit) return;
    setSavingEdit(true);
    setError("");
    const { error } = await supabase
      .from("todos")
      .update({ title: editTitle.trim(), notes: editNotes.trim() })
      .eq("id", id);
    setSavingEdit(false);
    if (error) return setError(`Could not update: ${error.message}`);
    setTodos((cur) =>
      cur.map((t) =>
        t.id === id
          ? { ...t, title: editTitle.trim(), notes: editNotes.trim() }
          : t
      )
    );
    cancelEdit();
  }

  async function toggleDone(todo) {
    const { error } = await supabase
      .from("todos")
      .update({ done: !todo.done })
      .eq("id", todo.id);
    if (error) return setError(error.message);
    setTodos((cur) =>
      cur.map((t) => (t.id === todo.id ? { ...t, done: !t.done } : t))
    );
  }

  async function removeTodo(todo) {
    if (!window.confirm(`Delete "${todo.title}"?`)) return;
    const { error } = await supabase.from("todos").delete().eq("id", todo.id);
    if (error) return setError(error.message);
    setTodos((cur) => cur.filter((t) => t.id !== todo.id));
  }

  const visible = todos.filter((t) => {
    if (filter === "open") return !t.done;
    if (filter === "done") return t.done;
    return true;
  });

  const openCount = todos.filter((t) => !t.done).length;
  const doneCount = todos.filter((t) => t.done).length;

  return (
    <div>
      <form
        onSubmit={addTodo}
        className="panel-card"
        style={{ marginBottom: 18, display: "grid", gap: 10 }}
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New idea or project (e.g. Build a 2m tape measure Yagi)..."
          required
        />
        <textarea
          rows="2"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional notes, parts needed, links..."
        />
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="submit" className="primary-button" disabled={saving}>
            <Plus size={16} /> {saving ? "Saving…" : "Add idea"}
          </button>
        </div>
      </form>

      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="chips" style={{ marginBottom: 14 }}>
        <button
          type="button"
          className={filter === "open" ? "on" : ""}
          onClick={() => setFilter("open")}
        >
          To do ({openCount})
        </button>
        <button
          type="button"
          className={filter === "done" ? "on" : ""}
          onClick={() => setFilter("done")}
        >
          Done ({doneCount})
        </button>
        <button
          type="button"
          className={filter === "all" ? "on" : ""}
          onClick={() => setFilter("all")}
        >
          All ({todos.length})
        </button>
      </div>

      {visible.length === 0 ? (
        <div className="empty-state">
          <h3>
            {filter === "done"
              ? "Nothing completed yet"
              : "No ideas on the list yet"}
          </h3>
          <p>Jot down something you want to build or work on above.</p>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
            gap: 14,
          }}
        >
          {visible.map((todo) =>
            editingId === todo.id ? (
              <form
                key={todo.id}
                onSubmit={(e) => saveEdit(e, todo.id)}
                className="panel-card"
                style={{ display: "grid", gap: 8 }}
              >
                <input
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  required
                  autoFocus
                  placeholder="Idea title"
                />
                <textarea
                  rows="3"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Notes, parts needed, links..."
                />
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={cancelEdit}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="primary-button"
                    disabled={savingEdit}
                  >
                    {savingEdit ? "Saving…" : "Save"}
                  </button>
                </div>
              </form>
            ) : (
              <div
                key={todo.id}
                className="panel-card"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  opacity: todo.done ? 0.65 : 1,
                }}
              >
                <strong
                  style={{
                    fontSize: 16,
                    textDecoration: todo.done ? "line-through" : "none",
                  }}
                >
                  {todo.title}
                </strong>
                {todo.notes && (
                  <p
                    style={{
                      margin: 0,
                      fontSize: 14,
                      whiteSpace: "pre-wrap",
                      color: "var(--muted, #4b5563)",
                    }}
                  >
                    {todo.notes}
                  </p>
                )}
                <div
                  style={{
                    marginTop: "auto",
                    paddingTop: 10,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => toggleDone(todo)}
                  >
                    {todo.done ? (
                      <>
                        <RotateCcw size={14} /> Reopen
                      </>
                    ) : (
                      <>
                        <Check size={14} /> Mark done
                      </>
                    )}
                  </button>
                  <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Edit"
                      onClick={() => startEdit(todo)}
                    >
                      <Edit2 size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-button danger-text"
                      aria-label="Delete"
                      onClick={() => removeTodo(todo)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
