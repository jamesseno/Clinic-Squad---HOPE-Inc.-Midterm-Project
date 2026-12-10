"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import DepartmentFilter, { JobFilter } from "@/components/DepartmentFilter";
import NumberedPagination from "@/components/NumberedPagination";
import type { DepartmentOption } from "@/lib/management";
import SearchAutocomplete, { type SearchSuggestion } from "@/components/SearchAutocomplete";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import workspaceStyles from "@/components/ModuleWorkspace.module.css";
import type { AuditChange } from "@/lib/audit-diff";
import styles from "./Audit.module.css";

interface AuditEntry {
  audit_id: number | string;
  table_name: string;
  action: string;
  record_key: string | null;
  changes: AuditChange[];
  action_by: string;
  action_at: string;
  actor_role?: string | null;
  department_code?: string | null;
  job_code?: string | null;
}

interface AuditResponse {
  entries?: AuditEntry[];
  page?: number;
  hasMore?: boolean;
  total?: number;
  departments?: DepartmentOption[];
  jobs?: DepartmentOption[];
  error?: string;
}

interface AuditForm {
  from: string;
  to: string;
  action: string;
  table: string;
  actor: string;
  department: string;
  job: string;
}

const emptyForm: AuditForm = { from: "", to: "", action: "", table: "", actor: "", department:"", job: "" };

function formatTimestamp(value: string) {
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(timestamp);
}

function appliedFilterSummary(filters: AuditForm) {
  const parts = [
    filters.from && `from ${filters.from}`,
    filters.to && `through ${filters.to}`,
    filters.action && filters.action.toLowerCase(),
    filters.table && `table ${filters.table}`,
    filters.department && `department ${filters.department}`,
    filters.job && `job ${filters.job}`,
    filters.actor && `actor contains “${filters.actor}”`,
  ].filter((part): part is string => Boolean(part));

  return parts.length > 0 ? `Filters applied: ${parts.join(" · ")}` : "Showing the latest audit entries";
}

