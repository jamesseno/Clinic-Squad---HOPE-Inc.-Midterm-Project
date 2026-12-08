"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import shared from "@/components/ModuleWorkspace.module.css";
import { formatSaleTotal } from "@/lib/sales-display";
import styles from "./SalesDetail.module.css";
import SaleRecordHistory from "./SaleRecordHistory";

export interface SalePaymentPermissions {
  view: boolean;
  add: boolean;
  history?: boolean;
}

type Money = number | string | null;
type PaymentFields = "orno" | "paydate" | "amount";
type PaymentFieldErrors = Partial<Record<PaymentFields, string>>;

interface SaleBalance {
  payments_total: Money;
  balance: Money;
  payments: { orno: string; paydate: string | null; amount: Money }[];
}

interface BalanceResponse {
  saleBalance?: SaleBalance;
  error?: string;
}

function paymentAmount(value: Money) {
  return formatSaleTotal(value === null ? null : Number(value));
}

export default function SalePayments({
  transno,
  permissions,
  saleRevision,
}: {
  transno: string;
  permissions: SalePaymentPermissions;
  saleRevision: number;
}) {
  const router = useRouter();
  const [balance, setBalance] = useState<SaleBalance | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(permissions.view);
  const [balanceError, setBalanceError] = useState("");
  const [balanceRevision, setBalanceRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<PaymentFieldErrors>({});
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!permissions.view) return;
    const controller = new AbortController();

    async function loadBalance() {
      setBalanceLoading(true);
      setBalanceError("");
      setBalance(null);

      try {
        const params = new URLSearchParams({ transno });
        const response = await fetch(`/api/payments?${params}`, { signal: controller.signal });
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        const body = await response.json() as BalanceResponse;
        if (controller.signal.aborted) return;
        if (!response.ok || !body.saleBalance) {
          setBalanceError(body.error ?? "Could not load the payment balance.");
          return;
        }
        setBalance(body.saleBalance);
      } catch {
        if (!controller.signal.aborted) setBalanceError("Could not reach the payment service.");
      } finally {
        if (!controller.signal.aborted) setBalanceLoading(false);
      }
    }

    void loadBalance();
    return () => controller.abort();
  }, [balanceRevision, permissions.view, router, saleRevision, transno]);

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!permissions.add || saving) return;
    const form = event.currentTarget;
    const input = new FormData(form);
    setSaving(true);
    setFormError("");
    setFieldErrors({});
    setNotice("");

    try {
      const response = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transno,
          orno: input.get("orno"),
          paydate: input.get("paydate"),
          amount: input.get("amount"),
        }),
      });
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      if (!response.ok) {
        const body = await response.json() as { error?: string; fieldErrors?: PaymentFieldErrors };
        setFormError(body.error ?? "Could not record the payment.");
        setFieldErrors(body.fieldErrors ?? {});
        return;
      }

      form.reset();
      setNotice("Payment recorded.");
      if (permissions.view) setBalanceRevision((current) => current + 1);
    } catch {
      setFormError("Could not confirm the payment. Check the receipt number before retrying.");
    } finally {
      setSaving(false);
    }
  }

  const settled = balance?.balance != null && Number(balance.balance) <= 0;

  return (
    <section className={shared.card} aria-labelledby="sale-payments-title">
      <div className={shared.cardHeading}>
        <div>
          <h2 id="sale-payments-title">Payments</h2>
        </div>
      </div>

      {permissions.view && (
        <>
          {balanceLoading && <p className={shared.empty} role="status">Loading payments…</p>}
          {balanceError && (
            <div className={styles.paymentFeedback}>
              <p className={shared.error} role="alert">{balanceError}</p>
              <button className={shared.secondary} type="button" onClick={() => setBalanceRevision((current) => current + 1)}>Retry payment lookup</button>
            </div>
          )}
          {balance && (
            <>
              <dl className={`${styles.summaryGrid} ${styles.paymentSummary}`} aria-live="polite">
                <div className={styles.summaryItem}>
                  <dt>Total paid</dt>
                  <dd>{paymentAmount(balance.payments_total)}</dd>
                </div>
                <div className={styles.summaryItem}>
                  <dt>Balance</dt>
                  <dd className={styles.balanceValue}>{paymentAmount(balance.balance)}</dd>
                </div>
              </dl>
              {balance.payments.length > 0 ? (
                <div className={styles.linesWrap} role="region" aria-label="Payment receipts" tabIndex={0}>
                  <table className={styles.linesTable}>
                    <thead><tr><th scope="col">Official receipt</th><th scope="col">Date</th><th scope="col">Amount</th></tr></thead>
                    <tbody>
                      {balance.payments.map((payment) => (
                        <tr key={payment.orno}>
                          <td data-label="Official receipt">{payment.orno}</td>
                          <td data-label="Date">{payment.paydate ?? "—"}</td>
                          <td data-label="Amount">{paymentAmount(payment.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className={shared.empty}>No payments recorded.</p>}
            </>
          )}
        </>
      )}

      {permissions.history && (
        <SaleRecordHistory
          transno={transno} kind="payments" revision={saleRevision + balanceRevision}
          onChanged={() => setBalanceRevision((current) => current + 1)}
        />
      )}

      {notice && <p className={`${styles.paymentFeedback} ${shared.notice}`} role="status">{notice}</p>}
      {permissions.add && (settled ? (
        <p className={shared.empty}>This sale has no outstanding balance.</p>
      ) : (
        <form className={styles.paymentForm} onSubmit={recordPayment} aria-label="Record payment">
          {formError && <p className={`${styles.paymentFormError} ${shared.error}`} role="alert">{formError}</p>}
          <label className={shared.field}>
            Official receipt number
            <input name="orno" placeholder="OR000001" maxLength={8} required disabled={saving} aria-invalid={fieldErrors.orno ? true : undefined} aria-describedby={fieldErrors.orno ? "payment-orno-error" : undefined} />
            {fieldErrors.orno && <span id="payment-orno-error">{fieldErrors.orno}</span>}
          </label>
          <label className={shared.field}>
            Payment date
            <input name="paydate" type="date" required disabled={saving} aria-invalid={fieldErrors.paydate ? true : undefined} aria-describedby={fieldErrors.paydate ? "payment-date-error" : undefined} />
            {fieldErrors.paydate && <span id="payment-date-error">{fieldErrors.paydate}</span>}
          </label>
          <label className={shared.field}>
            Amount
            <input name="amount" inputMode="decimal" maxLength={11} required disabled={saving} aria-invalid={fieldErrors.amount ? true : undefined} aria-describedby={fieldErrors.amount ? "payment-amount-error" : undefined} />
            {fieldErrors.amount && <span id="payment-amount-error">{fieldErrors.amount}</span>}
          </label>
          <button className={shared.primary} type="submit" disabled={saving}>{saving ? "Recording…" : "Record Payment"}</button>
        </form>
      ))}
    </section>
  );
}
