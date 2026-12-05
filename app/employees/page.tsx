"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import styles from "@/components/ModuleWorkspace.module.css";
import EmployeeTable, { type EmployeeListItem } from "./EmployeeTable";

interface EmployeePermissions {
  add: boolean;
  edit: boolean;
  delete: boolean;
  canRestore: boolean;
  canViewMetadata: boolean;
  canViewDeleted: boolean;
  canAccessJobHistory: boolean;
}

interface EmployeeResponse {
  employees?: EmployeeListItem[];
  employee?: Omit<EmployeeListItem, "currentJob" | "department" | "is_deleted" | "stamp"> & {
    gender: "F" | "M" | null;
    birthdate: string | null;
    hiredate: string | null;
    sepdate: string | null;
  };
  permissions?: EmployeePermissions;
  error?: string;
  fieldErrors?: Record<string, string>;
}

interface EmployeeDraft {
  empno: string;
  firstname: string;
  lastname: string;
  gender: string;
  birthdate: string;
  hiredate: string;
  sepdate: string;
}

const emptyEmployee: EmployeeDraft = {
  empno: "", firstname: "", lastname: "", gender: "", birthdate: "", hiredate: "", sepdate: "",
};

export default function EmployeesPage() {
  const router = useRouter();
  const [employees, setEmployees] = useState<EmployeeListItem[]>([]);
  const [permissions, setPermissions] = useState<EmployeePermissions | null>(null);
  const [query, setQuery] = useState("");
  const [gender, setGender] = useState("");
  const [status, setStatus] = useState("active");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<EmployeeDraft>(emptyEmployee);
  const [editing, setEditing] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formLoading, setFormLoading] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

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

  useEffect(() => {
    if (formOpen) {
      const name = editing ? "firstname" : "empno";
      (formRef.current?.elements.namedItem(name) as HTMLInputElement | null)?.focus();
    } else {
      returnFocusRef.current?.focus();
    }
  }, [formOpen, editing]);

  function startAdd(trigger: HTMLButtonElement) {
    returnFocusRef.current = trigger;
    setEditing(null);
    setDraft(emptyEmployee);
    setFieldErrors({});
    setFormError(null);
    setNotice(null);
    setFormOpen(true);
  }

  async function startEdit(employee: EmployeeListItem, trigger: HTMLButtonElement) {
    returnFocusRef.current = trigger;
    setFormLoading(true);
    setError(null);
    setFormError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/employees/${encodeURIComponent(employee.empno)}`, { cache: "no-store" });
      const body = await response.json() as EmployeeResponse;
      if (!response.ok || !body.employee) {
        if (response.status === 401) router.replace("/");
        setError(body.error ?? "Could not load this Employee for editing.");
        return;
      }
      setEditing(body.employee.empno);
      setDraft({
        empno: body.employee.empno,
        firstname: body.employee.firstname ?? "",
        lastname: body.employee.lastname ?? "",
        gender: body.employee.gender ?? "",
        birthdate: body.employee.birthdate ?? "",
        hiredate: body.employee.hiredate ?? "",
        sepdate: body.employee.sepdate ?? "",
      });
      setFieldErrors({});
      setFormOpen(true);
    } catch {
      setError("Could not reach the employee service. Try again.");
    } finally {
      setFormLoading(false);
    }
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
    setDraft(emptyEmployee);
    setFieldErrors({});
    setFormError(null);
  }

  async function saveEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFieldErrors({});
    setFormError(null);
    setError(null);
    setNotice(null);
    const body = {
      ...(editing ? {} : { empno: draft.empno }),
      firstname: draft.firstname,
      lastname: draft.lastname,
      gender: draft.gender,
      birthdate: draft.birthdate,
      hiredate: draft.hiredate,
      sepdate: draft.sepdate,
    };
    try {
      const response = await fetch(editing ? `/api/employees/${encodeURIComponent(editing)}` : "/api/employees", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const responseBody = await response.json() as EmployeeResponse;
      if (!response.ok) {
        if (response.status === 401) router.replace("/");
        setFormError(responseBody.error ?? "Could not save this Employee.");
        setFieldErrors(responseBody.fieldErrors ?? {});
        const firstField = Object.keys(responseBody.fieldErrors ?? {}).find((key) => ["empno", "firstname", "lastname", "gender", "birthdate", "hiredate", "sepdate"].includes(key));
        if (firstField) (formRef.current?.elements.namedItem(firstField) as HTMLInputElement | null)?.focus();
        return;
      }
      closeForm();
      setNotice(editing ? "Employee updated." : "Employee added.");
      await loadEmployees();
    } catch {
      setFormError("Could not reach the employee service. Your draft is still here; try again.");
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(employee: EmployeeListItem, restore: boolean) {
    const name = [employee.firstname, employee.lastname].filter(Boolean).join(" ");
    const prompt = restore
      ? `Restore Employee ${employee.empno}${name ? ` (${name})` : ""}? Existing Job History and separation date will be kept.`
      : `Archive Employee ${employee.empno}${name ? ` (${name})` : ""}? It becomes inactive; active related records may prevent archiving.`;
    if (!window.confirm(prompt)) return;

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/employees/${encodeURIComponent(employee.empno)}`, {
        method: restore ? "POST" : "DELETE",
      });
      const body = await response.json() as EmployeeResponse;
      if (!response.ok) {
        if (response.status === 401) router.replace("/");
        setError(body.error ?? `Could not ${restore ? "restore" : "archive"} this Employee.`);
        return;
      }
      setNotice(restore ? "Employee restored." : "Employee archived.");
      await loadEmployees();
    } catch {
      setError("Could not reach the Employee service. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModuleWorkspace section="Employees">
      <div className={styles.heading}>
        <div><h1>Employees</h1><p>Find employees and view their current job and department.</p></div>
        {permissions?.add && <button ref={addRef} type="button" className={styles.primary} disabled={saving || formLoading} onClick={(event) => startAdd(event.currentTarget)}>Add employee</button>}
      </div>
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {formLoading && <p className={styles.empty} role="status">Loading Employee details…</p>}
      {formOpen && (
        <section className={styles.card} aria-labelledby="employee-form-title">
          <div className={styles.cardHeading}><h2 id="employee-form-title">{editing ? "Edit Employee" : "Add Employee"}</h2></div>
          {formError && <p className={styles.error} role="alert">{formError}</p>}
          <form ref={formRef} className={styles.form} onSubmit={saveEmployee} onKeyDown={(event) => { if (event.key === "Escape" && !saving) closeForm(); }}>
            <label className={styles.field} htmlFor="employee-empno">Employee No.
              <input id="employee-empno" name="empno" required maxLength={5} readOnly={editing !== null} value={draft.empno}
                aria-invalid={!!fieldErrors.empno} aria-describedby={fieldErrors.empno ? "employee-empno-error" : undefined}
                onChange={(event) => setDraft({ ...draft, empno: event.target.value })} />
              {fieldErrors.empno && <span id="employee-empno-error" className={styles.error}>{fieldErrors.empno}</span>}
            </label>
            <label className={styles.field} htmlFor="employee-firstname">First name
              <input id="employee-firstname" name="firstname" required maxLength={15} value={draft.firstname}
                aria-invalid={!!fieldErrors.firstname} aria-describedby={fieldErrors.firstname ? "employee-firstname-error" : undefined}
                onChange={(event) => setDraft({ ...draft, firstname: event.target.value })} />
              {fieldErrors.firstname && <span id="employee-firstname-error" className={styles.error}>{fieldErrors.firstname}</span>}
            </label>
            <label className={styles.field} htmlFor="employee-lastname">Last name
              <input id="employee-lastname" name="lastname" required maxLength={15} value={draft.lastname}
                aria-invalid={!!fieldErrors.lastname} aria-describedby={fieldErrors.lastname ? "employee-lastname-error" : undefined}
                onChange={(event) => setDraft({ ...draft, lastname: event.target.value })} />
              {fieldErrors.lastname && <span id="employee-lastname-error" className={styles.error}>{fieldErrors.lastname}</span>}
            </label>
            <label className={styles.field} htmlFor="employee-gender">Gender
              <select id="employee-gender" name="gender" value={draft.gender}
                aria-invalid={!!fieldErrors.gender} aria-describedby={fieldErrors.gender ? "employee-gender-error" : undefined}
                onChange={(event) => setDraft({ ...draft, gender: event.target.value })}>
                <option value="">Select…</option><option value="F">Female</option><option value="M">Male</option>
              </select>
              {fieldErrors.gender && <span id="employee-gender-error" className={styles.error}>{fieldErrors.gender}</span>}
            </label>
            <label className={styles.field} htmlFor="employee-birthdate">Birth date <span className={styles.muted}>(sensitive)</span>
              <input id="employee-birthdate" name="birthdate" type="date" value={draft.birthdate}
                aria-invalid={!!fieldErrors.birthdate} aria-describedby={fieldErrors.birthdate ? "employee-birthdate-error" : undefined}
                onChange={(event) => setDraft({ ...draft, birthdate: event.target.value })} />
              {fieldErrors.birthdate && <span id="employee-birthdate-error" className={styles.error}>{fieldErrors.birthdate}</span>}
            </label>
            <label className={styles.field} htmlFor="employee-hiredate">Hire date
              <input id="employee-hiredate" name="hiredate" type="date" value={draft.hiredate}
                aria-invalid={!!fieldErrors.hiredate} aria-describedby={fieldErrors.hiredate ? "employee-hiredate-error" : undefined}
                onChange={(event) => setDraft({ ...draft, hiredate: event.target.value })} />
              {fieldErrors.hiredate && <span id="employee-hiredate-error" className={styles.error}>{fieldErrors.hiredate}</span>}
            </label>
            <label className={styles.field} htmlFor="employee-sepdate">Separation date <span className={styles.muted}>(optional; does not archive the Employee)</span>
              <input id="employee-sepdate" name="sepdate" type="date" value={draft.sepdate}
                aria-invalid={!!fieldErrors.sepdate} aria-describedby={fieldErrors.sepdate ? "employee-sepdate-error" : undefined}
                onChange={(event) => setDraft({ ...draft, sepdate: event.target.value })} />
              {fieldErrors.sepdate && <span id="employee-sepdate-error" className={styles.error}>{fieldErrors.sepdate}</span>}
            </label>
            <div className={styles.formActions}>
              <button className={styles.secondary} type="button" disabled={saving} onClick={closeForm}>Cancel</button>
              <button className={styles.primary} type="submit" disabled={saving}>{saving ? "Saving…" : "Save Employee"}</button>
            </div>
          </form>
        </section>
      )}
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
        ) : <EmployeeTable
          employees={employees}
          canViewMetadata={permissions?.canViewMetadata ?? false}
          canEdit={permissions?.edit ?? false}
          canDelete={permissions?.delete ?? false}
          canRestore={permissions?.canRestore ?? false}
          canAccessJobHistory={permissions?.canAccessJobHistory ?? false}
          busy={saving || formLoading}
          onEdit={(employee, trigger) => void startEdit(employee, trigger)}
          onArchive={(employee) => void changeStatus(employee, false)}
          onRestore={(employee) => void changeStatus(employee, true)}
        />}
      </section>
    </ModuleWorkspace>
  );
}
