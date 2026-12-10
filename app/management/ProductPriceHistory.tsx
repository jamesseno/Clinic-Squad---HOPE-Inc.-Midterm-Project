"use client";

import { useEffect, useState } from "react";
import NumberedPagination from "@/components/NumberedPagination";
import styles from "@/components/ModuleWorkspace.module.css";
import { formatSaleTotal } from "@/lib/sales-display";

type PriceEntry = { effdate: string; unitprice: number | string | null };
type PriceHistoryResult = { prices?: PriceEntry[]; error?: string };

export default function ProductPriceHistory({ sku, name, close }: { sku: string; name: string; close: () => void }) {
  const [result, setResult] = useState<PriceHistoryResult | null>(null);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/products/${encodeURIComponent(sku)}/prices`, {
          cache: "no-store", signal: controller.signal,
        });
        const body = await response.json() as PriceHistoryResult;
        if (controller.signal.aborted) return;
        setResult(response.ok ? body : { error: body.error ?? "Could not load price history." });
      } catch {
        if (!controller.signal.aborted) setResult({ error: "Could not reach the price history service." });
      }
    }
    void load();
    return () => controller.abort();
  }, [sku]);

  const prices = result?.prices ?? [];
  return (
    <>
      <p>{name} · {sku}</p>
      {!result && <p className={styles.empty} role="status">Loading price history…</p>}
      {result?.error && <p className={styles.error} role="alert">{result.error}</p>}
      {result && !result.error && (prices.length === 0
        ? <p className={styles.empty}>No price history recorded.</p>
        : <>
          <div className={styles.tableWrap} role="region" aria-label="Price history records" tabIndex={0}>
            <table className={styles.table}>
              <thead><tr><th scope="col">Effective date</th><th scope="col">Unit price</th></tr></thead>
              <tbody>{prices.slice((page - 1) * size, page * size).map(price => (
                <tr key={price.effdate}>
                  <td>{price.effdate}</td>
                  <td>{price.unitprice === null ? "—" : formatSaleTotal(Number(price.unitprice))}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <NumberedPagination label="prices" total={prices.length} page={page} size={size}
            onPage={setPage} onSize={next => { setSize(next); setPage(1); }} />
        </>)}
      <div className={styles.formActions}>
        <button className={styles.secondary} type="button" onClick={close}>Close</button>
      </div>
    </>
  );
}
