"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/ModuleWorkspace.module.css";

interface AssignmentOptions {
  jobs: { jobcode: string; jobdesc: string | null }[];
  departments: { deptcode: string; deptname: string | null }[];
}

export default function JobHistoryForm({ url, onSaved }: { url: string; onSaved: () => void }) {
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
    if (saving || !options?.jobs.length) return;
    const fields = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(fields)),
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
      {options?.jobs.length === 0 && <p className={styles.empty}>Create an active job before adding an assignment.</p>}
      {options && options.jobs.length > 0 && (
        <form className={styles.form} aria-label="Add assignment" onSubmit={save}>
          <label className={styles.field} htmlFor="assignment-job">
            Job
            <select id="assignment-job" name="jobcode" required defaultValue="" disabled={saving}>
              <option value="">Choose a job</option>
              {options.jobs.map(({ jobcode, jobdesc }) => <option key={jobcode} value={jobcode}>{jobdesc ? `${jobdesc} (${jobcode})` : jobcode}</option>)}
            </select>
          </label>
          <label className={styles.field} htmlFor="assignment-department">
            Department
            <select id="assignment-department" name="deptcode" defaultValue="" disabled={saving}>
              <option value="">No department</option>
              {options.departments.map(({ deptcode, deptname }) => <option key={deptcode} value={deptcode}>{deptname ? `${deptname} (${deptcode})` : deptcode}</option>)}
            </select>
          </label>
          <label className={styles.field}>Effective date
            <input name="effdate" type="date" required readOnly={saving} />
          </label>
          <label className={styles.field}>Salary
            <input name="salary" inputMode="decimal" maxLength={11} required readOnly={saving} />
          </label>
          <div className={styles.formActions}>
            <button className={styles.primary} type="submit" disabled={saving}>{saving ? "Saving…" : "Save assignment"}</button>
          </div>
        </form>
      )}
    </>
  );
}
