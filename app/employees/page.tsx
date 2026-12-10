"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import SearchAutocomplete, { useDebouncedSearch } from "@/components/SearchAutocomplete";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import styles from "@/components/ModuleWorkspace.module.css";
import EmployeeTable, { type EmployeeListItem } from "./EmployeeTable";
import EmployeeForm from "./EmployeeForm";
import EmployeeHistory from "./EmployeeHistory";
import employeeStyles from "./Employees.module.css";

const employeesPerPage = 10;

interface EmployeePermissions {
  canViewMetadata: boolean;
  canViewDeleted: boolean;
  add: boolean;
  edit: boolean;
  archive: boolean;
  history: boolean;
}

interface EmployeeResponse {
  employees?: EmployeeListItem[];
  permissions?: EmployeePermissions;
  error?: string;
}

type EmployeePanel = { type: "add" }
  | { type: "edit" | "history" | "archive"; employee: EmployeeListItem };

export default function EmployeesPage() {
  const router = useRouter();
  const [employees, setEmployees] = useState<EmployeeListItem[]>([]);
  const [permissions, setPermissions] = useState<EmployeePermissions | null>(null);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedSearch(query.trim());
  const [gender, setGender] = useState("");
  const [status, setStatus] = useState("active");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<EmployeePanel | null>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const panelArea = useRef<HTMLDivElement>(null);

  const loadEmployees = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ q: debouncedQuery, gender, status });
      const response = await fetch(`/api/employees?${params}`, { cache: "no-store", signal });
      const body = await response.json() as EmployeeResponse;
      if (signal?.aborted) return;
      if (!response.ok) {
        setEmployees([]);
        setPermissions(null);
        if (response.status === 401) router.replace("/");
        setError(body.error ?? "Could not load employees.");
        return;
      }
      const records = body.employees ?? [];
      setEmployees(records);
      setPage((current) => Math.min(current, Math.max(1, Math.ceil(records.length / employeesPerPage))));
      setPermissions(body.permissions ?? null);
    } catch {
      if (!signal?.aborted) {
        setEmployees([]);
        setPermissions(null);
        setError("Could not reach the employee service. Try again.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [debouncedQuery, gender, status, router]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronize the employee list with its filters
    void loadEmployees(controller.signal);
    return () => controller.abort();
  }, [loadEmployees, revision]);

  useEffect(() => {
    if (panel) panelArea.current?.focus();
  }, [panel]);

  function saved(message: string) {
    setPanel(null);
    setNotice(message);
    setRevision((current) => current + 1);
  }

  function openPanel(next: EmployeePanel) {
    setNotice("");
    setActionError("");
    setPanel(next);
  }

  async function changeStatus(employee: EmployeeListItem) {
    if (busy) return;
    setBusy(true);
    setActionError("");
    const restore = employee.is_deleted === true;
    try {
      const response = await fetch(`/api/employees/${encodeURIComponent(employee.empno)}`, {
        method: restore ? "POST" : "DELETE",
      });
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      if (!response.ok) {
        const body = await response.json() as { error?: string };
        setActionError(body.error ?? "Could not update employee status.");
        return;
      }
      saved(restore ? "Employee restored." : "Employee archived.");
    } catch {
      setActionError("Could not confirm the update. Refresh the employee list before trying again.");
    } finally {
      setBusy(false);
    }
  }

  const pageCount = Math.ceil(employees.length / employeesPerPage);
  const firstIndex = (page - 1) * employeesPerPage;
  const pageEmployees = employees.slice(firstIndex, firstIndex + employeesPerPage);
  const pageNumbers = Array.from({ length: pageCount }, (_, index) => index + 1).filter((number) =>
    pageCount <= 5 || number === 1 || number === pageCount || Math.abs(number - page) <= 1 ||
    (page === 1 && number === 3) || (page === pageCount && number === pageCount - 2),
  );

  const hasRowActions = permissions?.edit || permissions?.archive || permissions?.history;
  const actions = hasRowActions ? (employee: EmployeeListItem) => (
    <>
      {permissions?.edit && !employee.is_deleted && (
        <button className={styles.smallButton} type="button" disabled={busy || panel !== null} onClick={() => openPanel({ type: "edit", employee })}>Edit</button>
      )}
      {permissions?.history && (
        <button className={styles.smallButton} type="button" disabled={busy || panel !== null} onClick={() => openPanel({ type: "history", employee })}>Job History</button>
      )}
      {permissions?.archive && (!employee.is_deleted || permissions.canViewDeleted) && (
        <button className={employee.is_deleted ? styles.smallButton : styles.danger} type="button" disabled={busy || panel !== null} onClick={() => openPanel({ type: "archive", employee })}>
          {employee.is_deleted ? "Restore" : "Archive"}
        </button>
      )}
    </>
  ) : undefined;

  return (
    <ModuleWorkspace section="Employees">
      <div className={styles.heading}>
        <div><h1>Employees</h1><p>Find employees and view their current job and department.</p></div>
        {permissions?.add && (
          <button className={styles.primary} type="button" disabled={busy || panel !== null} onClick={() => openPanel({ type: "add" })}>Add Employee</button>
        )}
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {panel && (
        <div ref={panelArea} tabIndex={-1}>
          {(panel.type === "add" || panel.type === "edit") && (
            <EmployeeForm
              key={panel.type === "edit" ? panel.employee.empno : "new"}
              empno={panel.type === "edit" ? panel.employee.empno : undefined}
              onClose={() => setPanel(null)}
              onSaved={saved}
            />
          )}
          {panel.type === "history" && (
            <EmployeeHistory key={panel.employee.empno} employee={panel.employee} onClose={() => setPanel(null)} onSaved={() => setRevision((current) => current + 1)} />
          )}
          {panel.type === "archive" && (
            <section className={styles.card} aria-labelledby="employee-status-action">
              <div className={styles.cardHeading}>
                <div>
                  <h2 id="employee-status-action">{panel.employee.is_deleted ? "Restore" : "Archive"} employee</h2>
                  <p>{[panel.employee.firstname, panel.employee.lastname].filter(Boolean).join(" ")} · {panel.employee.empno}</p>
                </div>
              </div>
              {actionError && <p className={styles.error} role="alert">{actionError}</p>}
              <div className={styles.toolbar}>
                <button className={styles.secondary} type="button" disabled={busy} onClick={() => setPanel(null)}>Cancel</button>
                <button className={styles.primary} type="button" disabled={busy} onClick={() => void changeStatus(panel.employee)}>
                  {busy ? "Updating…" : panel.employee.is_deleted ? "Confirm restore" : "Confirm archive"}
                </button>
              </div>
            </section>
          )}
        </div>
      )}
      {!error && <section className={styles.card} aria-label="Employee list">
        <div className={styles.toolbar}>
          <SearchAutocomplete
            id="employee-search"
            label="Search employees"
            fieldClassName={styles.field}
            inputClassName={styles.search}
            value={query}
            onValueChange={(value) => { setQuery(value); setPage(1); }}
            placeholder="Employee No. or Name"
            loading={loading || query.trim() !== debouncedQuery}
            unavailable={Boolean(error)}
            serverFiltered
            suggestions={employees.map((employee) => ({
              id: employee.empno,
              value: employee.empno,
              label: [employee.firstname, employee.lastname].filter(Boolean).join(" ") || employee.empno,
              detail: [employee.empno, employee.department, employee.currentJob].filter(Boolean).join(" · "),
            }))}
          />
          <label className={styles.field} htmlFor="employee-gender">Gender
            <select id="employee-gender" value={gender} onChange={(event) => { setGender(event.target.value); setPage(1); }}>
              <option value="">All</option><option value="F">Female</option><option value="M">Male</option>
            </select>
          </label>
          {permissions?.canViewDeleted && <label className={styles.field} htmlFor="employee-status">Status
            <select id="employee-status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
              <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option>
            </select>
          </label>}
          <button className={styles.secondary} type="button" onClick={() => { setQuery(""); setGender(""); setStatus("active"); setPage(1); }}>Clear filters</button>
        </div>
        {loading ? <p className={styles.empty} role="status">Loading employees…</p> : employees.length === 0 ? (
          <p className={styles.empty}>{query || gender || status !== "active" ? "No records match these filters." : "No active employees yet."}</p>
        ) : (
          <>
            <div className={employeeStyles.pagination}>
              <p className={styles.muted} role="status">
                Showing {firstIndex + 1}–{firstIndex + pageEmployees.length} of {employees.length} employees
              </p>
              {pageCount > 1 && (
                <nav className={employeeStyles.pageButtons} aria-label="Employee pages">
                  {pageNumbers.map((number, index) => (
                    <Fragment key={number}>
                      {index > 0 && number - pageNumbers[index - 1] > 1 && <span aria-hidden="true">…</span>}
                      <button
                        type="button"
                        className={number === page ? styles.primary : styles.secondary}
                        aria-label={`Page ${number}`}
                        aria-current={number === page ? "page" : undefined}
                        onClick={() => setPage(number)}
                      >
                        {number}
                      </button>
                    </Fragment>
                  ))}
                </nav>
              )}
            </div>
            <EmployeeTable employees={pageEmployees} canViewMetadata={permissions?.canViewMetadata ?? false} renderActions={actions} />
          </>
        )}
      </section>}
    </ModuleWorkspace>
  );
}
