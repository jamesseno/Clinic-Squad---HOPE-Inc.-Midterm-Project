"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import styles from "@/components/ModuleWorkspace.module.css";
import EmployeeTable, { type EmployeeListItem } from "./EmployeeTable";

interface EmployeePermissions {
  canViewMetadata: boolean;
  canViewDeleted: boolean;
}

interface EmployeeResponse {
  employees?: EmployeeListItem[];
  permissions?: EmployeePermissions;
  error?: string;
}

export default function EmployeesPage() {
  const router = useRouter();
  const [employees, setEmployees] = useState<EmployeeListItem[]>([]);
  const [permissions, setPermissions] = useState<EmployeePermissions | null>(null);
  const [query, setQuery] = useState("");
  const [gender, setGender] = useState("");
  const [status, setStatus] = useState("active");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEmployees = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ q: query, gender, status });
      const response = await fetch(`/api/employees?${params}`, { cache: "no-store", signal });
      const body = await response.json() as EmployeeResponse;
      if (!response.ok) {
        setEmployees([]);
        setPermissions(null);
        if (response.status === 401) router.replace("/");
        setError(body.error ?? "Could not load employees.");
        return;
      }
      setEmployees(body.employees ?? []);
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
  }, [query, gender, status, router]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronize the employee list with its filters
    void loadEmployees(controller.signal);
    return () => controller.abort();
  }, [loadEmployees]);

  return (
    <ModuleWorkspace section="Employees">
      <div className={styles.heading}>
        <div><h1>Employees</h1><p>Find employees and view their current job and department.</p></div>
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <section className={styles.card} aria-label="Employee list">
        <div className={styles.toolbar}>
          <label className={styles.field} htmlFor="employee-search">Search employees
            <input id="employee-search" className={styles.search} type="search" maxLength={100} value={query} placeholder="Employee No. or Name" onChange={(event) => setQuery(event.target.value)} />
          </label>
          <label className={styles.field} htmlFor="employee-gender">Gender
            <select id="employee-gender" value={gender} onChange={(event) => setGender(event.target.value)}>
              <option value="">All</option><option value="F">Female</option><option value="M">Male</option>
            </select>
          </label>
          {permissions?.canViewDeleted && <label className={styles.field} htmlFor="employee-status">Status
            <select id="employee-status" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option>
            </select>
          </label>}
          <button className={styles.secondary} type="button" onClick={() => { setQuery(""); setGender(""); setStatus("active"); }}>Clear filters</button>
        </div>
        {loading ? <p className={styles.empty} role="status">Loading employees…</p> : employees.length === 0 ? (
          <p className={styles.empty}>{query || gender || status !== "active" ? "No records match these filters." : "No active employees yet."}</p>
        ) : <EmployeeTable employees={employees} canViewMetadata={permissions?.canViewMetadata ?? false} />}
      </section>
    </ModuleWorkspace>
  );
}
