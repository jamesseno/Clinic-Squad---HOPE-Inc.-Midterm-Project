"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/ModuleWorkspace.module.css";

interface EditableEmployee {
  firstname: string | null;
  lastname: string | null;
  gender: string | null;
  hiredate: string | null;
  sepdate: string | null;
}

export default function EmployeeForm({ empno, onClose, onSaved }: {
  empno?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const router = useRouter();
  const [employee, setEmployee] = useState<EditableEmployee | null>(null);
  const [loading, setLoading] = useState(Boolean(empno));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const editUrl = empno ? `/api/employees/${encodeURIComponent(empno)}` : null;

  useEffect(() => {
    if (!editUrl) return;
    const controller = new AbortController();
    async function load(url: string) {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        const body = await response.json() as { employee?: EditableEmployee; error?: string };
        if (controller.signal.aborted) return;
        if (!response.ok || !body.employee) {
          setError(body.error ?? "Could not load this employee.");
          return;
        }
        setEmployee(body.employee);
      } catch {
        if (!controller.signal.aborted) setError("Could not reach the employee service.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load(editUrl);
    return () => controller.abort();
  }, [editUrl, router]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const hire = String(fields.get("hiredate") ?? "");
    const separation = String(fields.get("sepdate") ?? "");
    if (hire && separation && separation < hire) {
      setError("Separation date cannot be before the hire date.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const response = await fetch(editUrl ?? "/api/employees", {
        method: editUrl ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(fields)),
      });
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      if (!response.ok) {
        const body = await response.json() as { error?: string };
        setError(body.error ?? "Could not save this employee.");
        return;
      }
      onSaved(editUrl ? "Employee updated." : "Employee added.");
    } catch {
      setError("Could not confirm the save. Check the employee list before trying again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="employee-form-title">
      <div className={styles.cardHeading}>
        <div>
          <h2 id="employee-form-title">{empno ? "Edit Employee" : "Add Employee"}</h2>
          {empno && <p>Employee no. {empno}</p>}
        </div>
        <button className={styles.secondary} type="button" disabled={saving} onClick={onClose}>Close</button>
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {loading && <p className={styles.empty} role="status">Loading employee…</p>}
      {!loading && (!empno || employee) && (
        <form className={styles.form} aria-labelledby="employee-form-title" onSubmit={save}>
          {!empno && (
            <label className={styles.field}>Employee number
              <input name="empno" maxLength={5} required readOnly={saving} />
            </label>
          )}
          <label className={styles.field}>First name
            <input name="firstname" maxLength={15} defaultValue={employee?.firstname ?? ""} required readOnly={saving} />
          </label>
          <label className={styles.field}>Last name
            <input name="lastname" maxLength={15} defaultValue={employee?.lastname ?? ""} required readOnly={saving} />
          </label>
          <label className={styles.field}>Gender
            <select name="gender" defaultValue={employee?.gender ?? ""} required disabled={saving}>
              <option value="">Choose gender</option>
              <option value="F">Female</option>
              <option value="M">Male</option>
            </select>
          </label>
          <label className={styles.field}>Hire date
            <input name="hiredate" type="date" defaultValue={employee?.hiredate ?? ""} readOnly={saving} />
          </label>
          {empno && (
            <label className={styles.field}>Separation date
              <input name="sepdate" type="date" defaultValue={employee?.sepdate ?? ""} readOnly={saving} />
            </label>
          )}
          <div className={styles.formActions}>
            <button className={styles.primary} type="submit" disabled={saving}>{saving ? "Saving…" : "Save employee"}</button>
          </div>
        </form>
      )}
    </section>
  );
}
