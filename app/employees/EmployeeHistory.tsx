"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/ModuleWorkspace.module.css";
import JobHistoryForm from "./JobHistoryForm";
import type { EmployeeListItem } from "./EmployeeTable";

interface HistoryEntry {
  jobcode: string;
  deptcode: string | null;
  effdate: string;
  salary: string | number | null;
}

export default function EmployeeHistory({ employee, onClose, onSaved }: {
  employee: EmployeeListItem;
  onClose: () => void;
  onSaved: () => void;
}) {
  const router = useRouter();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState("");
  const [showSalary, setShowSalary] = useState(false);
  const [canAdd, setCanAdd] = useState(false);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const url = `/api/employees/${encodeURIComponent(employee.empno)}/jobs`;

  function saved() {
    setAdding(false);
    setError("");
    setEntries(null);
    setNotice("Assignment added.");
    setRevision((current) => current + 1);
    onSaved();
  }

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(url, {
          signal: controller.signal,
        });
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        const body = await response.json() as {
          jobs?: HistoryEntry[];
          permissions?: { canViewSalary: boolean; canAdd: boolean };
          error?: string;
        };
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setError(body.error ?? "Could not load Job History.");
          return;
        }
        setEntries(body.jobs ?? []);
        setShowSalary(body.permissions?.canViewSalary === true);
        setCanAdd(body.permissions?.canAdd === true);
      } catch {
        if (!controller.signal.aborted) setError("Could not reach the job history service.");
      }
    }
    void load();
    return () => controller.abort();
  }, [revision, router, url]);

  return (
    <section className={styles.card} aria-labelledby="employee-history-title">
      <div className={styles.cardHeading}>
        <div>
          <h2 id="employee-history-title">Job History</h2>
          <p>{[employee.firstname, employee.lastname].filter(Boolean).join(" ")} · {employee.empno}</p>
        </div>
        <div className={styles.actions}>
          {canAdd && !adding && <button className={styles.primary} type="button" onClick={() => setAdding(true)}>Add Job History</button>}
          <button className={styles.secondary} type="button" onClick={onClose}>Close</button>
        </div>
      </div>
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {adding && <JobHistoryForm url={url} onSaved={saved} />}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!error && !entries && <p className={styles.empty} role="status">Loading Job History…</p>}
      {entries?.length === 0 && <p className={styles.empty}>No job history recorded.</p>}
      {entries && entries.length > 0 && (
        <div className={styles.tableWrap} role="region" aria-label="Job History records" tabIndex={0}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Effective date</th>
                <th scope="col">Job code</th>
                <th scope="col">Department code</th>
                {showSalary && <th scope="col">Salary</th>}
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={`${entry.effdate}-${entry.jobcode}`}>
                  <td>{entry.effdate}</td>
                  <td>{entry.jobcode}</td>
                  <td>{entry.deptcode ?? "—"}</td>
                  {showSalary && <td>{entry.salary == null ? "—" : Number(entry.salary).toLocaleString("en-PH", {
                    minimumFractionDigits: 2, maximumFractionDigits: 2,
                  })}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
