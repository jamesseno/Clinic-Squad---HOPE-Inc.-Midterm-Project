"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import SearchAutocomplete, { useDebouncedSearch } from "@/components/SearchAutocomplete";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import styles from "@/components/ModuleWorkspace.module.css";

interface Department { deptcode: string; deptname: string; is_deleted?: boolean; stamp?: string | null; }

export default function DepartmentsPage() {
  const router = useRouter();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedSearch(query.trim());
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [permissions, setPermissions] = useState<{ add: boolean; edit: boolean; delete: boolean; canViewDeleted: boolean; canRestore: boolean; showMetadata: boolean } | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ deptcode: "", deptname: "" });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const listRequest = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams();
      if (debouncedQuery) params.set("q", debouncedQuery);
      if (includeDeleted) params.set("includeDeleted", "true");
      const res = await fetch(`/api/departments?${params}`, { cache: "no-store", signal: controller.signal });
      const body = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) { if (res.status === 401) { router.replace("/"); return; } setError(body.error ?? "Could not load departments."); return; }
      setDepartments(body.departments ?? []);
      setPermissions(body.permissions ?? null);
    } catch { if (!controller.signal.aborted) setError("Could not reach the department service."); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }, [debouncedQuery, includeDeleted, router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => listRequest.current?.abort();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setSaving(true); setFormError(null); setNotice(null);
    try {
      const isEdit = editing !== null;
      const res = await fetch(isEdit ? `/api/departments/${encodeURIComponent(editing!)}` : "/api/departments", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isEdit ? { deptname: form.deptname } : form),
      });
      const body = await res.json();
      if (!res.ok) { setFormError(body.error ?? "Could not save."); return; }
      setFormOpen(false); setNotice(isEdit ? "Department updated." : "Department added.");
      await load();
    } catch { setFormError("Could not reach the service."); }
    finally { setSaving(false); }
  }

  async function changeStatus(dept: Department, restore: boolean) {
    if (!restore && !window.confirm(`Delete department ${dept.deptcode}?`)) return;
    setNotice(null); setError(null);
    try {
      const res = await fetch(`/api/departments/${encodeURIComponent(dept.deptcode)}`, { method: restore ? "POST" : "DELETE" });
      const body = await res.json();
      if (!res.ok) { setError(body.error ?? "Could not change status."); return; }
      setNotice(restore ? "Department restored." : "Department deleted.");
      await load();
    } catch { setError("Could not reach the service."); }
  }

  const page = (
    <div>
      <div className={styles.heading}>
        <h1>Departments</h1>
        {permissions?.add && <button className={styles.primary} type="button" onClick={() => { setEditing(null); setForm({ deptcode: "", deptname: "" }); setFormError(null); setFormOpen(true); }}>Add Department</button>}
      </div>
      <section className={styles.card} aria-label="Department records">
        {notice && <p className={styles.notice} role="status">{notice}</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.cardHeading}>
          <h2>Department records</h2>
        </div>
        <div className={styles.toolbar}>
          <SearchAutocomplete
            id="department-search"
            label="Search departments"
            fieldClassName={styles.field}
            inputClassName={styles.search}
            value={query}
            onValueChange={setQuery}
            placeholder="Code or name"
            loading={loading || query.trim() !== debouncedQuery}
            unavailable={Boolean(error)}
            serverFiltered
            suggestions={departments.map((department) => ({
              id: department.deptcode,
              value: department.deptcode,
              label: department.deptname || department.deptcode,
              detail: department.deptcode,
            }))}
          />
          {permissions?.canViewDeleted && (
            <label className={styles.checkLabel}>
              <input type="checkbox" checked={includeDeleted} onChange={(e) => setIncludeDeleted(e.target.checked)} />
              Show deleted
            </label>
          )}
        </div>
        {loading ? <p className={styles.empty} role="status">Loading departments…</p> : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Name</th>
                  {permissions?.showMetadata && <><th scope="col">Status</th><th scope="col">Stamp</th></>}
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {departments.map((d) => (
                  <tr key={d.deptcode} style={{ opacity: d.is_deleted ? 0.5 : 1 }}>
                    <td>{d.deptcode}</td>
                    <td>{d.deptname}</td>
                    {permissions?.showMetadata && <><td>{d.is_deleted ? "Inactive" : "Active"}</td><td>{d.stamp ?? "—"}</td></>}
                    <td>
                      <div className={styles.actions}>
                        {!d.is_deleted && permissions?.edit && (
                          <button className={styles.smallButton} type="button" onClick={() => {
                            setEditing(d.deptcode);
                            setForm({ deptcode: d.deptcode, deptname: d.deptname });
                            setFormError(null);
                            setFormOpen(true);
                          }}>Edit</button>
                        )}
                        {!d.is_deleted && permissions?.delete && (
                          <button className={styles.danger} type="button" onClick={() => changeStatus(d, false)}>Delete</button>
                        )}
                        {d.is_deleted && permissions?.canRestore && (
                          <button className={styles.smallButton} type="button" onClick={() => changeStatus(d, true)}>Restore</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {formOpen && (
        <section className={styles.card} aria-labelledby="department-form-heading">
          <div className={styles.cardHeading}>
            <h2 id="department-form-heading">{editing ? "Edit Department" : "Add Department"}</h2>
          </div>
          {formError && <p className={styles.error} role="alert">{formError}</p>}
          <form className={styles.form} onSubmit={save}>
            {!editing && (
              <label className={styles.field}>
                Department code
                <input value={form.deptcode} onChange={(e) => setForm({ ...form, deptcode: e.target.value })} required maxLength={3} />
              </label>
            )}
            <label className={styles.field}>
              Department name
              <input value={form.deptname} onChange={(e) => setForm({ ...form, deptname: e.target.value })} required maxLength={20} />
            </label>
            <div className={styles.formActions}>
              <button className={styles.secondary} type="button" onClick={() => setFormOpen(false)}>Cancel</button>
              <button className={styles.primary} type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
            </div>
          </form>
        </section>
      )}
    </div>
  );

  return <ModuleWorkspace section="Departments">{page}</ModuleWorkspace>;
}
