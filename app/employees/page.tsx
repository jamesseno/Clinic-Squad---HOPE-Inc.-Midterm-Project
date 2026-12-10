"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import DepartmentFilter, { JobFilter } from "@/components/DepartmentFilter";
import NumberedPagination from "@/components/NumberedPagination";
import type { DepartmentOption } from "@/lib/management";
import SearchAutocomplete, { useDebouncedSearch } from "@/components/SearchAutocomplete";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import styles from "@/components/ModuleWorkspace.module.css";
import EmployeeTable, { type EmployeeListItem } from "./EmployeeTable";
import EmployeeForm from "./EmployeeForm";
import EmployeeHistory from "./EmployeeHistory";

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
  departments?: DepartmentOption[];
  jobs?: DepartmentOption[];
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
  const [requestedPage, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [department, setDepartment] = useState("");
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [job, setJob] = useState("");
  const [jobs, setJobs] = useState<DepartmentOption[]>([]);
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
      const params = new URLSearchParams({ q: debouncedQuery, gender, status, department, job });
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
      setDepartments(body.departments ?? []);
      setJobs(body.jobs ?? []);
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
  }, [debouncedQuery, gender, status, department, job, router]);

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

  const page = Math.min(requestedPage, Math.max(1, Math.ceil(employees.length / size)));
  const pageEmployees = employees.slice((page-1) * size, page * size);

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
          <DepartmentFilter value={department} options={departments} onChange={value => {setDepartment(value);setPage(1);}} className={styles.field} />
          <JobFilter value={job} options={jobs} onChange={value => {setJob(value);setPage(1);}} className={styles.field} />
          {permissions?.canViewDeleted && <label className={styles.field} htmlFor="employee-status">Status
            <select id="employee-status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
              <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option>
            </select>
          </label>}
          <button className={styles.secondary} type="button" onClick={() => { setQuery(""); setGender(""); setStatus("active"); setDepartment(""); setJob(""); setPage(1); }}>Clear filters</button>
        </div>
        {loading ? <p className={styles.empty} role="status">Loading employees…</p> : employees.length === 0 ? (
          <p className={styles.empty}>{query || gender || department || job || status !== "active" ? "No records match these filters." : "No active employees yet."}</p>
        ) : (
          <>
            <EmployeeTable employees={pageEmployees} canViewMetadata={permissions?.canViewMetadata ?? false} renderActions={actions} />
            <NumberedPagination page={page} size={size} total={employees.length} label="employees"
              onPage={setPage} onSize={value => {setSize(value);setPage(1);}} />
          </>
        )}
      </section>}
    </ModuleWorkspace>
  );
}
