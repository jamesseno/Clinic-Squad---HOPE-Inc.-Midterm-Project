"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import workspaceStyles from "@/components/ModuleWorkspace.module.css";
import styles from "./Reports.module.css";

type ReportCode =
  | "product_master_list"
  | "active_employees"
  | "all_employees"
  | "employee_job_history"
  | "top_customers"
  | "top_products"
  | "top_sales";

type ReportRow = Record<string, string | number | boolean | null | undefined>;
type ResultState = "idle" | "loading" | "ready" | "empty" | "denied" | "error";
type OptionState = "idle" | "loading" | "ready" | "empty" | "denied" | "error";

interface ReportEmployee {
  empno: string;
  firstname: string | null;
  lastname: string | null;
}

interface ReportResponse {
  rows?: ReportRow[];
  employees?: ReportEmployee[];
  canViewInactive?: boolean;
  canViewJobHistory?: boolean;
  error?: string;
}

const reports: Array<{ code: ReportCode; label: string }> = [
  { code: "product_master_list", label: "Product Master List" },
  { code: "active_employees", label: "Active Employees" },
  { code: "all_employees", label: "All Employees" },
  { code: "employee_job_history", label: "Employee Job History" },
  { code: "top_customers", label: "Top Customers" },
  { code: "top_products", label: "Top Products" },
  { code: "top_sales", label: "Top Sales" },
];

function today() {
  return new Date().toISOString().slice(0, 10);
}

function employeeName(row: ReportRow) {
  return [row.firstname, row.lastname]
    .filter((value) => typeof value === "string" && value)
    .join(" ") || "—";
}

function formatAmount(value: ReportRow[string]) {
  if (value === null || value === undefined || value === "") return "—";
  const amount = Number(value);
  return Number.isFinite(amount)
    ? amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "—";
}

function getEmployeeStatus(row: ReportRow, asOf: string) {
  if (row.is_deleted === true) return "Inactive";
  if (typeof row.sepdate === "string" && row.sepdate <= asOf) return "Separated";
  return "Active";
}

