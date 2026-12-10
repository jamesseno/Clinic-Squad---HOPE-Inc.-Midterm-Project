"use client";

import { useState, type FormEvent } from "react";
import shared from "@/components/ModuleWorkspace.module.css";
import styles from "./Management.module.css";

interface Quote { product: string; quantity: number; rule: string | null; unit: number; subtotal: number; tax: number; total: number; }
const currency = new Intl.NumberFormat("en-PH",{style:"currency",currency:"USD"});

export default function PriceQuote({ close, preview }: { close: () => void; preview: string }) {
  const [quote,setQuote] = useState<Quote | null>(null);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  async function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams({section:"pricing",tab:"quote",preview,
      sku:String(form.get("sku")), quantity:String(form.get("quantity"))});
    setBusy(true);setError("");setQuote(null);
    try {
      const response = await fetch(`/api/management?${params}`,{cache:"no-store"});
      const result = await response.json();
      if (response.ok) setQuote(result);
      else setError(result.error ?? "Could not calculate a quote.");
    } catch { setError("Could not reach the pricing service."); }
    finally { setBusy(false); }
  }
  return <form className={styles.form} onSubmit={calculate}>
    <div className={styles.formGrid}>
      <label className={shared.field}>SKU<input name="sku" maxLength={6} required /></label>
      <label className={shared.field}>Quantity<input name="quantity" type="number" min={1} max={999999} defaultValue={1} required /></label>
    </div>
    {error && <p className={shared.error} role="alert">{error}</p>}
    {quote && <div className={styles.metric} role="status">
      <strong>{currency.format(quote.total)}</strong>
      <span>{quote.product} · {quote.quantity} × {currency.format(quote.unit)}</span>
      <span>Subtotal {currency.format(quote.subtotal)} · Tax {currency.format(quote.tax)}</span>
      {quote.rule && <span>Applied rule: {quote.rule}</span>}
    </div>}
    <div className={styles.controls}>
      <button className={shared.primary} disabled={busy}>Calculate price</button>
      <button className={shared.secondary} type="button" onClick={close}>Close</button>
    </div>
  </form>;
}
