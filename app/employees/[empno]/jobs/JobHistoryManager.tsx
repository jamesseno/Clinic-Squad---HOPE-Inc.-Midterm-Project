"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/ModuleWorkspace.module.css";
import historyStyles from "./JobHistory.module.css";

interface JobHistoryRow {
  empno: string;
  jobcode: string;
  effdate: string;
  salary: number | string;
  deptcode: string | null;
  is_deleted?: boolean;
  stamp?: string | null;
}

interface JobHistoryPermissions {
  view: boolean;
  add: boolean;
  edit: boolean;
  delete: boolean;
  canViewDeleted: boolean;
  canRestore: boolean;
}

interface Props {
  empno: string;
  permissions: JobHistoryPermissions;
  onHistoryChange?: () => void;
}

interface Draft {
  jobcode: string;
  effdate: string;
  salary: string;
  deptcode: string;
}

interface ResponseBody {
  jobs?: JobHistoryRow[];
  current?: { jobcode: string; effdate: string } | null;
  jobHistory?: JobHistoryRow;
  error?: string;
}

const emptyDraft: Draft = { jobcode: "", effdate: "", salary: "", deptcode: "" };

function salaryLabel(value: number) {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—";
}

export default function JobHistoryManager({ empno, permissions, onHistoryChange }: Props) {
  const router = useRouter();
  const [rows, setRows] = useState<JobHistoryRow[]>([]);
  const [current, setCurrent] = useState<{ jobcode: string; effdate: string } | null>(null);
  const [loading, setLoading] = useState(permissions.view);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<JobHistoryRow | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [salaryKey, setSalaryKey] = useState({ jobcode: "", effdate: "", salary: "" });

  const loadHistory = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/employees/${encodeURIComponent(empno)}/jobs`, { cache: "no-store", signal });
      const body = await response.json() as ResponseBody;
      if (!response.ok) {
        setRows([]);
        setCurrent(null);
        if (response.status === 401) router.replace("/");
        setError(body.error ?? "Could not load Job History.");
        return;
      }
      setRows(body.jobs ?? []);
      setCurrent(body.current ?? null);
    } catch {
      if (!signal?.aborted) {
        setRows([]);
        setCurrent(null);
        setError("Could not reach the Job History service. Try again.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [empno, router]);

  useEffect(() => {
    if (!permissions.view) return;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch the timeline only after the server grants access
    void loadHistory(controller.signal);
    return () => controller.abort();
  }, [loadHistory, permissions.view]);

  function openAdd() {
    setEditing(null);
    setDraft(emptyDraft);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(row: JobHistoryRow) {
    setEditing(row);
    setDraft({ jobcode: row.jobcode, effdate: row.effdate, salary: String(row.salary), deptcode: row.deptcode ?? "" });
    setFormError(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
    setDraft(emptyDraft);
    setFormError(null);
  }

  async function saveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    setError(null);
    setNotice(null);
    const url = editing
      ? `/api/employees/${encodeURIComponent(empno)}/jobs/${encodeURIComponent(editing.jobcode)}/${editing.effdate}`
      : `/api/employees/${encodeURIComponent(empno)}/jobs`;
    const positionUnchanged = editing
      && draft.jobcode.trim().toUpperCase() === editing.jobcode
      && draft.effdate === editing.effdate
      && (draft.deptcode.trim().toUpperCase() || null) === (editing.deptcode ?? null);
    const payload = positionUnchanged
      ? { salary: Number(draft.salary) }
      : { ...draft, salary: Number(draft.salary), deptcode: draft.deptcode || null };
    try {
      const response = await fetch(url, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as ResponseBody;
      if (!response.ok) {
        setFormError(result.error ?? "Job History could not be saved.");
        return;
      }
      closeForm();
      setNotice(editing ? "Job History entry updated." : "Job History entry added.");
      if (permissions.view) await loadHistory();
      onHistoryChange?.();
    } catch {
      setFormError("Could not reach the Job History service. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function saveSalary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/employees/${encodeURIComponent(empno)}/jobs/${encodeURIComponent(salaryKey.jobcode)}/${salaryKey.effdate}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ salary: Number(salaryKey.salary) }),
      });
      const body = await response.json() as ResponseBody;
      if (!response.ok) {
        setError(body.error ?? "Salary could not be updated.");
        return;
      }
      setSalaryKey({ jobcode: "", effdate: "", salary: "" });
      setNotice("Salary update submitted.");
      if (permissions.view) await loadHistory();
      onHistoryChange?.();
    } catch {
      setError("Could not reach the Job History service. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function setDeleted(row: JobHistoryRow, restore: boolean) {
    if (!restore && !window.confirm(`Archive the Job History entry effective ${row.effdate}?`)) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/employees/${encodeURIComponent(empno)}/jobs/${encodeURIComponent(row.jobcode)}/${row.effdate}`, {
        method: restore ? "POST" : "DELETE",
      });
      const body = await response.json() as ResponseBody;
      if (!response.ok) {
        setError(body.error ?? `Job History entry could not be ${restore ? "restored" : "archived"}.`);
        return;
      }
      setNotice(restore ? "Job History entry restored." : "Job History entry archived.");
      if (permissions.view) await loadHistory();
      onHistoryChange?.();
    } catch {
      setError("Could not reach the Job History service. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <section className={styles.card} aria-labelledby="history-heading">
        <div className={styles.cardHeading}>
          <div>
            <h2 id="history-heading">Assignments</h2>
            <p>Employee {empno} · newest effective date first</p>
          </div>
          {permissions.add && <button className={styles.primary} type="button" onClick={openAdd}>Add entry</button>}
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {notice && <p className={styles.notice} role="status">{notice}</p>}
        {!permissions.view ? (
          <p className={styles.empty}>History and salary are hidden without View Job History. Permitted actions appear here.</p>
        ) : loading ? (
          <p className={styles.empty} role="status">Loading Job History…</p>
        ) : rows.length === 0 ? (
          <p className={styles.empty}>No Job History recorded.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Employee Job History" tabIndex={0}>
            <table className={`${styles.table} ${historyStyles.historyTable}`}>
              <caption className={styles.srOnly}>Job History for Employee {empno}, ordered by effective date</caption>
              <thead><tr>
                <th scope="col">Effective date</th>
                <th scope="col">Job</th>
                <th scope="col">Department</th>
                <th scope="col">Salary</th>
                {permissions.canViewDeleted && <><th scope="col">Status</th><th scope="col">Stamp</th></>}
                {(permissions.edit || permissions.delete || permissions.canRestore) && <th scope="col"><span className={styles.srOnly}>Actions</span></th>}
              </tr></thead>
              <tbody>
                {rows.map((row) => {
                  const isCurrent = !row.is_deleted && current?.jobcode === row.jobcode && current.effdate === row.effdate;
                  return (
                    <tr key={`${row.jobcode}-${row.effdate}`} className={row.is_deleted ? historyStyles.deletedRow : undefined}>
                      <th scope="row" data-label="Effective date"><time dateTime={row.effdate}>{row.effdate}</time>{isCurrent && <span className={historyStyles.currentBadge}>Current</span>}</th>
                      <td data-label="Job">{row.jobcode}</td>
                      <td data-label="Department">{row.deptcode ?? "—"}</td>
                      <td data-label="Salary">{salaryLabel(Number(row.salary))}</td>
                      {permissions.canViewDeleted && <>
                        <td data-label="Status">{row.is_deleted ? "Inactive" : "Active"}</td>
                        <td data-label="Stamp" className={styles.muted}>{row.stamp ?? "—"}</td>
                      </>}
                      {(permissions.edit || permissions.delete || permissions.canRestore) && <td data-label="Actions"><div className={styles.actions}>
                        {!row.is_deleted && permissions.edit && <button className={styles.smallButton} type="button" disabled={saving} aria-label={`Edit Job History entry ${row.effdate}`} onClick={() => openEdit(row)}>Edit</button>}
                        {!row.is_deleted && permissions.delete && <button className={styles.danger} type="button" disabled={saving} aria-label={`Archive Job History entry ${row.effdate}`} onClick={() => void setDeleted(row, false)}>Archive</button>}
                        {row.is_deleted && permissions.canRestore && <button className={styles.smallButton} type="button" disabled={saving} aria-label={`Restore Job History entry ${row.effdate}`} onClick={() => void setDeleted(row, true)}>Restore</button>}
                      </div></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {formOpen && (editing ? permissions.edit : permissions.add) && <form className={`${styles.form} ${historyStyles.entryForm}`} onSubmit={saveEntry}>
          <h3>{editing ? "Edit assignment" : "Add assignment"}</h3>
          {formError && <p className={styles.error} role="alert">{formError}</p>}
          <p className={styles.muted}>Use a permitted active Job code and optional Department code. The server validates each reference.</p>
          <label className={styles.field}>Job code
            <input required maxLength={4} value={draft.jobcode} onChange={(event) => setDraft({ ...draft, jobcode: event.target.value })} />
          </label>
          <label className={styles.field}>Department code (optional)
            <input maxLength={3} value={draft.deptcode} onChange={(event) => setDraft({ ...draft, deptcode: event.target.value })} />
          </label>
          <label className={styles.field}>Effective date
            <input required type="date" value={draft.effdate} onChange={(event) => setDraft({ ...draft, effdate: event.target.value })} />
          </label>
          <label className={styles.field}>Salary
            <input required type="number" min="0" max="99999999.99" step="0.01" value={draft.salary} onChange={(event) => setDraft({ ...draft, salary: event.target.value })} />
          </label>
          <div className={styles.formActions}>
            <button className={styles.primary} type="submit" disabled={saving}>{saving ? "Saving…" : "Save entry"}</button>
            <button className={styles.secondary} type="button" onClick={closeForm} disabled={saving}>Cancel</button>
          </div>
        </form>}
      </section>

      {!permissions.view && permissions.edit && <section className={`${styles.card} ${historyStyles.salaryCard}`} aria-labelledby="salary-heading">
        <div className={styles.cardHeading}><div><h2 id="salary-heading">Salary update</h2><p>Enter the known Job History key. No history row will be returned.</p></div></div>
        <form className={styles.form} onSubmit={saveSalary}>
          <label className={styles.field}>Job code
            <input required maxLength={4} value={salaryKey.jobcode} onChange={(event) => setSalaryKey({ ...salaryKey, jobcode: event.target.value })} />
          </label>
          <label className={styles.field}>Effective date
            <input required type="date" value={salaryKey.effdate} onChange={(event) => setSalaryKey({ ...salaryKey, effdate: event.target.value })} />
          </label>
          <label className={styles.field}>New salary
            <input required type="number" min="0" max="99999999.99" step="0.01" value={salaryKey.salary} onChange={(event) => setSalaryKey({ ...salaryKey, salary: event.target.value })} />
          </label>
          <button className={styles.primary} type="submit" disabled={saving}>{saving ? "Saving…" : "Update salary"}</button>
        </form>
      </section>}
    </>
  );
}
