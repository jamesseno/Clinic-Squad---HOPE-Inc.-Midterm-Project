"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import workspaceStyles from "@/components/ModuleWorkspace.module.css";
import { reports, type ReportRight, type ReportRow } from "@/lib/reports";
import styles from "./Reports.module.css";

interface ReportResult {
  rows: ReportRow[];
  total: number;
  pageSize: number;
  page: number;
  filters: URLSearchParams;
}

const reportFilterInstructions = {
  ranking: "Choose a date range or leave the dates blank to include all dates. Enter how many results you want, from 1 to 100.",
  asOf: "Choose the date you want the report to reflect, or leave it blank to use today.",
  employee: "Enter the employee number from the Employees page to run a report for that person.",
};

function filterSummary(filters: URLSearchParams) {
  if (filters.has("top")) {
    const from = filters.get("from");
    const to = filters.get("to");
    const dates = [from && `from ${from}`, to && `through ${to}`].filter(Boolean).join(" ");
    return `Top ${filters.get("top")} · ${dates || "All dates"}`;
  }
  if (filters.has("employee")) return `Employee ${filters.get("employee")}`;
  const asOf = filters.get("asOf");
  return asOf ? `As of ${asOf}` : "As of today";
}

function formatCell(field: string, value: ReportRow[string] | undefined) {
  if (value == null || value === "") return "—";
  if (field === "is_deleted") return value ? "Archived" : "Current record";
  if (["total_sales", "total_amount", "unitprice", "salary"].includes(field)) {
    return Number(value).toLocaleString("en-PH", { style: "currency", currency: "PHP" });
  }
  return value.toString();
}

export default function ReportsPage() {
  const router = useRouter();
  const [allowed, setAllowed] = useState<ReportRight[] | null>(null);
  const [showEmployeeStatus, setShowEmployeeStatus] = useState(false);
  const [selected, setSelected] = useState("");
  const [catalogueError, setCatalogueError] = useState("");
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ReportResult | null>(null);
  const [filterVersion, setFilterVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function loadReports() {
      try {
        const response = await fetch("/api/reports", { signal: controller.signal });
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Could not load reports.");
        setAllowed(body.reports);
        setSelected(body.reports[0] ?? "");
        setShowEmployeeStatus(body.showEmployeeStatus);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setCatalogueError(cause instanceof Error ? cause.message : "Could not load reports.");
        }
      }
    }

    void loadReports();
    return () => controller.abort();
  }, [router]);

  const available = reports.filter(({ id }) => allowed?.includes(id));
  const report = available.find(({ id }) => id === selected);
  const columns = report?.columns.filter(([field]) => field !== "is_deleted" || showEmployeeStatus) ?? [];

  async function runReport(filters: URLSearchParams, page = 1) {
    if (!report || running) return;
    setRunning(true);
    setError("");
    setResult(null);

    try {
      const params = new URLSearchParams(filters);
      params.set("report", report.id);
      params.set("page", String(page));
      const response = await fetch(`/api/reports?${params}`);
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Could not run the report.");
      setResult({ rows: body.rows, total: body.total, pageSize: body.pageSize, page, filters });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not run the report.");
    } finally {
      setRunning(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const filters = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string" && value.trim()) filters.set(key, value.trim());
    }
    void runReport(filters);
  }

  const pageCount = result ? Math.ceil(result.total / result.pageSize) : 0;

  return (
    <ModuleWorkspace section="Reports">
      <div className={styles.page}>
        <h1 className={styles.screenOnly}>Reports</h1>
        {!allowed && !catalogueError && <p role="status">Loading reports…</p>}
        {catalogueError && <p role="alert">{catalogueError}</p>}
        {allowed?.length === 0 && <p>Your account has no report permissions.</p>}
        {report && (
          <section className={`${workspaceStyles.card} ${styles.screenOnly}`} aria-labelledby="report-setup-title">
            <div className={styles.instructions}>
              <h2 id="report-setup-title">How to run a report</h2>
              <ol>
                <li>Choose a report from the list.</li>
                <li>{reportFilterInstructions[report.filter]}</li>
                <li>Select <strong>Run report</strong>. When results appear, use <strong>Print / Save as PDF</strong> to keep a copy of the displayed page.</li>
              </ol>
            </div>
            <form className={styles.filters} onSubmit={submit}>
              <label>
                <span id="report-type-label">Report</span>
                <select aria-labelledby="report-type-label" value={selected} onChange={(event) => {
                  setSelected(event.target.value);
                  setResult(null);
                  setError("");
                  setFilterVersion((version) => version + 1);
                }} disabled={running}>
                  {available.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
              <fieldset key={filterVersion} className={styles.fields} disabled={running}>
                {report.filter === "ranking" && <>
                  <label>From <input type="date" name="from" /></label>
                  <label>To <input type="date" name="to" /></label>
                  <label>Number of results <input type="number" name="top" min="1" max="100" defaultValue="10" required /></label>
                </>}
                {report.filter === "asOf" && <label>As-of date <input type="date" name="asOf" /></label>}
                {report.filter === "employee" && <label>Employee number <input name="employee" maxLength={5} required /></label>}
              </fieldset>
              <button type="submit" disabled={running}>{running ? "Running…" : "Run report"}</button>
            </form>
          </section>
        )}
        {running && <p role="status">Running report…</p>}
        {error && <p role="alert">{error}</p>}
        {result && report && (
          <section className={`${workspaceStyles.card} ${styles.results}`} aria-labelledby="report-title">
            <div className={styles.resultHeader}>
              <div>
                <h2 id="report-title">{report.name}</h2>
                <p>{filterSummary(result.filters)}</p>
                {pageCount > 1 && <p>Page {result.page} of {pageCount} · {result.total} records</p>}
              </div>
              {result.rows.length > 0 && (
                <button className={styles.screenOnly} type="button" onClick={() => window.print()}>
                  {pageCount > 1 ? "Print / Save page as PDF" : "Print / Save as PDF"}
                </button>
              )}
            </div>
            {result.rows.length > 0 ? (
              <div className={styles.tableViewport} tabIndex={0} role="region" aria-label={`${report.name} results`}>
                <table>
                  <thead><tr>{columns.map(([field, label]) => <th key={field} scope="col">{label}</th>)}</tr></thead>
                  <tbody>
                    {result.rows.map((row, index) => (
                      <tr key={index}>{columns.map(([field]) => <td key={field}>{formatCell(field, row[field])}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p>No records match this report.</p>}
            {pageCount > 1 && (
              <nav className={`${styles.screenOnly} ${styles.pagination}`} aria-label="Report pages">
                <button type="button" disabled={result.page === 1} onClick={() => void runReport(result.filters, result.page - 1)}>Previous</button>
                <button type="button" disabled={result.page >= pageCount} onClick={() => void runReport(result.filters, result.page + 1)}>Next</button>
              </nav>
            )}
          </section>
        )}
      </div>
    </ModuleWorkspace>
  );
}
