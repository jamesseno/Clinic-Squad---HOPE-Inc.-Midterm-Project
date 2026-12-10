"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import NumberedPagination from "@/components/NumberedPagination";
import { useDebouncedSearch } from "@/components/SearchAutocomplete";
import styles from "@/components/ModuleWorkspace.module.css";
import { formatSaleTotal } from "@/lib/sales-display";

type BalanceRow = {
  custno: string;
  custname: string | null;
  sales_total: number | null;
  payments_total: number | null;
  balance: number | null;
};

type BalanceResult = {
  rows: BalanceRow[];
  total: number;
  error?: string;
};

const amount = (value: number | null) => value === null ? "Unavailable" : formatSaleTotal(value);

export default function CustomerBalancesPage() {
  const [search, setSearch] = useState("");
  const query = useDebouncedSearch(search.trim());
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const params = new URLSearchParams({ q: query, page: String(page), size: String(size) }).toString();
  const [result, setResult] = useState<(BalanceResult & { params: string }) | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/payments/customer-balances?${params}`, { signal: controller.signal, cache: "no-store" });
        const data = await response.json() as BalanceResult;
        if (controller.signal.aborted) return;
        if (response.status === 416 && page > 1) {
          setPage(1);
          return;
        }
        setResult(response.ok
          ? { ...data, params }
          : { rows: [], total: 0, params, error: data.error ?? "Could not load customer balances." });
      } catch {
        if (!controller.signal.aborted) {
          setResult({ rows: [], total: 0, params, error: "Could not reach the customer balances service." });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [params, page]);

  const loading = search.trim() !== query || result?.params !== params;
  const balances = loading ? null : result;

  return (
    <ModuleWorkspace section="Customer Balances">
      <div className={styles.heading}>
        <div>
          <h1>Customer Balances</h1>
          <p>Review sales totals, recorded payments, and the amount each customer owes.</p>
        </div>
        <Link className={styles.secondary} href="/management/orders">Back to Sales &amp; Orders</Link>
      </div>
      <section className={styles.card} aria-label="Customer balances">
        <div className={styles.toolbar}>
          <label className={styles.field}>Search customers
            <input className={styles.search} type="search" maxLength={100} placeholder="Customer name or code"
              value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} />
          </label>
        </div>
        {loading && <p className={styles.empty} role="status">Loading balances…</p>}
        {balances?.error && <p className={styles.error} role="alert">{balances.error}</p>}
        {balances && !balances.error && <>
          {balances.rows.length === 0 ? <p className={styles.empty}>No matching customers.</p> :
            <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Customer balances table">
              <table className={styles.table}>
                <thead><tr>
                  <th scope="col">Customer</th>
                  <th scope="col">Sales total</th>
                  <th scope="col">Payments</th>
                  <th scope="col">Balance</th>
                </tr></thead>
                <tbody>{balances.rows.map(row => (
                  <tr key={row.custno}>
                    <th scope="row">{row.custname || row.custno}
                      {row.custname && <span className={styles.muted}> · {row.custno}</span>}
                    </th>
                    <td>{amount(row.sales_total)}</td>
                    <td>{amount(row.payments_total)}</td>
                    <td>{amount(row.balance)}{row.balance !== null && row.balance < 0 && " · Overpaid"}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>}
          <NumberedPagination label="customers" total={balances.total} page={page} size={size}
            onPage={setPage} onSize={nextSize => { setSize(nextSize); setPage(1); }} />
        </>}
      </section>
    </ModuleWorkspace>
  );
}
