"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import SearchAutocomplete, { useDebouncedSearch } from "@/components/SearchAutocomplete";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import styles from "@/components/ModuleWorkspace.module.css";
import jobStyles from "./Jobs.module.css";

interface Job { jobcode: string; jobdesc: string | null; is_deleted?: boolean; stamp?: string | null }
interface Permissions { add: boolean; edit: boolean; delete: boolean; canViewMetadata: boolean; canViewDeleted: boolean; canRestore: boolean }
interface JobResponse { jobs?: Job[]; permissions?: Permissions; error?: string; fieldErrors?: Record<string, string> }
const emptyJob = { jobcode: "", jobdesc: "" };

export default function JobsPage() {
  const router = useRouter();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedSearch(query.trim());
  const [status, setStatus] = useState("active");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState(emptyJob);
  const [editing, setEditing] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  const loadJobs = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ q: debouncedQuery, status });
      const response = await fetch(`/api/jobs?${params}`, { cache: "no-store", signal });
      const body = await response.json() as JobResponse;
      if (!response.ok) {
        setJobs([]);
        setPermissions(null);
        if (response.status === 401) router.replace("/");
        setError(body.error ?? "Could not load jobs.");
        return;
      }
      setJobs(body.jobs ?? []);
      setPermissions(body.permissions ?? null);
    } catch {
      if (!signal?.aborted) {
        setJobs([]);
        setPermissions(null);
        setError("Could not reach the job service. Try again.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [debouncedQuery, status, router]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronize the server list with filters
    void loadJobs(controller.signal);
    return () => controller.abort();
  }, [loadJobs]);

  useEffect(() => {
    if (formOpen) (formRef.current?.elements.namedItem(editing ? "jobdesc" : "jobcode") as HTMLInputElement | null)?.focus();
  }, [formOpen, editing]);

  function startForm(job?: Job) {
    setDraft(job ? { jobcode: job.jobcode, jobdesc: job.jobdesc ?? "" } : emptyJob);
    setEditing(job?.jobcode ?? null);
    setFieldErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    addRef.current?.focus();
  }

  async function saveJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFieldErrors({});
    setFormError(null);
    setNotice(null);
    try {
      const response = await fetch(editing ? `/api/jobs/${encodeURIComponent(editing)}` : "/api/jobs", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing ? { jobdesc: draft.jobdesc } : draft),
      });
      const body = await response.json() as JobResponse;
      if (!response.ok) {
        setFormError(body.error ?? "Could not save this job.");
        setFieldErrors(body.fieldErrors ?? {});
        const firstField = Object.keys(body.fieldErrors ?? {}).find((key) => key === "jobcode" || key === "jobdesc");
        if (firstField) (formRef.current?.elements.namedItem(firstField) as HTMLInputElement | null)?.focus();
        return;
      }
      closeForm();
      setNotice(editing ? "Job updated." : "Job added.");
      await loadJobs();
    } catch {
      setFormError("Could not reach the job service. Your draft is still here; try again.");
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(job: Job, restore: boolean) {
    if (!restore && !window.confirm(`Archive job ${job.jobcode} (${job.jobdesc ?? ""})? It becomes inactive and can be restored by an authorized administrator. Active Job History records prevent archiving.`)) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(job.jobcode)}`, { method: restore ? "POST" : "DELETE" });
      const body = await response.json() as JobResponse;
      if (!response.ok) { setError(body.error ?? "Could not change the job status."); return; }
      setNotice(restore ? "Job restored." : "Job archived.");
      await loadJobs();
    } catch {
      setError("Could not reach the job service. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModuleWorkspace section="Jobs">
      <div className={`${styles.heading} ${jobStyles.heading}`}>
        <div><h1>Jobs</h1><p>Maintain job codes and descriptions for employee assignments.</p></div>
        {permissions?.add && <button ref={addRef} type="button" className={styles.primary} disabled={saving} onClick={() => startForm()}>Add job</button>}
      </div>
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {formOpen && (
        <section className={styles.card} aria-labelledby="job-form-title">
          <div className={styles.cardHeading}><h2 id="job-form-title">{editing ? "Edit job" : "Add job"}</h2></div>
          {formError && <p className={styles.error} role="alert">{formError}</p>}
          <form ref={formRef} className={`${styles.form} ${jobStyles.form}`} onSubmit={saveJob} onKeyDown={(event) => { if (event.key === "Escape" && !saving) closeForm(); }}>
            <label className={styles.field} htmlFor="jobcode">Job Code
              <input id="jobcode" name="jobcode" required maxLength={4} readOnly={editing !== null} value={draft.jobcode} autoComplete="off"
                aria-invalid={!!fieldErrors.jobcode} aria-describedby={fieldErrors.jobcode ? "jobcode-error" : undefined}
                onChange={(event) => setDraft({ ...draft, jobcode: event.target.value })} />
              {fieldErrors.jobcode && <span id="jobcode-error" className={styles.error}>{fieldErrors.jobcode}</span>}
            </label>
            <label className={styles.field} htmlFor="jobdesc">Description
              <input id="jobdesc" name="jobdesc" required maxLength={20} value={draft.jobdesc}
                aria-invalid={!!fieldErrors.jobdesc} aria-describedby={fieldErrors.jobdesc ? "jobdesc-error" : undefined}
                onChange={(event) => setDraft({ ...draft, jobdesc: event.target.value })} />
              {fieldErrors.jobdesc && <span id="jobdesc-error" className={styles.error}>{fieldErrors.jobdesc}</span>}
            </label>
            <div className={styles.formActions}>
              <button className={styles.secondary} type="button" disabled={saving} onClick={closeForm}>Cancel</button>
              <button className={styles.primary} type="submit" disabled={saving}>{saving ? "Saving…" : "Save job"}</button>
            </div>
          </form>
        </section>
      )}
      <section className={`${styles.card} ${jobStyles.catalog}`} aria-label="Job catalog">
        <div className={styles.toolbar}>
          <SearchAutocomplete
            id="job-search"
            label="Search jobs"
            fieldClassName={styles.field}
            inputClassName={styles.search}
            value={query}
            onValueChange={setQuery}
            placeholder="Job Code or Description"
            loading={loading || query.trim() !== debouncedQuery}
            unavailable={Boolean(error)}
            serverFiltered
            suggestions={jobs.map((job) => ({
              id: job.jobcode,
              value: job.jobcode,
              label: job.jobdesc || job.jobcode,
              detail: job.jobcode,
            }))}
          />
          {permissions?.canViewDeleted && <label className={styles.field} htmlFor="job-status">Status
            <select id="job-status" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option>
            </select>
          </label>}
          <button className={styles.secondary} type="button" onClick={() => { setQuery(""); setStatus("active"); }}>Clear filters</button>
        </div>
        {loading ? <p className={styles.empty} role="status">Loading jobs…</p> : error && jobs.length === 0 ? <button type="button" className={styles.secondary} onClick={() => void loadJobs()}>Retry</button> : jobs.length === 0 ? (
          <p className={styles.empty}>{query || status !== "active" ? "No records match these filters." : "No active jobs yet."}</p>
        ) : <div className={styles.tableWrap} role="region" aria-label="Job records" tabIndex={0}>
          <table className={styles.table}>
            <caption className={styles.srOnly}>Jobs matching the current search and status filters</caption>
            <thead><tr><th scope="col">Job Code</th><th scope="col">Description</th>
              {permissions?.canViewMetadata && <><th scope="col">Status</th><th scope="col">Stamp</th></>}
              <th scope="col"><span className={styles.srOnly}>Actions</span></th>
            </tr></thead>
            <tbody>{jobs.map((job) => <tr key={job.jobcode}>
              <th scope="row" data-label="Job Code">{job.jobcode}</th><td data-label="Description">{job.jobdesc ?? "—"}</td>
              {permissions?.canViewMetadata && <><td data-label="Status">{job.is_deleted ? "Inactive (archived)" : "Active"}</td><td data-label="Stamp" className={styles.muted}>{job.stamp ?? "—"}</td></>}
              <td data-label="Actions"><div className={styles.actions}>
                {!job.is_deleted && permissions?.edit && <button type="button" className={styles.smallButton} disabled={saving} aria-label={`Edit ${job.jobcode}`} onClick={() => startForm(job)}>Edit</button>}
                {!job.is_deleted && permissions?.delete && <button type="button" className={styles.danger} disabled={saving} aria-label={`Archive ${job.jobcode}`} onClick={() => void changeStatus(job, false)}>Archive</button>}
                {job.is_deleted && permissions?.canRestore && <button type="button" className={styles.smallButton} disabled={saving} aria-label={`Restore ${job.jobcode}`} onClick={() => void changeStatus(job, true)}>Restore</button>}
              </div></td>
            </tr>)}</tbody>
          </table>
        </div>}
      </section>
    </ModuleWorkspace>
  );
}