export default function ReportsPage() {
  const router = useRouter();
  const [report, setReport] = useState<ReportCode>("product_master_list");
  const [asOf, setAsOf] = useState(today);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [employees, setEmployees] = useState<ReportEmployee[]>([]);
  const [employeeNo, setEmployeeNo] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [topN, setTopN] = useState("10");
  const [appliedFilters, setAppliedFilters] = useState("");
  const [canViewInactive, setCanViewInactive] = useState(false);
  const [canViewJobHistory, setCanViewJobHistory] = useState(false);
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [resultState, setResultState] = useState<ResultState>("idle");
  const [optionState, setOptionState] = useState<OptionState>("idle");
  const [message, setMessage] = useState("");
  const [optionMessage, setOptionMessage] = useState("");
  const isTopReport = report === "top_customers" || report === "top_products" || report === "top_sales";

  useEffect(() => {
    if (report !== "employee_job_history") return;

    const controller = new AbortController();
    const params = new URLSearchParams({
      report,
      mode: "employees",
      q: employeeSearch.trim(),
    });

    void fetch(`/api/reports?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json()) as ReportResponse;
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        if (!response.ok) {
          setOptionState(response.status === 403 ? "denied" : "error");
          setOptionMessage(body.error ?? "Could not load Employee options.");
          setEmployees([]);
          return;
        }
        const employeeRows = body.employees ?? [];
        setEmployees(employeeRows);
        setOptionState(employeeRows.length ? "ready" : "empty");
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setOptionState("error");
          setOptionMessage("Could not reach the Employee options service.");
        }
      });

    return () => controller.abort();
  }, [employeeSearch, report, router]);

  function clearResults() {
    setRows([]);
    setResultState("idle");
    setAppliedFilters("");
    setMessage("");
    setCanViewInactive(false);
    setCanViewJobHistory(false);
  }

  async function runReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams({ report });
    const appliedSummary = isTopReport
      ? `${from} to ${to} · Top ${topN}`
      : report === "employee_job_history"
        ? `${employeeNo} · ${from} to ${to}`
        : `As of ${asOf}${report === "all_employees" ? ` · ${status} statuses` : ""}${search.trim() ? ` · Search: ${search.trim()}` : ""}`;
    setAppliedFilters(appliedSummary);
    if (isTopReport) {
      params.set("from", from);
      params.set("to", to);
      params.set("topN", topN);
    } else if (report === "product_master_list" || report === "active_employees" || report === "all_employees") {
      params.set("asOf", asOf);
      if (search.trim()) params.set("q", search.trim());
      if (report === "all_employees") params.set("status", status);
    } else {
      params.set("empno", employeeNo);
      params.set("from", from);
      params.set("to", to);
    }

    setResultState("loading");
    setMessage("");
    setRows([]);
    try {
      const response = await fetch(`/api/reports?${params.toString()}`, { cache: "no-store" });
      const body = (await response.json()) as ReportResponse;
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      if (!response.ok) {
        setResultState(response.status === 403 ? "denied" : "error");
        setMessage(body.error ?? "Could not run this report.");
        return;
      }
      const reportRows = body.rows ?? [];
      setRows(reportRows);
      setCanViewInactive(body.canViewInactive ?? false);
      setCanViewJobHistory(body.canViewJobHistory ?? false);
      setResultState(reportRows.length ? "ready" : "empty");
      setMessage(reportRows.length
        ? `${reportRows.length} result${reportRows.length === 1 ? "" : "s"} loaded.`
        : "No report results match the selected filters.");
    } catch {
      setResultState("error");
      setMessage("Could not reach the Reports service.");
    }
  }

  const columns = report === "product_master_list"
    ? [
        { key: "prodcode", label: "Product No." },
        { key: "description", label: "Product" },
        { key: "unit", label: "Unit" },
        { key: "effdate", label: "Price effective date" },
        { key: "unitprice", label: "Unit price" },
        { key: "productStatus", label: "Status" },
      ]
      : report === "top_customers"
        ? [
            { key: "rank", label: "Rank" },
            { key: "custno", label: "Customer No." },
            { key: "custname", label: "Customer" },
            { key: "total_sales", label: "Total sales" },
          ]
        : report === "top_products"
          ? [
              { key: "rank", label: "Rank" },
              { key: "prodcode", label: "Product No." },
              { key: "description", label: "Product" },
              { key: "total_qty", label: "Units sold" },
              { key: "total_amount", label: "Sales amount" },
            ]
          : report === "top_sales"
            ? [
                { key: "rank", label: "Rank" },
                { key: "transno", label: "Transaction No." },
                { key: "salesdate", label: "Date" },
                { key: "customerName", label: "Customer" },
                { key: "employeeName", label: "Employee" },
                { key: "total_amount", label: "Sale total" },
              ]
            : report === "active_employees"
      ? [
          { key: "empno", label: "Employee No." },
          { key: "employee", label: "Employee" },
          { key: "hiredate", label: "Hire date" },
          { key: "jobdesc", label: "Current job" },
          { key: "deptname", label: "Department" },
        ]
      : report === "all_employees"
        ? [
            { key: "empno", label: "Employee No." },
            { key: "employee", label: "Employee" },
            { key: "jobdesc", label: "Current job" },
            { key: "deptname", label: "Department" },
            { key: "status", label: "Status" },
          ]
        : [
            { key: "effdate", label: "Effective date" },
            { key: "jobdesc", label: "Job" },
            { key: "deptname", label: "Department" },
            { key: "salary", label: "Salary" },
            { key: "historyStatus", label: "Status" },
          ];

  function renderCell(row: ReportRow, key: string) {
    if (key === "productStatus") return "Active";
    if (key === "status") return getEmployeeStatus(row, asOf);
    if (key === "historyStatus") return row.is_deleted === true ? "Inactive" : "Active";
    if (key === "employee") return employeeName(row);
    if (key === "customerName") return row.customerName ?? row.custno ?? "—";
    if (key === "employeeName") return row.employeeName ?? row.empno ?? "—";
    if ((key === "jobdesc" || key === "deptname") && !canViewJobHistory) return "Restricted";
    if (["unitprice", "salary", "total_sales", "total_amount"].includes(key)) return formatAmount(row[key]);
    const value = row[key];
    return value === null || value === undefined || value === "" ? "—" : String(value);
  }

  return (
    <ModuleWorkspace section="Reports" printable>
      <div className={styles.page}>
        <header className={`${workspaceStyles.heading} ${styles.reportHeading} ${styles.noPrint}`}>
          <div>
            <p className={workspaceStyles.eyebrow}>READ ONLY</p>
            <h1>Reports</h1>
            <p>Run read-only reports using your assigned report access.</p>
          </div>
          {resultState === "ready" && rows.length > 0 && (
            <div className={styles.exportActions}>
              <button className={`${workspaceStyles.secondary} ${styles.touchButton}`} type="button" onClick={() => window.print()}>Print</button>
              <button className={`${workspaceStyles.primary} ${styles.touchButton}`} type="button" onClick={() => window.print()}>Save as PDF</button>
            </div>
          )}
        </header>

        <section className={`${workspaceStyles.card} ${styles.reportCard} ${styles.noPrint}`} aria-labelledby="report-filters-title">
          <div className={workspaceStyles.cardHeading}>
            <h2 id="report-filters-title">Report filters</h2>
          </div>
          <form className={workspaceStyles.form} onSubmit={runReport}>
            <label className={`${workspaceStyles.field} ${styles.reportField}`} htmlFor="report-name">
              Report
              <select
                id="report-name"
                value={report}
                disabled={resultState === "loading"}
                onChange={(event) => {
                  const nextReport = event.target.value as ReportCode;
                  setReport(nextReport);
                  setEmployees([]);
                  setEmployeeNo("");
                  clearResults();
                  setOptionState(nextReport === "employee_job_history" ? "loading" : "idle");
                  setOptionMessage("");
                }}
              >
                {reports.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
              </select>
            </label>

            {isTopReport ? (
              <>
                <label className={`${workspaceStyles.field} ${styles.reportField}`} htmlFor="report-from">
                  From
                  <input id="report-from" type="date" required value={from} onChange={(event) => setFrom(event.target.value)} />
                </label>
                <label className={`${workspaceStyles.field} ${styles.reportField}`} htmlFor="report-to">
                  To
                  <input id="report-to" type="date" required value={to} onChange={(event) => setTo(event.target.value)} />
                </label>
                <label className={`${workspaceStyles.field} ${styles.reportField}`} htmlFor="report-top-n">
                  Top N
                  <input id="report-top-n" type="number" min={1} max={100} step={1} required value={topN} onChange={(event) => setTopN(event.target.value)} />
                </label>
              </>
            ) : report !== "employee_job_history" ? (
              <>
                <label className={`${workspaceStyles.field} ${styles.reportField}`} htmlFor="report-as-of">
                  As-of date
                  <input id="report-as-of" type="date" required value={asOf} onChange={(event) => setAsOf(event.target.value)} />
                </label>
                {report === "all_employees" && (
                  <label className={`${workspaceStyles.field} ${styles.reportField}`} htmlFor="report-status">
                    Status
                    <select id="report-status" value={status} onChange={(event) => setStatus(event.target.value)}>
                      <option value="all">All statuses</option>
                      <option value="active">Active</option>
                      <option value="separated">Separated</option>
                      <option value="inactive" disabled={!canViewInactive}>Inactive</option>
                    </select>
                  </label>
                )}
                <label className={`${workspaceStyles.field} ${styles.reportField}`} htmlFor="report-search">
                  {report === "product_master_list" ? "Search product" : "Search employee"}
                  <input
                    id="report-search"
                    type="search"
                    placeholder={report === "product_master_list" ? "Code or name" : "Employee number or name"}
                    value={search}
                    maxLength={100}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
              </>
            ) : (
              <>
                <label className={`${workspaceStyles.field} ${styles.reportField}`} htmlFor="history-employee-search">
                  Search employee options
                  <input
                    id="history-employee-search"
                    type="search"
                    placeholder="Employee number or name"
                    value={employeeSearch}
                    maxLength={100}
                    onChange={(event) => {
                      setOptionState("loading");
                      setOptionMessage("");
                      setEmployees([]);
                      setEmployeeSearch(event.target.value);
                      setEmployeeNo("");
                    }}
                  />
                </label>
                <label className={`${workspaceStyles.field} ${styles.reportField}`} htmlFor="history-employee">
                  Employee
                  <select id="history-employee" required value={employeeNo} onChange={(event) => setEmployeeNo(event.target.value)}>
                    <option value="">Choose an employee</option>
                    {employees.map((employee) => (
                      <option key={employee.empno} value={employee.empno}>
                        {[employee.firstname, employee.lastname].filter(Boolean).join(" ")} · {employee.empno}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={`${workspaceStyles.field} ${styles.reportField}`} htmlFor="history-from">
                  From
                  <input id="history-from" type="date" required value={from} onChange={(event) => setFrom(event.target.value)} />
                </label>
                <label className={`${workspaceStyles.field} ${styles.reportField}`} htmlFor="history-to">
                  To
                  <input id="history-to" type="date" required value={to} onChange={(event) => setTo(event.target.value)} />
                </label>
              </>
            )}

            <div className={workspaceStyles.formActions}>
              <button className={`${workspaceStyles.primary} ${styles.touchButton}`} type="submit" disabled={resultState === "loading" || (report === "employee_job_history" && (optionState === "loading" || !employeeNo))}>
                {resultState === "loading" ? "Loading…" : "Apply"}
              </button>
              <button
                className={`${workspaceStyles.secondary} ${styles.touchButton}`}
                type="button"
                disabled={resultState === "loading"}
                onClick={() => {
                  setAsOf(today());
                  setSearch("");
                  setStatus("all");
                  setTopN("10");
                  if (report === "employee_job_history" && employeeSearch !== "") {
                    setOptionState("loading");
                    setOptionMessage("");
                    setEmployees([]);
                  }
                  setEmployeeSearch("");
                  setEmployeeNo("");
                  setFrom("");
                  setTo("");
                  clearResults();
                }}
              >
                Reset
              </button>
            </div>
          </form>
          {report === "employee_job_history" && (
            <p className={`${workspaceStyles.notice} ${styles.helper}`} role="status">
              {optionState === "loading"
                ? "Loading selectable employees…"
                : optionState === "denied"
                  ? optionMessage || "ACCESS DENIED: Job History access is required."
                  : optionState === "error"
                    ? optionMessage
                    : optionState === "empty"
                    ? "No Employees are available to select for Job History."
                    : optionState === "ready"
                      ? `${employees.length} selectable employee${employees.length === 1 ? "" : "s"}.`
                      : "Choose an employee to view its history."}
            </p>
          )}
        </section>

        <section className={`${workspaceStyles.card} ${styles.reportCard}`} aria-labelledby="report-results-title">
          <div className={`${workspaceStyles.cardHeading} ${styles.resultsHeading}`}>
            <div>
              <p className={workspaceStyles.eyebrow}>READ ONLY</p>
              <h2 className={styles.reportTitle} id="report-results-title">{reports.find((item) => item.code === report)?.label}</h2>
            </div>
            <p className={styles.appliedFilters}>
              {appliedFilters ? `Filters applied: ${appliedFilters}` : "No report filters applied yet."}
            </p>
          </div>

          {resultState === "loading" && <p className={workspaceStyles.notice} role="status">Loading report…</p>}
          {resultState === "idle" && <p className={workspaceStyles.notice} role="status">Choose filters, then apply the report.</p>}
          {resultState === "denied" && (
            <div className={styles.denied} role="alert">
              <strong>ACCESS DENIED</strong>
              <p>{message}</p>
            </div>
          )}
          {resultState === "error" && <p className={workspaceStyles.error} role="alert">{message}</p>}
          {resultState === "empty" && <p className={workspaceStyles.empty} role="status">No report results match the selected filters.</p>}

          {resultState === "ready" && (
            <>
              <p className={`${workspaceStyles.notice} ${styles.resultCount}`} role="status" aria-live="polite">{message}</p>
              <div className={styles.tableWrap} role="region" aria-label={`${reports.find((item) => item.code === report)?.label} results`} tabIndex={0}>
                <table className={`${workspaceStyles.table} ${styles.table}`}>
                  <caption className={workspaceStyles.srOnly}>{reports.find((item) => item.code === report)?.label}</caption>
                  <thead>
                    <tr>{columns.map((column) => <th scope="col" key={column.key}>{column.label}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={`${String(row.empno ?? row.prodcode ?? row.effdate ?? "row")}-${index}`}>
                        {columns.map((column) => (
                          <td key={column.key}>{renderCell(row, column.key)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </ModuleWorkspace>
  );
}
