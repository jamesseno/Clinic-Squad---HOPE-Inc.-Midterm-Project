"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import styles from "@/components/ModuleWorkspace.module.css";
import local from "./departments.module.css";

type DepartmentStatus = "active" | "inactive" | "all";

interface Department {
  deptcode: string;
  deptname: string | null;
  status?: "Active" | "Inactive";
  stamp?: string | null;
}

interface DepartmentPermissions {
  add: boolean;
  edit: boolean;
  delete: boolean;
  canViewDeleted: boolean;
}

interface DepartmentResponse {
  departments?: Department[];
  permissions?: DepartmentPermissions;
  department?: Department;
  error?: string;
  fieldErrors?: Record<string, string>;
}

interface DepartmentForm {
  deptcode: string;
  deptname: string;
}

const emptyForm: DepartmentForm = { deptcode: "", deptname: "" };
const statuses: Array<{ value: DepartmentStatus; label: string }> = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "all", label: "All" },
];

export default function DepartmentsPage() {
  const router = useRouter();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [permissions, setPermissions] = useState<DepartmentPermissions | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<DepartmentStatus>("active");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<DepartmentForm>(emptyForm);
  const [editing, setEditing] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const codeInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  const loadDepartments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ status });
      if (query.trim()) params.set("q", query.trim());
      const response = await fetch(`/api/departments?${params.toString()}`, { cache: "no-store" });
      const body = await response.json() as DepartmentResponse;
      if (!response.ok) {
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        setError(body.error ?? "Could not load departments.");
        return;
      }
      setDepartments(body.departments ?? []);
      setPermissions(body.permissions ?? null);
    } catch {
      setError("Could not reach the Department service.");
    } finally {
      setLoading(false);
    }
  }, [query, router, status]);

  useEffect(() => {
    // Load the signed-in user's active Department list and permitted filters.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadDepartments();
  }, [loadDepartments]);

  useEffect(() => {
    if (fieldErrors.deptcode) codeInput.current?.focus();
    else if (fieldErrors.deptname) nameInput.current?.focus();
  }, [fieldErrors]);

  function startCreate() {
    setEditing(null);
    setForm(emptyForm);
    setFieldErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  function startEdit(department: Department) {
    setEditing(department.deptcode);
    setForm({ deptcode: department.deptcode, deptname: department.deptname ?? "" });
    setFieldErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  async function saveDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    setNotice(null);
    try {
      const response = await fetch(
        editing ? `/api/departments/${encodeURIComponent(editing)}` : "/api/departments",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(editing ? { deptname: form.deptname } : form),
        },
      );
      const body = await response.json() as DepartmentResponse;
      if (!response.ok) {
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        setFormError(body.error ?? "Could not save the department.");
        setFieldErrors(body.fieldErrors ?? {});
        return;
      }

      setFormOpen(false);
      setNotice(editing ? "Department updated." : "Department added.");
      await loadDepartments();
    } catch {
      setFormError("Could not reach the Department service.");
    } finally {
      setSaving(false);
    }
  }

  async function changeDepartmentStatus(department: Department) {
    const restore = department.status === "Inactive";
    if (!restore && !window.confirm(`Archive ${department.deptcode} — ${department.deptname ?? "this department"}? It will be hidden from Users until restored.`)) {
      return;
    }

    setBusyCode(department.deptcode);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/departments/${encodeURIComponent(department.deptcode)}`, {
        method: restore ? "POST" : "DELETE",
      });
      const body = await response.json() as DepartmentResponse;
      if (!response.ok) {
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        setError(body.error ?? `Could not ${restore ? "restore" : "archive"} the department.`);
        return;
      }
      setNotice(restore ? "Department restored." : "Department archived.");
      await loadDepartments();
    } catch {
      setError("Could not reach the Department service.");
    } finally {
      setBusyCode(null);
    }
  }

  function clearFilters() {
    setQuery("");
    setStatus("active");
  }

  const showActions = Boolean(permissions?.edit || permissions?.delete);
  const noMatches = query.trim().length > 0 || status !== "active";

  return (
    <ModuleWorkspace section="Departments">
      <div className={styles.heading}>
        <div>
          <h1>Departments</h1>
          <p>Manage Department codes and names.</p>
        </div>
        {permissions?.add && (
          <button className={`${styles.primary} ${local.actionButton}`} type="button" onClick={startCreate}>Add department</button>
        )}
      </div>

      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}

      <section className={styles.card} aria-labelledby="departments-title">
        <div className={styles.cardHeading}>
          <div>
            <h2 id="departments-title">Department list</h2>
            <p>{departments.length} record{departments.length === 1 ? "" : "s"} shown</p>
          </div>
        </div>

        <div className={styles.toolbar}>
          <label className={styles.field} htmlFor="department-search">
            Search departments
            <input
              id="department-search"
              className={`${styles.search} ${local.search}`}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search code or name"
              maxLength={100}
            />
          </label>
          {permissions?.canViewDeleted && (
            <div className={local.filters} role="group" aria-label="Department status filter">
              {statuses.map((option) => (
                <button
                  key={option.value}
                  className={local.filterButton}
                  type="button"
                  aria-pressed={status === option.value}
                  onClick={() => setStatus(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
          {noMatches && (
            <button className={styles.secondary} type="button" onClick={clearFilters}>Clear filters</button>
          )}
        </div>

        {loading ? (
          <p className={styles.empty} role="status">Loading departments...</p>
        ) : error ? null : departments.length === 0 ? (
          <p className={styles.empty}>
            {noMatches ? "No records match these filters." : "No active departments yet."}
          </p>
        ) : (
          <div className={`${styles.tableWrap} ${local.tableRegion}`} role="region" aria-label="Department results" tabIndex={0}>
            <table className={`${styles.table} ${local.table}`}>
              <caption className={styles.srOnly}>Departments available to your account</caption>
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Name</th>
                  {permissions?.delete && <th scope="col">Status</th>}
                  {permissions?.delete && <th scope="col">Stamp</th>}
                  {showActions && <th scope="col"><span className={styles.srOnly}>Actions</span></th>}
                </tr>
              </thead>
              <tbody>
                {departments.map((department) => {
                  const inactive = department.status === "Inactive";
                  return (
                    <tr className={inactive ? local.inactiveRow : undefined} key={department.deptcode}>
                      <td data-label="Code"><strong>{department.deptcode}</strong></td>
                      <td data-label="Name">{department.deptname ?? "—"}</td>
                      {permissions?.delete && (
                        <td data-label="Status">
                          <span className={inactive ? local.inactiveStatus : local.activeStatus}>
                            {department.status ?? "Active"}
                          </span>
                        </td>
                      )}
                      {permissions?.delete && <td className={styles.muted} data-label="Stamp">{department.stamp ?? "—"}</td>}
                      {showActions && (
                        <td className={local.actionCell} data-label="Actions">
                          {permissions?.edit && !inactive && (
                            <button className={`${styles.smallButton} ${local.actionButton}`} type="button" onClick={() => startEdit(department)}>Edit</button>
                          )}
                          {permissions?.delete && (
                            <button
                              className={`${inactive ? styles.smallButton : styles.danger} ${local.actionButton}`}
                              type="button"
                              disabled={busyCode === department.deptcode}
                              onClick={() => void changeDepartmentStatus(department)}
                            >
                              {busyCode === department.deptcode ? "Saving..." : inactive ? "Restore" : "Archive"}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {formOpen && (
        <section className={styles.card} aria-labelledby="department-form-title">
          <div className={styles.cardHeading}>
            <div>
              <h2 id="department-form-title">{editing ? "Edit department" : "Add department"}</h2>
              <p>Fields marked * are required. Department code cannot be changed after creation.</p>
            </div>
          </div>
          {formError && <p className={styles.error} role="alert">{formError}</p>}
          <form onSubmit={saveDepartment}>
            <div className={`${styles.form} ${local.formFields}`}>
              <label className={styles.field} htmlFor="department-code">
                Department code <span aria-hidden="true">*</span>
                <input
                  id="department-code"
                  ref={codeInput}
                  type="text"
                  value={form.deptcode}
                  onChange={(event) => setForm((current) => ({ ...current, deptcode: event.target.value }))}
                  autoFocus={!editing}
                  maxLength={3}
                  pattern="[A-Za-z0-9]{1,3}"
                  required
                  readOnly={editing !== null}
                  aria-invalid={Boolean(fieldErrors.deptcode)}
                  aria-describedby={fieldErrors.deptcode ? "department-code-error" : undefined}
                />
                {fieldErrors.deptcode && <span className={local.fieldError} id="department-code-error">{fieldErrors.deptcode}</span>}
              </label>
              <label className={styles.field} htmlFor="department-name">
                Department name <span aria-hidden="true">*</span>
                <input
                  id="department-name"
                  ref={nameInput}
                  type="text"
                  value={form.deptname}
                  onChange={(event) => setForm((current) => ({ ...current, deptname: event.target.value }))}
                  autoFocus={editing !== null}
                  maxLength={20}
                  required
                  aria-invalid={Boolean(fieldErrors.deptname)}
                  aria-describedby={fieldErrors.deptname ? "department-name-error" : undefined}
                />
                {fieldErrors.deptname && <span className={local.fieldError} id="department-name-error">{fieldErrors.deptname}</span>}
              </label>
            </div>
            {fieldErrors.form && <p className={styles.error} role="alert">{fieldErrors.form}</p>}
            <div className={styles.formActions}>
              <button className={`${styles.secondary} ${local.actionButton}`} type="button" onClick={() => setFormOpen(false)}>Cancel</button>
              <button className={`${styles.primary} ${local.actionButton}`} type="submit" disabled={saving}>
                {saving ? "Saving..." : editing ? "Save changes" : "Add department"}
              </button>
            </div>
          </form>
        </section>
      )}
    </ModuleWorkspace>
  );
}
