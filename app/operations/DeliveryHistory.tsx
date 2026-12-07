"use client";

import { useEffect, useRef, useState } from "react";
import styles from "@/components/ModuleWorkspace.module.css";
import local from "./Operations.module.css";

type Delivery = {
  receipt_id: string;
  quantity: number;
  received_at: string;
  recorded_by: string;
};

const pageSize = 25;
const deliveryDate = new Intl.DateTimeFormat("en-PH", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila",
});

export default function DeliveryHistory({ orderId, orderNo, receivedQuantity, onClose }: {
  orderId: string;
  orderNo: number;
  receivedQuantity: number;
  onClose: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<{ deliveries: Delivery[]; hasMore: boolean } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    const params = new URLSearchParams({ deliveryOrder: orderId, offset: String(offset) });
    fetch("/api/operations?" + params, { signal: abort.signal, cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Could not load delivery history.");
        if (!abort.signal.aborted) setResult(body);
      })
      .catch(err => {
        if (!abort.signal.aborted) {
          setError(err instanceof Error ? err.message : "Could not load delivery history.");
        }
      });
    return () => abort.abort();
  }, [orderId, offset, attempt]);

  function changePage(next: number) {
    setResult(null);
    setError("");
    setOffset(next);
  }

  return (
    <section id="purchase-delivery-history" className={local.deliveryHistory} aria-labelledby="purchase-delivery-title">
      <div className={styles.cardHeading}>
        <h3 id="purchase-delivery-title" ref={heading} tabIndex={-1}>Deliveries for PO-{orderNo}</h3>
        <button type="button" className={styles.secondary} onClick={onClose}>Close delivery history</button>
      </div>
      {error ? <>
        <p role="alert" className={styles.error}>{error}</p>
        <div className={styles.toolbar}>
          <button type="button" className={styles.secondary} onClick={() => {
            setError("");
            setAttempt(previous => previous + 1);
          }}>Retry delivery history</button>
          {offset > 0 && <button type="button" className={styles.secondary}
            onClick={() => changePage(offset - pageSize)}>Previous deliveries</button>}
        </div>
      </> : !result ? <p className={styles.notice} role="status">Loading deliveries…</p> : <>
        {result.deliveries.length ? <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Date recorded (Manila)</th><th scope="col">Quantity</th><th scope="col">Recorded by</th></tr></thead>
            <tbody>{result.deliveries.map(delivery => <tr key={delivery.receipt_id}>
              <td><time dateTime={delivery.received_at}>{deliveryDate.format(new Date(delivery.received_at))}</time></td>
              <td>{delivery.quantity}</td><td>{delivery.recorded_by}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p className={styles.notice}>
          {receivedQuantity > 0 && offset === 0 ? "This order has received stock without individual delivery records." : "No deliveries on this page."}
        </p>}
        {(offset > 0 || result.hasMore) && <div className={styles.toolbar}>
          <button type="button" className={styles.secondary} disabled={offset === 0}
            onClick={() => changePage(offset - pageSize)}>Previous deliveries</button>
          <span>Page {offset / pageSize + 1}</span>
          <button type="button" className={styles.secondary} disabled={!result.hasMore}
            onClick={() => changePage(offset + pageSize)}>More deliveries</button>
        </div>}
      </>}
    </section>
  );
}
