"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatSaleTotal } from "@/lib/sales-display";
import styles from "./Dashboard.module.css";

interface Summary {
  activeCustomers?: number;
  activeProducts?: number;
  openPurchaseOrders?: number;
  salesRevenue?: { amount: number; incomplete: number; from: string; to: string };
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date));
}

export default function DashboardSummary() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/dashboard/summary", { signal: controller.signal });
        if (!response.ok) {
          if (response.status !== 401 && response.status !== 403) setUnavailable(true);
          return;
        }
        const result = await response.json() as Summary;
        if (!controller.signal.aborted) setSummary(result);
      } catch {
        if (!controller.signal.aborted) setUnavailable(true);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  if (unavailable) return <p className={styles.moduleNotice} role="status">Business summary unavailable.</p>;
  if (!summary || !Object.keys(summary).length) return null;

  const cards = [
    { label: "Active customers", count: summary.activeCustomers, href: "/customers" },
    { label: "Active products", count: summary.activeProducts, href: "/products" },
    { label: "Open purchase orders", count: summary.openPurchaseOrders, href: "/operations#operations-purchase-orders" },
  ];
  const revenue = summary.salesRevenue;

  return (
    <section className={styles.businessSummary} aria-labelledby="business-summary-title">
      <h2 id="business-summary-title">Business summary</h2>
      <div className={styles.businessSummaryGrid}>
        {cards.map(({ label, count, href }) => count === undefined ? null : (
          <Link className={styles.summaryCard} key={href} href={href}>
            <span>{label}</span>
            <strong>{count.toLocaleString("en-PH")}</strong>
          </Link>
        ))}
        {revenue && (
          <Link className={styles.summaryCard} href="/sales">
            <span>Sales revenue this month</span>
            <strong>{formatSaleTotal(revenue.amount)}</strong>
            <small>{formatDate(revenue.from)} – {formatDate(revenue.to)}</small>
            {revenue.incomplete > 0 && (
              <small>Excludes {revenue.incomplete.toLocaleString("en-PH")} incomplete {revenue.incomplete === 1 ? "sale" : "sales"}</small>
            )}
          </Link>
        )}
      </div>
    </section>
  );
}