export default function AuditPage() {
  const router = useRouter();
  const [fields, setFields] = useState<AuditForm>(emptyForm);
  const [appliedFilters, setAppliedFilters] = useState<AuditForm>(emptyForm);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [recentEntries, setRecentEntries] = useState<AuditEntry[]>([]);
  const [page, setPage] = useState(1);
  const [total,setTotal] = useState(0);
  const [size,setSize] = useState(10);
  const [departments,setDepartments] = useState<DepartmentOption[]>([]);
  const [jobs, setJobs] = useState<DepartmentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingPdf, setSavingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const load = useCallback(async (filters: AuditForm, targetPage: number, pageSize = 10) => {
    setLoading(true);
    setAccessDenied(false);
    setError(null);
    setPdfError(null);
    setEntries([]);

    const params = new URLSearchParams({ page: String(targetPage), size:String(pageSize) });
    for (const [key, value] of Object.entries(filters)) {
      if (value.trim()) params.set(key, value.trim());
    }

    try {
      const response = await fetch(`/api/audit?${params.toString()}`, { cache: "no-store" });
      if (response.status === 401) {
        router.replace("/");
        return;
      }

      const body = (await response.json()) as AuditResponse;
      if (response.status === 403) {
        setAccessDenied(true);
        return;
      }
      if (!response.ok) throw new Error(body.error ?? "Could not load audit history.");

      const nextEntries = body.entries ?? [];
      setEntries(nextEntries);
      if (targetPage === 1 && !Object.values(filters).some((value) => value.trim())) {
        setRecentEntries(nextEntries);
      }
      setPage(body.page ?? targetPage);
      setTotal(body.total ?? nextEntries.length);
      setDepartments(body.departments ?? []);
      setJobs(body.jobs ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reach the audit history service.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    // Load the first page after the workspace mounts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(emptyForm, 1);
  }, [load]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedFilters(fields);
    void load(fields, 1,size);
  }

  function resetFilters() {
    setFields(emptyForm);
    setAppliedFilters(emptyForm);
    void load(emptyForm, 1,size);
  }

  const { from, to, action, department, job } = appliedFilters;
  const loadAuditSuggestions = useCallback(async (field: "table" | "actor", query: string, signal: AbortSignal) => {
    const params = new URLSearchParams({ suggest: field, [field]: query, from, to, action, department, job });
    const response = await fetch(`/api/audit?${params}`, { signal, cache: "no-store" });
    if (!response.ok) throw new Error("Could not load audit suggestions.");
    const body = await response.json() as { suggestions: SearchSuggestion[] };
    return body.suggestions;
  }, [action, from, to, department, job]);
  const loadTableSuggestions = useCallback((query: string, signal: AbortSignal) =>
    loadAuditSuggestions("table", query, signal), [loadAuditSuggestions]);
  const loadActorSuggestions = useCallback((query: string, signal: AbortSignal) =>
    loadAuditSuggestions("actor", query, signal), [loadAuditSuggestions]);

  const suggestionEntries = [...entries, ...recentEntries];
  const tableSuggestions = [...new Map(suggestionEntries.filter((entry) => entry.table_name.length <= 30).map((entry) => [
    entry.table_name,
    { id: entry.table_name, value: entry.table_name, label: entry.table_name, detail: `${entry.action_by} · ${entry.action}` },
  ])).values()];
  const actorSuggestions = [...new Map(suggestionEntries.filter((entry) => entry.action_by && entry.action_by.length <= 50).map((entry) => [
    entry.action_by,
    { id: entry.action_by, value: entry.action_by, label: entry.action_by, detail: `${entry.table_name} · ${entry.action}` },
  ])).values()];

  const canExport = !loading && !accessDenied && !error && entries.length > 0;

  async function savePdf() {
    if (!canExport || savingPdf) return;
    setSavingPdf(true);
    setPdfError(null);

    try {
      const { downloadAuditPdf } = await import("@/lib/audit-pdf");
      await downloadAuditPdf(entries.map((entry) => ({
        when: formatTimestamp(entry.action_at),
        table: entry.table_name,
        action: entry.action,
        record: entry.record_key ?? "—",
        actor: entry.action_by,
        changes: entry.changes,
      })), page, appliedFilterSummary(appliedFilters));
    } catch {
      setPdfError("Could not download the audit PDF. Try again.");
    } finally {
      setSavingPdf(false);
    }
  }

  return (
    <ModuleWorkspace section="Audit">
      <div className={styles.page}>
        <div className={styles.heading}>
          <div>
            <h1>Superadmin Audit Log</h1>
            <p>Read-only audit history for active Superadmins.</p>
          </div>
          {canExport && (
            <div className={styles.printActions} aria-label="Print or save audit results">
              <button type="button" onClick={() => window.print()}>Print</button>
              <button type="button" disabled={savingPdf} onClick={() => void savePdf()}>
                {savingPdf ? "Preparing PDF…" : "Save as PDF"}
              </button>
              {pdfError && <p className={styles.pdfError} role="alert">{pdfError}</p>}
            </div>
          )}
        </div>

        <section className={`${workspaceStyles.card} ${styles.filterCard}`} aria-labelledby="audit-filters-title">
          <div className={workspaceStyles.cardHeading}>
            <h2 id="audit-filters-title">Filters</h2>
          </div>
          <form className={styles.filterForm} onSubmit={applyFilters}>
            <label className={workspaceStyles.field} htmlFor="audit-from">
              From
              <input
                id="audit-from"
                type="date"
                value={fields.from}
                onChange={(event) => setFields((current) => ({ ...current, from: event.target.value }))}
              />
            </label>
            <label className={workspaceStyles.field} htmlFor="audit-to">
              To
              <input
                id="audit-to"
                type="date"
                value={fields.to}
                onChange={(event) => setFields((current) => ({ ...current, to: event.target.value }))}
              />
            </label>
            <label className={workspaceStyles.field} htmlFor="audit-action">
              Action
              <select
                id="audit-action"
                value={fields.action}
                onChange={(event) => setFields((current) => ({ ...current, action: event.target.value }))}
              >
                <option value="">All actions</option>
                <option value="ADD">Add</option>
                <option value="EDIT">Edit</option>
                <option value="DELETE">Delete</option>
                <option value="RESTORE">Restore</option>
              </select>
            </label>
            <SearchAutocomplete
              id="audit-table"
              label="Table"
              fieldClassName={workspaceStyles.field}
              maxLength={30}
              value={fields.table}
              onValueChange={(value) => setFields((current) => ({ ...current, table: value }))}
              placeholder="Exact table name"
              loading={loading && suggestionEntries.length === 0}
              unavailable={accessDenied || Boolean(error)}
              suggestions={tableSuggestions}
              loadSuggestions={loadTableSuggestions}
            />
            <SearchAutocomplete
              id="audit-actor"
              label="Actor"
              fieldClassName={workspaceStyles.field}
              maxLength={50}
              value={fields.actor}
              onValueChange={(value) => setFields((current) => ({ ...current, actor: value }))}
              placeholder="Any actor"
              loading={loading && suggestionEntries.length === 0}
              unavailable={accessDenied || Boolean(error)}
              suggestions={actorSuggestions}
              loadSuggestions={loadActorSuggestions}
            />
            <DepartmentFilter className={workspaceStyles.field} value={fields.department} options={departments}
              onChange={value => setFields(current => ({...current, department:value}))} />
            <JobFilter className={workspaceStyles.field} value={fields.job} options={jobs}
              onChange={value => setFields(current => ({...current, job:value}))} />
            <div className={styles.filterActions}>
              <button className={workspaceStyles.primary} type="submit" disabled={loading}>Apply</button>
              <button className={workspaceStyles.secondary} type="button" disabled={loading} onClick={resetFilters}>Reset</button>
            </div>
          </form>
        </section>

        <section className={`${workspaceStyles.card} ${styles.resultsCard}`} aria-labelledby="audit-results-title">
          <div className={workspaceStyles.cardHeading}>
            <div>
              <h2 id="audit-results-title">Results</h2>
              <p>{appliedFilterSummary(appliedFilters)}</p>
            </div>
            <span className={styles.readOnly}>READ ONLY</span>
          </div>

          {loading && <p className={workspaceStyles.empty} role="status" aria-live="polite">Loading audit history…</p>}
          {accessDenied && <p className={styles.denied} role="alert">Access denied. Only active Superadmins can view audit history.</p>}
          {!loading && !accessDenied && !error && entries.length > 0 && (
            <p className={workspaceStyles.srOnly} role="status" aria-live="polite">
              {entries.length} audit entries loaded on page {page}{total > page * size ? ". More results are available." : "."}
            </p>
          )}
          {error && (
            <div className={styles.errorState} role="alert">
              <p>{error}</p>
              <button className={workspaceStyles.secondary} type="button" onClick={() => void load(appliedFilters, page, size)}>Try again</button>
            </div>
          )}
          {!loading && !accessDenied && !error && entries.length === 0 && (
            <p className={workspaceStyles.empty} role="status" aria-live="polite">No audit entries match these filters.</p>
          )}
          {!loading && !accessDenied && !error && entries.length > 0 && (
            <>
              <div
                className={`${workspaceStyles.tableWrap} ${styles.tableViewport}`}
                role="region"
                tabIndex={0}
                aria-label="Audit results table; scroll horizontally to see all columns"
              >
                <table className={`${workspaceStyles.table} ${styles.table}`}>
                  <caption className={workspaceStyles.srOnly}>Audit entries. Change details are collapsed until opened.</caption>
                  <thead>
                    <tr>
                      <th scope="col">When</th>
                      <th scope="col">Table / action</th>
                      <th scope="col">Record</th>
                      <th scope="col">Actor</th>
                      <th scope="col">Change details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry) => (
                      <tr key={entry.audit_id}>
                        <td><time dateTime={entry.action_at}>{formatTimestamp(entry.action_at)}</time></td>
                        <td>{entry.table_name} <span aria-hidden="true">·</span> {entry.action}</td>
                        <td>{entry.record_key ?? "—"}</td>
                        <td>{entry.action_by}
                          {entry.actor_role && <small> · {entry.actor_role}</small>}
                          {entry.department_code && <small> · {departments.find(department => department.code === entry.department_code)?.name ?? entry.department_code}</small>}
                          {entry.job_code && <small> · {jobs.find(job => job.code === entry.job_code)?.name ?? entry.job_code}</small>}
                        </td>
                        <td>
                          <details className={styles.changeDetails}>
                            <summary>View diff</summary>
                            {entry.changes.length === 0 ? (
                              <p className={styles.noChanges}>No visible field changes.</p>
                            ) : (
                              <div className={styles.diffTableWrap}>
                                <table className={styles.diffTable}>
                                  <caption className={workspaceStyles.srOnly}>
                                    Redacted field changes for {entry.record_key ?? `audit entry ${entry.audit_id}`}
                                  </caption>
                                  <thead>
                                    <tr><th scope="col">Field</th><th scope="col">Previous</th><th scope="col">Updated</th></tr>
                                  </thead>
                                  <tbody>
                                    {entry.changes.map((change) => (
                                      <tr key={change.field}>
                                        <th scope="row">{change.field}</th>
                                        <td>{change.before}</td>
                                        <td>{change.after}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </details>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <NumberedPagination page={page} size={size} total={total} label="audit entries"
                onPage={value => void load(appliedFilters,value,size)}
                onSize={value => {setSize(value);void load(appliedFilters,1,value);}} />
              <p className={styles.exportNote}>Print and PDF include this results page with redacted change details.</p>
            </>
          )}
        </section>
      </div>
    </ModuleWorkspace>
  );
}
