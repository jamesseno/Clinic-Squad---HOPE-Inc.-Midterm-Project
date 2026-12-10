"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/ModuleWorkspace.module.css";
import NumberedPagination from "@/components/NumberedPagination";
import JobHistoryForm from "./JobHistoryForm";
import type { EmployeeListItem } from "./EmployeeTable";

interface HistoryEntry {
  jobcode: string;
  deptcode: string | null;
  effdate: string;
  salary: string | number | null;
  job?: { jobdesc: string | null } | null;
  department?: { deptname: string | null } | null;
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
  const [permissions, setPermissions] = useState({ canAdd: false, canEdit: false, canArchive: false });
  const [form, setForm] = useState<"add" | HistoryEntry | null>(null);
  const [archiving, setArchiving] = useState<HistoryEntry | null>(null);
  const [archiveError, setArchiveError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const url = `/api/employees/${encodeURIComponent(employee.empno)}/jobs`;

  function saved(message: string) {
    setForm(null);
    setArchiving(null);
    setError("");
    setEntries(null);
    setPage(1);
    setNotice(message);
    setRevision((current) => current + 1);
    onSaved();
  }

  async function archive(entry: HistoryEntry) {
    if (busy) return;
    setBusy(true);
    setArchiveError("");
    try {
      const response = await fetch(`${url}/${encodeURIComponent(entry.jobcode)}/${encodeURIComponent(entry.effdate)}`, {
        method: "DELETE",
      });
      if (response.status === 401) { router.replace("/"); return; }
      if (!response.ok) {
        const body = await response.json();
        setArchiveError(body.error ?? "Could not archive the assignment.");
        return;
      }
      saved("Assignment archived.");
    } catch {
      setArchiveError("Could not confirm the archive. Reopen Job History before trying again.");
    } finally {
      setBusy(false);
    }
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
          permissions?: { canViewSalary: boolean; canAdd: boolean; canEdit: boolean; canArchive: boolean };
          error?: string;
        };
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setError(body.error ?? "Could not load Job History.");
          return;
        }
        setEntries(body.jobs ?? []);
        setShowSalary(body.permissions?.canViewSalary === true);
        setPermissions({
          canAdd: body.permissions?.canAdd === true,
          canEdit: body.permissions?.canEdit === true,
          canArchive: body.permissions?.canArchive === true,
        });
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
          {permissions.canAdd && !form && !archiving && <button className={styles.primary} type="button" onClick={() => { setNotice(""); setForm("add"); }}>Add Job History</button>}
          <button className={styles.secondary} type="button" onClick={onClose}>Close</button>
        </div>
      </div>
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {form && (
        <JobHistoryForm
          url={url}
          entry={form === "add" ? undefined : form}
          onSaved={() => saved(form === "add" ? "Assignment added." : "Assignment updated.")}
          onCancel={() => setForm(null)}
        />
      )}
      {archiving && (
        <div>
          <p className={styles.empty}>Archive the {archiving.jobcode} assignment effective {archiving.effdate}?</p>
          {archiveError && <p className={styles.error} role="alert">{archiveError}</p>}
          <div className={styles.toolbar}>
            <button className={styles.secondary} type="button" disabled={busy} onClick={() => setArchiving(null)}>Cancel</button>
            <button className={styles.danger} type="button" disabled={busy} onClick={() => void archive(archiving)}>Confirm archive</button>
          </div>
        </div>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!error && !entries && <p className={styles.empty} role="status">Loading Job History…</p>}
      {entries?.length === 0 && <p className={styles.empty}>No job history recorded.</p>}
      {entries && entries.length > 0 && (
        <div className={styles.tableWrap} role="region" aria-label="Job History records" tabIndex={0}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Effective date</th>
                <th scope="col">Job</th>
                <th scope="col">Department</th>
                {showSalary && <th scope="col">Salary</th>}
                {(permissions.canEdit || permissions.canArchive) && <th scope="col">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {entries.slice((page - 1) * size, page * size).map((entry) => (
                <tr key={`${entry.effdate}-${entry.jobcode}`}>
                  <td>{entry.effdate}</td>
                  <td>{entry.job?.jobdesc || entry.jobcode}</td>
                  <td>{entry.department?.deptname || entry.deptcode || "—"}</td>
                  {showSalary && <td>{entry.salary == null ? "—" : Number(entry.salary).toLocaleString("en-PH", {
                    minimumFractionDigits: 2, maximumFractionDigits: 2,
                  })}</td>}
                  {(permissions.canEdit || permissions.canArchive) && <td>
                    <div className={styles.actions}>
                      {permissions.canEdit && <button className={styles.smallButton} type="button" disabled={Boolean(form || archiving)} onClick={() => { setNotice(""); setForm(entry); }}>Edit</button>}
                      {permissions.canArchive && <button className={styles.danger} type="button" disabled={Boolean(form || archiving)} onClick={() => { setNotice(""); setArchiveError(""); setArchiving(entry); }}>Archive</button>}
                    </div>
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {entries && entries.length > 0 && <NumberedPagination label="assignments" total={entries.length} page={page} size={size}
        onPage={setPage} onSize={nextSize => { setSize(nextSize); setPage(1); }} />}
    </section>
  );
}
