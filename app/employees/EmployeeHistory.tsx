"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/ModuleWorkspace.module.css";
import type { EmployeeListItem } from "./EmployeeTable";

interface HistoryEntry {
  jobcode: string;
  deptcode: string | null;
  effdate: string;
  salary: string | number | null;
}

export default function EmployeeHistory({ employee, onClose }: {
  employee: EmployeeListItem;
  onClose: () => void;
}) {
  const router = useRouter();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState("");
  const [showSalary, setShowSalary] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/employees/${encodeURIComponent(employee.empno)}/jobs`, {
          signal: controller.signal,
        });
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        const body = await response.json() as {
          jobs?: HistoryEntry[];
          permissions?: { canViewSalary: boolean };
          error?: string;
        };
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setError(body.error ?? "Could not load Job History.");
          return;
        }
        setEntries(body.jobs ?? []);
        setShowSalary(body.permissions?.canViewSalary === true);
      } catch {
        if (!controller.signal.aborted) setError("Could not reach the job history service.");
      }
    }
    void load();
    return () => controller.abort();
  }, [employee.empno, router]);

  return (
    <section className={styles.card} aria-labelledby="employee-history-title">
      <div className={styles.cardHeading}>
        <div>
          <h2 id="employee-history-title">Job History</h2>
          <p>{[employee.firstname, employee.lastname].filter(Boolean).join(" ")} · {employee.empno}</p>
        </div>
        <button className={styles.secondary} type="button" onClick={onClose}>Close</button>
      </div>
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
