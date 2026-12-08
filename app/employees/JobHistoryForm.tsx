"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/ModuleWorkspace.module.css";

interface AssignmentOptions {
  jobs: { jobcode: string; jobdesc: string | null }[];
  departments: { deptcode: string; deptname: string | null }[];
}

export default function JobHistoryForm({ url, entry, onSaved, onCancel }: {
  url: string;
  entry?: { jobcode: string; deptcode: string | null; effdate: string; salary: string | number | null };
  onSaved: () => void;
  onCancel: () => void;
}) {
  const router = useRouter();
  const [options, setOptions] = useState<AssignmentOptions | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${url}?mode=options`, { signal: controller.signal });
        const body = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 401) { router.replace("/"); return; }
        if (!response.ok) throw new Error(body.error ?? "Could not load jobs and departments.");
        setOptions(body);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load jobs and departments.");
      }
    }
    void load();
    return () => controller.abort();
  }, [router, url]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !options) return;
    const fields = new FormData(event.currentTarget);
    const payload = Object.fromEntries(fields);
    if (entry) {
      if (payload.jobcode === entry.jobcode) delete payload.jobcode;
      if (payload.deptcode === (entry.deptcode ?? "")) delete payload.deptcode;
      if (payload.effdate === entry.effdate) delete payload.effdate;
      if (payload.salary === String(entry.salary ?? "")) delete payload.salary;
      if (Object.keys(payload).length === 0) { onCancel(); return; }
    }
    setSaving(true);
    setError("");
    try {
      const target = entry ? `${url}/${encodeURIComponent(entry.jobcode)}/${encodeURIComponent(entry.effdate)}` : url;
      const response = await fetch(target, {
        method: entry ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (response.status === 401) { router.replace("/"); return; }
      if (!response.ok) {
        const body = await response.json();
        setError(body.error ?? "Could not save the assignment.");
        return;
      }
      onSaved();
    } catch {
      setError("Could not confirm the save. Refresh Job History before trying again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!options && !error && <p className={styles.empty} role="status">Loading jobs and departments…</p>}
      {!entry && options?.jobs.length === 0 && <p className={styles.empty}>Create an active job before adding an assignment.</p>}
      {options && (entry || options.jobs.length > 0) && (
        <form className={styles.form} aria-label={entry ? "Edit assignment" : "Add assignment"} onSubmit={save}>
          <label className={styles.field} htmlFor="assignment-job">
            Job
            <select id="assignment-job" name="jobcode" required defaultValue={entry?.jobcode ?? ""} disabled={saving}>
              <option value="">Choose a job</option>
              {entry && !options.jobs.some((job) => job.jobcode === entry.jobcode) && (
                <option value={entry.jobcode}>{entry.jobcode} (current)</option>
              )}
              {options.jobs.map(({ jobcode, jobdesc }) => <option key={jobcode} value={jobcode}>{jobdesc ? `${jobdesc} (${jobcode})` : jobcode}</option>)}
            </select>
          </label>
          <label className={styles.field} htmlFor="assignment-department">
            Department
            <select id="assignment-department" name="deptcode" defaultValue={entry?.deptcode ?? ""} disabled={saving}>
              <option value="">No department</option>
              {entry?.deptcode && !options.departments.some((department) => department.deptcode === entry.deptcode) && (
                <option value={entry.deptcode}>{entry.deptcode} (current)</option>
              )}
              {options.departments.map(({ deptcode, deptname }) => <option key={deptcode} value={deptcode}>{deptname ? `${deptname} (${deptcode})` : deptcode}</option>)}
            </select>
          </label>
          <label className={styles.field}>Effective date
            <input name="effdate" type="date" defaultValue={entry?.effdate} required readOnly={saving} />
          </label>
          <label className={styles.field}>Salary
            <input name="salary" inputMode="decimal" defaultValue={entry?.salary ?? ""} maxLength={11} required={!entry || entry.salary !== null} readOnly={saving} />
          </label>
          <div className={styles.formActions}>
            <button className={styles.secondary} type="button" disabled={saving} onClick={onCancel}>Cancel</button>
            <button className={styles.primary} type="submit" disabled={saving}>{saving ? "Saving…" : "Save assignment"}</button>
          </div>
        </form>
      )}
      {(!options || (!entry && options.jobs.length === 0)) && (
        <div className={styles.toolbar}><button className={styles.secondary} type="button" onClick={onCancel}>Cancel</button></div>
      )}
    </>
  );
}
