"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import shared from "@/components/ModuleWorkspace.module.css";
import { formatSaleTotal } from "@/lib/sales-display";
import styles from "./SalesDetail.module.css";

interface RecordEntry {
  code: string;
  description: string | null;
  value: number | string | null;
  is_deleted: boolean;
  stamp: string | null;
}

interface HistoryResponse {
  records: RecordEntry[];
  canChange: boolean;
  error?: string;
}

export default function SaleRecordHistory({ transno, kind, revision, onChanged }: {
  transno: string;
  kind: "lines" | "payments";
  revision: number;
  onChanged: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const payments = kind === "payments";
  const title = payments ? "Payment status and stamps" : "Sale line status and stamps";
  const endpoint = `/api/sales/${encodeURIComponent(transno)}/history?kind=${kind}`;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        const body = await response.json() as HistoryResponse;
        if (controller.signal.aborted) return;
        if (response.status === 401) { router.replace("/"); return; }
        if (!response.ok) throw new Error(body.error ?? "Could not load record history.");
        setHistory(body);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setHistory(null);
        setError(cause instanceof Error ? cause.message : "Could not reach the record history service.");
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, open, revision, router]);

  async function changeStatus(record: RecordEntry) {
    if (saving) return;
    const deleted = !record.is_deleted;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: record.code, deleted }),
      });
      if (response.status === 401) { router.replace("/"); return; }
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error ?? "Could not change the record status.");
      }
      setConfirm(null);
      setHistory(null);
      setNotice(deleted ? "Payment voided." : payments ? "Payment restored." : "Sale line restored.");
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not confirm the change.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={styles.recordHistory}>
      <button className={styles.historyToggle} type="button" aria-expanded={open} aria-controls={`${kind}-record-history`}
        onClick={() => { setOpen(!open); setError(""); setConfirm(null); }}>
        {title}
        <span className={styles.historyChevron} aria-hidden="true" />
      </button>
      <div id={`${kind}-record-history`} hidden={!open} className={styles.historyPanel}>
        {error && <p className={shared.error} role="alert">{error}</p>}
        {notice && <p className={shared.notice} role="status">{notice}</p>}
        {history ? (history.records.length > 0 ? (
          <div className={`${styles.linesWrap} ${styles.historyTableWrap}`} role="region" aria-label={title} tabIndex={0}>
            <table className={`${styles.linesTable} ${styles.historyTable}`}>
              <thead><tr>
                <th scope="col">{payments ? "Official receipt" : "Product"}</th>
                {payments && <th scope="col">Date</th>}
                <th scope="col">{payments ? "Amount" : "Quantity"}</th>
                <th scope="col">Status</th>
                <th scope="col">Stamp</th>
                {history.canChange && <th scope="col">Actions</th>}
              </tr></thead>
              <tbody>
                {history.records.map((record) => (
                  <tr key={record.code} className={record.is_deleted ? styles.inactiveRecord : undefined}>
                    <td data-label={payments ? "Official receipt" : "Product"}><strong>{record.code}</strong>{!payments && <span className={styles.productDescription}>{record.description}</span>}</td>
                    {payments && <td data-label="Date">{record.description ?? "—"}</td>}
                    <td data-label={payments ? "Amount" : "Quantity"}>{payments ? formatSaleTotal(record.value === null ? null : Number(record.value)) : record.value ?? "—"}</td>
                    <td data-label="Status">
                      <span className={record.is_deleted ? styles.inactiveStatus : styles.activeStatus}>
                        {record.is_deleted ? "Inactive" : "Active"}
                      </span>
                    </td>
                    <td data-label="Stamp" className={styles.historyStamp}>{record.stamp ?? "—"}</td>
                    {history.canChange && (
                      <td data-label="Actions" className={styles.rowActions}>
                        {(record.is_deleted || payments) && (confirm === record.code ? (
                          <div className={shared.actions}>
                            <button className={shared.primary} type="button" disabled={saving} onClick={() => void changeStatus(record)}>
                              {record.is_deleted ? "Confirm restore" : "Confirm void"}
                            </button>
                            <button className={shared.secondary} type="button" disabled={saving} onClick={() => setConfirm(null)}>Cancel</button>
                          </div>
                        ) : (
                          <button className={record.is_deleted ? shared.secondary : shared.danger}
                            type="button" disabled={saving} onClick={() => setConfirm(record.code)}
                            aria-label={`${record.is_deleted ? "Restore" : "Void"} ${record.code}`}>
                            {record.is_deleted ? "Restore" : "Void"}
                          </button>
                        ))}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className={shared.empty}>No {payments ? "receipts" : "sale lines"} to show.</p>) :
          !error && <p className={shared.empty} role="status">Loading record history…</p>}
      </div>
    </div>
  );
}
