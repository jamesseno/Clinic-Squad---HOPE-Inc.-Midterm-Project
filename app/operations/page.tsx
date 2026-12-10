"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import SearchAutocomplete, { type SearchSuggestion } from "@/components/SearchAutocomplete";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import { formatSaleTotal as formatMoney } from "@/lib/sales-display";
import styles from "@/components/ModuleWorkspace.module.css";
import local from "./Operations.module.css";
import DeliveryHistory from "./DeliveryHistory";

type Sale = {
  transno: string;
  custno: string | null;
  salesdate: string;
  transaction_total: number | null;
  payments_total: number | null;
  balance: number | null;
};
type Stock = { prodcode: string; description: string | null; unit: string | null; on_hand: number | null; reorder_level: number | null };
type Approval = { request_id: string; kind: "price" | "void"; reference: string; reason: string; status: string;
  requester_id: string; price: number | null; effective_date: string | null };
type PurchaseOrder = {
  order_id: string;
  order_no: number;
  prodcode: string;
  supplier: string;
  quantity: number;
  status: "ordered" | "received" | "cancelled";
  received_quantity?: number;
};
type Snapshot = {
  manager: boolean;
  actor: string;
  canStock: boolean;
  canPrice: boolean;
  canVoid: boolean;
  canReviewPrice: boolean;
  canReviewVoid: boolean;
  totals?: { sales: number; payments: number; outstanding: number; incomplete: number; paymentIncomplete: number; count: number };
  sales?: Sale[];
  payments?: { orno: string; transno: string; paydate: string; amount: number | null }[];
  overdue?: { transno: string; due_date: string }[];
  customers?: { custno: string; custname: string | null; payterm: string | null }[];
  inventory?: Stock[];
  lowStock?: { count: number; products: Stock[] } | null;
  purchaseOrders?: PurchaseOrder[] | null;
  purchaseOrdersError?: string | null;
  movements?: { movement_id: number; prodcode: string; kind: string; quantity: number; note: string }[];
  accounts?: { id: string; empno: string | null; first_name: string; last_name: string }[];
  pendingAccounts?: number;
  offboarded?: { empno: string; departure_date: string; actor_name: string; completed_at: string }[];
  approvals: Approval[];
};

function operationsSuggestions(suggestionData: Snapshot | null): SearchSuggestion[] {
  return [
    ...(suggestionData?.inventory ?? []).map((product) => ({
      id: `product-${product.prodcode}`,
      value: product.prodcode,
      label: product.description || product.prodcode,
      detail: [product.prodcode, product.on_hand === null ? null : `${product.on_hand} in stock`].filter(Boolean).join(" · "),
    })),
    ...(suggestionData?.purchaseOrders ?? []).map((order) => ({
      id: `order-${order.order_id}`,
      value: `PO-${order.order_no}`,
      label: `PO-${order.order_no}`,
      detail: `${order.supplier} · ${order.prodcode} · ${order.status}`,
    })),
    ...(suggestionData?.sales ?? []).map((sale) => ({
      id: `sale-${sale.transno}`,
      value: sale.transno,
      label: sale.transno,
      detail: [sale.custno, formatMoney(sale.transaction_total)].filter(Boolean).join(" · "),
    })),
    ...(suggestionData?.customers ?? []).map((customer) => ({
      id: `customer-${customer.custno}`,
      value: customer.custno,
      label: customer.custname || customer.custno,
      detail: [customer.custno, customer.payterm].filter(Boolean).join(" · "),
    })),
    ...(suggestionData?.accounts ?? []).map((account) => ({
      id: `account-${account.id}`,
      value: account.empno || `${account.first_name} ${account.last_name}`,
      label: `${account.first_name} ${account.last_name}`,
      detail: account.empno ?? undefined,
    })),
  ];
}

function downloadCsv(name: string, headings: string[], rows: (string | number | null)[][]) {
  const csv = [headings, ...rows].map(row => row.map(cell => {
    const raw = String(cell ?? "");
    const safe = typeof cell === "string" && /^[\s]*[=+\-@]|^[\t\r\n]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name + ".csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function OperationsNavigation({ data }: { data: Snapshot }) {
  useEffect(() => {
    // The workspace and its data load after the initial page navigation.
    const anchor = window.location.hash.slice(1);
    if (anchor.startsWith("operations-")) document.getElementById(anchor)?.scrollIntoView();
  }, []);

  return (
    <nav className={`${styles.toolbar} ${local.sectionLinks}`} aria-label="Operations sections">
      <a className={styles.secondary} href="#operations-alerts">Notifications</a>
      {data.totals && <a className={styles.secondary} href="#operations-sales">Sales and collections</a>}
      {data.inventory && <a className={styles.secondary} href="#operations-inventory">Inventory</a>}
      {(data.canStock || data.manager) && <a className={styles.secondary} href="#operations-purchase-orders">Purchase Orders &amp; Deliveries</a>}
      <a className={styles.secondary} href="#operations-approvals">Approvals</a>
      {data.manager && <a className={styles.secondary} href="#operations-offboarding">Offboarding</a>}
    </nav>
  );
}

export default function OperationsPage() {
  const [today] = useState(() => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila",
    year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()));
  const [filters, setFilters] = useState({ from: today.slice(0, 7) + "-01", to: today, search: "" });
  const [search, setSearch] = useState("");
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Snapshot | null>(null);
  const [unfilteredData, setUnfilteredData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [unpaid, setUnpaid] = useState(false);
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [kind, setKind] = useState<"price" | "void">("void");
  const [stockProduct, setStockProduct] = useState("");
  const [orderProduct, setOrderProduct] = useState("");
  const [historyOrderId, setHistoryOrderId] = useState<string | null>(null);
  const pendingOrder = useRef<{ id: string; signature: string } | null>(null);
  const pendingReceipts = useRef(new Map<string, { id: string; quantity: number }>());
  const [account, setAccount] = useState("");

  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/operations?" + new URLSearchParams({ ...filters, unpaid: String(unpaid) }), { signal: abort.signal, cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Could not load Operations.");
        setData(body);
        if (!filters.search.trim()) setUnfilteredData(body);
      })
      .catch(err => {
        if (!abort.signal.aborted) {
          setData(null);
          setError(err instanceof Error ? err.message : "Could not load Operations.");
        }
      });
    return () => abort.abort();
  }, [filters, revision, unpaid]);

  const suggestionData = unfilteredData ?? data;
  const { from, to } = filters;
  const loadSuggestions = useCallback(async (query: string, signal: AbortSignal) => {
    const params = new URLSearchParams({ from, to, search: query, unpaid: String(unpaid), suggest: "true" });
    const response = await fetch(`/api/operations?${params}`, { signal, cache: "no-store" });
    if (!response.ok) throw new Error("Could not load Operations suggestions.");
    return operationsSuggestions(await response.json() as Snapshot);
  }, [from, to, unpaid]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setError("");
    setNotice("");
    setFilters({ from: String(values.get("from")), to: String(values.get("to")), search: String(values.get("search")) });
  }

  async function submit(action: Record<string, unknown>, message: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/operations", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action),
      });
      if (!response.ok) throw new Error((await response.json()).error ?? "Could not save the change.");
      setNotice(message);
      setRevision(previous => previous + 1);
      document.getElementById("operations-feedback")?.scrollIntoView({ block: "nearest" });
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the change.");
      document.getElementById("operations-feedback")?.scrollIntoView({ block: "nearest" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submitForm(event: FormEvent<HTMLFormElement>, action: string, message: string) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await submit({ ...Object.fromEntries(new FormData(form)), action }, message)) {
      form.reset();
      if (action === "offboard") setAccount("");
      if (action === "movement") setStockProduct("");
    }
  }

  async function createPurchaseOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const signature = JSON.stringify(values);
    if (pendingOrder.current?.signature !== signature) {
      pendingOrder.current = { id: crypto.randomUUID(), signature };
    }
    if (await submit({ ...values, id: pendingOrder.current.id, action: "createPurchaseOrder" }, "Purchase order recorded.")) {
      pendingOrder.current = null;
      form.reset();
      setOrderProduct("");
    }
  }

  async function receivePurchaseOrder(event: FormEvent<HTMLFormElement>, order: PurchaseOrder) {
    event.preventDefault();
    const form = event.currentTarget;
    const quantity = Number(new FormData(form).get("received"));
    if (!window.confirm(`Receive ${quantity} units on PO-${order.order_no} and add them to Inventory?`)) return;

    let receipt = pendingReceipts.current.get(order.order_id);
    if (receipt?.quantity !== quantity) {
      receipt = { id: crypto.randomUUID(), quantity };
      pendingReceipts.current.set(order.order_id, receipt);
    }
    if (await submit({ action: "receivePurchaseOrder", id: order.order_id, receipt: receipt.id, quantity },
      "Delivery recorded and stock updated.")) {
      pendingReceipts.current.delete(order.order_id);
      form.reset();
    }
  }

  function cancelPurchaseOrder(order: PurchaseOrder) {
    if (!window.confirm(`Cancel the outstanding quantity on PO-${order.order_no}?`)) return;
    void submit({ action: "closePurchaseOrder", id: order.order_id, status: "cancelled" }, "Purchase order cancelled.");
  }

  const sales = data?.sales ?? [];
  const requestKind = kind === "void" && data?.canVoid ? "void" : data?.canPrice ? "price" : "void";
  const selectedAccount = data?.accounts?.find(entry => entry.id === account);
  const lowStockCount = data?.lowStock?.count ?? 0;
  const inventory = lowStockOnly && data?.lowStock ? data.lowStock.products : data?.inventory ?? [];
  const stockOptions = lowStockOnly
    ? [...inventory, ...(data?.inventory ?? []).filter(product => product.prodcode === stockProduct
        && !inventory.some(item => item.prodcode === stockProduct))]
    : inventory;
  const selectedStock = stockOptions.find(product => product.prodcode === stockProduct);
  const historyOrder = data?.purchaseOrders?.find(order => order.order_id === historyOrderId);
  const pending = data?.approvals.filter(request => request.status === "pending") ?? [];

  return (
    <ModuleWorkspace section="Operations">
      <div className={styles.heading}>
        <div><h1>Operations</h1><p>Track collections, inventory, approvals and employee offboarding.</p></div>
      </div>
      {data && <OperationsNavigation data={data} />}
      <form className={`${styles.form} ${local.filters}`} onSubmit={applyFilters}>
        <label className={styles.field}>Sales and payment dates from<input name="from" type="date" defaultValue={filters.from} required /></label>
        <label className={styles.field}>To<input name="to" type="date" defaultValue={filters.to} required /></label>
        <SearchAutocomplete
          id="operations-search"
          name="search"
          label="Search records, products or suppliers"
          fieldClassName={styles.field}
          value={search}
          onValueChange={setSearch}
          loading={!suggestionData && !error}
          unavailable={!suggestionData && Boolean(error)}
          suggestions={operationsSuggestions(suggestionData)}
          loadSuggestions={loadSuggestions}
        />
        <button type="submit" className={styles.primary}>Apply filters</button>
      </form>
      <div id="operations-feedback" aria-live="polite" className={local.feedback}>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        {notice && <p role="status" className={styles.notice}>{notice}</p>}
        {!data && !error && <p role="status">Loading Operations…</p>}
      </div>
      {data && <>
        <section aria-labelledby="operations-alerts" className={styles.card}>
          <div className={styles.cardHeading}><h2 id="operations-alerts">Notifications</h2></div>
          <ul className={local.list}>
            {!!data.pendingAccounts && <li><Link href="/users">{data.pendingAccounts} accounts awaiting approval</Link></li>}
            {!!pending.length && <li><a href="#operations-approvals">{pending.length} change requests pending</a></li>}
            {data.overdue?.map(sale => <li key={sale.transno}><Link href={`/sales/${encodeURIComponent(sale.transno)}`}>Sale {sale.transno} overdue</Link> since {sale.due_date}</li>)}
            {lowStockCount > 0 && <li>
              <a href="#operations-inventory" onClick={() => setLowStockOnly(true)}>
                {lowStockCount} {lowStockCount === 1 ? "product needs" : "products need"} reordering
              </a>
            </li>}
            {!data.pendingAccounts && !pending.length && !data.overdue?.length && !lowStockCount && <li>No notifications.</li>}
          </ul>
        </section>

        {data.totals && <section className={styles.card} aria-labelledby="operations-sales">
          <div className={styles.cardHeading}><h2 id="operations-sales">Sales and collections</h2></div>
          <dl className={local.totals}>
            <div><dt>Sales in period</dt><dd>{formatMoney(data.totals.sales)}</dd></div>
            <div><dt>Payments received in period</dt><dd>{formatMoney(data.totals.payments)}</dd></div>
            <div><dt>Current unpaid balance on matching sales</dt><dd>{formatMoney(data.totals.outstanding)}</dd></div>
          </dl>
          {(data.totals.incomplete > 0 || data.totals.paymentIncomplete > 0) && <p className={styles.notice}>Totals exclude incomplete amounts. Matching sales with incomplete balances: {data.totals.incomplete}. Receipts in period without an amount: {data.totals.paymentIncomplete}.</p>}
          <div className={styles.toolbar}>
            <label><input type="checkbox" checked={unpaid} onChange={event => setUnpaid(event.target.checked)} /> Unpaid only</label>
            <button className={styles.secondary} type="button" disabled={!sales.length} onClick={() => downloadCsv("sales-and-collections", ["Transaction", "Date", "Customer", "Sale total", "Paid to date", "Balance"], sales.map(s => [s.transno, s.salesdate, s.custno, s.transaction_total, s.payments_total, s.balance]))}>Export shown sales</button>
            <button className={styles.secondary} type="button" disabled={!data.payments?.length} onClick={() => downloadCsv("payments", ["Receipt", "Sale", "Payment date", "Amount"], (data.payments ?? []).map(payment => [payment.orno, payment.transno, payment.paydate, payment.amount]))}>Export latest 100 matching payments</button>
          </div>
          {data.totals.count > 100 && <p className={styles.notice}>Showing the latest 100 matching sales. Narrow the filters for more specific results.</p>}
          <div className={styles.tableWrap}><table className={styles.table}>
            <thead><tr><th scope="col">Sale</th><th scope="col">Date</th><th scope="col">Total</th><th scope="col">Paid to date</th><th scope="col">Balance</th></tr></thead>
            <tbody>{sales.map(sale => <tr key={sale.transno}>
              <th scope="row"><Link href={`/sales/${encodeURIComponent(sale.transno)}`}>{sale.transno}</Link></th><td>{sale.salesdate}</td>
              <td>{formatMoney(sale.transaction_total)}</td><td>{formatMoney(sale.payments_total)}</td><td>{formatMoney(sale.balance)}</td>
            </tr>)}</tbody>
          </table></div>
          {!sales.length && <p className={styles.empty}>No matching sales.</p>}
        </section>}

        {data.customers && <section className={styles.card} aria-labelledby="operations-export">
          <div className={styles.cardHeading}><h2 id="operations-export">Customer export</h2></div>
          <div className={styles.toolbar}><p>{data.customers.length} matching customers (up to 100 per export)</p>
            <button className={styles.secondary} type="button" disabled={!data.customers.length}
              onClick={() => downloadCsv("customers", ["Customer code", "Name", "Payment terms"], (data.customers ?? []).map(c => [c.custno, c.custname, c.payterm]))}>Export customers</button>
          </div>
        </section>}

        {data.inventory && <section className={styles.card} aria-labelledby="operations-inventory">
          <div className={styles.cardHeading}><h2 id="operations-inventory">Inventory</h2></div>
          <p className={styles.notice}>Record an opening count as an adjustment to start tracking a product. Sale lines update tracked stock automatically. Use manual movements for receipts, physical returns, and count corrections.</p>
          {data.lowStock && <div className={styles.toolbar}>
            <label><input type="checkbox" checked={lowStockOnly} onChange={event => {
              setLowStockOnly(event.target.checked);
              setStockProduct("");
            }} /> Low stock only</label>
            {lowStockOnly && <span role="status">Showing {inventory.length} of {lowStockCount} low-stock products across inventory.</span>}
          </div>}
          {data.lowStock === null && <p className={styles.notice}>Low Stock notifications are unavailable.</p>}
          {data.canStock && <form className={styles.form} onSubmit={event => void submitForm(event, "movement", "Stock movement recorded.")}>
            <label className={styles.field}>Product<select name="reference" required value={stockProduct} onChange={event => setStockProduct(event.target.value)}>
              <option value="">Choose a product</option>
              {stockOptions.map(p => <option key={p.prodcode} value={p.prodcode}>{p.prodcode} · {p.description}</option>)}
            </select></label>
            <label className={styles.field}>Movement<select name="kind"><option value="received">Received</option><option value="returned">Returned</option><option value="adjustment">Adjustment (+/−)</option></select></label>
            <label className={styles.field}>Quantity<input name="quantity" type="number" step="0.01" required /></label>
            <label className={styles.field}>Reorder level<input key={stockProduct} name="reorder" type="number" min="0" step="0.01" defaultValue={selectedStock?.reorder_level ?? 0} required /></label>
            <label className={styles.field}>Note<input name="note" maxLength={250} required /></label>
            <button className={styles.primary} disabled={busy}>Record movement</button>
          </form>}
          <div className={styles.tableWrap}><table className={styles.table}>
            <thead><tr><th scope="col">Product</th><th scope="col">On hand</th><th scope="col">Reorder level</th><th scope="col">Status</th>{data.purchaseOrders && <th scope="col">Purchase order</th>}</tr></thead>
            <tbody>{inventory.map(p => <tr key={p.prodcode}>
              <th scope="row">{p.prodcode} · {p.description}</th><td>{p.on_hand ?? "—"} {p.unit}</td><td>{p.reorder_level ?? "—"}</td>
              <td>{p.on_hand === null || p.reorder_level === null ? "No count recorded" : p.on_hand <= p.reorder_level ? "Reorder" : "In stock"}</td>
              {data.purchaseOrders && <td>{p.on_hand !== null && p.reorder_level !== null && p.on_hand <= p.reorder_level &&
                <a className={styles.secondary} href="#operations-purchase-orders" onClick={() => setOrderProduct(p.prodcode)}>Create order</a>}
              </td>}
            </tr>)}</tbody>
          </table></div>
          {!inventory.length && <p className={styles.empty}>{lowStockOnly && data.lowStock ? "No products need reordering." : "No matching products."}</p>}
          {!!data.movements?.length && <div className={styles.tableWrap}><table className={styles.table}>
            <caption>Latest stock movements</caption>
            <thead><tr><th scope="col">Product</th><th scope="col">Movement</th><th scope="col">Change</th><th scope="col">Note</th></tr></thead>
            <tbody>{data.movements.map(m => <tr key={m.movement_id}>
              <th scope="row">{m.prodcode}</th><td>{m.kind}</td><td>{m.quantity}</td><td>{m.note}</td>
            </tr>)}</tbody>
          </table></div>}
        </section>}

        {(data.canStock || data.manager) && <section className={styles.card} aria-labelledby="operations-purchase-orders">
          <div className={styles.cardHeading}><h2 id="operations-purchase-orders">Purchase Orders &amp; Deliveries</h2></div>
          {data.purchaseOrders ? <>
            <p className={styles.notice}>Record one product per order. Enter the quantity that arrived for each delivery to add it to stock. To see past receipts, click View deliveries below an order number.</p>
            <form className={styles.form} onSubmit={createPurchaseOrder}>
              <label className={styles.field}>Product code<input name="reference" maxLength={6} value={orderProduct}
                onChange={event => setOrderProduct(event.target.value)} required /></label>
              <label className={styles.field}>Supplier<input name="supplier" list="operations-suppliers" maxLength={120} required /></label>
              <datalist id="operations-suppliers">
                {[...new Set(data.purchaseOrders.map(order => order.supplier))].map(supplier => <option key={supplier} value={supplier} />)}
              </datalist>
              <label className={styles.field}>Quantity<input name="quantity" type="number" min="0.01" step="0.01" required /></label>
              <button type="submit" className={styles.primary} disabled={busy}>Record order</button>
            </form>
            {!!data.purchaseOrders.length ? <div className={styles.tableWrap}><table className={styles.table}>
              <thead><tr><th scope="col">Order</th><th scope="col">Product</th><th scope="col">Supplier</th>
                <th scope="col">Ordered</th><th scope="col">Received</th><th scope="col">Remaining</th>
                <th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
              <tbody>{data.purchaseOrders.map(order => {
                const received = order.received_quantity ?? (order.status === "received" ? order.quantity : 0);
                const remaining = Number((order.quantity - received).toFixed(2));
                return <tr key={order.order_id}>
                  <th scope="row">
                    PO-{order.order_no}
                    <button id={`delivery-button-${order.order_id}`} type="button" className={`${styles.secondary} ${local.deliveryButton}`}
                      aria-label={`View deliveries for PO-${order.order_no}`}
                      aria-expanded={historyOrderId === order.order_id}
                      aria-controls={historyOrderId === order.order_id ? "purchase-delivery-history" : undefined}
                      onClick={() => setHistoryOrderId(previous => previous === order.order_id ? null : order.order_id)}>
                      View deliveries
                    </button>
                  </th><td>{order.prodcode}</td><td>{order.supplier}</td>
                  <td>{order.quantity}</td><td>{received}</td><td>{order.status === "cancelled" ? "—" : remaining}</td>
                  <td>{order.status === "ordered" && received > 0 ? "Partially received" :
                    { ordered: "Ordered", received: "Received", cancelled: "Cancelled" }[order.status]}</td>
                  <td>{order.status === "ordered" && <div className={local.actions}>
                    {order.received_quantity === undefined ? <span>Receiving unavailable</span> :
                      <form className={local.receiptForm} onSubmit={event => void receivePurchaseOrder(event, order)}>
                        <label className={styles.field}>Quantity arriving
                          <input name="received" type="number" min="0.01" max={remaining} step="0.01" required
                            aria-label={`Quantity arriving for PO-${order.order_no}`} />
                        </label>
                        <button type="submit" className={styles.primary} disabled={busy}
                          aria-label={`Receive PO-${order.order_no}`}>Receive</button>
                      </form>}
                    <button type="button" className={styles.secondary} disabled={busy}
                      aria-label={`Cancel PO-${order.order_no}`} onClick={() => cancelPurchaseOrder(order)}>Cancel</button>
                  </div>}</td>
                </tr>;
              })}</tbody>
            </table></div> : <p className={styles.empty}>
              {filters.search.trim() ? "No orders match your search. Clear the search and apply the filters to see all orders."
                : "No purchase orders yet. Record an order here or start one from a low-stock product."}
            </p>}
            {historyOrder && <DeliveryHistory
              key={`${historyOrder.order_id}:${historyOrder.received_quantity}`}
              orderId={historyOrder.order_id}
              orderNo={historyOrder.order_no}
              onClose={() => {
                setHistoryOrderId(null);
                document.getElementById(`delivery-button-${historyOrder.order_id}`)?.focus();
              }}
              receivedQuantity={historyOrder.received_quantity ?? (historyOrder.status === "received" ? historyOrder.quantity : 0)}
            />}
            {data.purchaseOrders.length === 100 && <p className={styles.notice}>Showing up to 100 orders. Search by order number, product code, or supplier.</p>}
          </> : <p className={styles.notice}>
            {!data.canStock ? "This account needs Edit Product access to use Purchase Orders and view deliveries."
              : data.purchaseOrdersError ?? "Purchase orders are unavailable. Refresh the page to try again."}
          </p>}
        </section>}

        <section className={styles.card} aria-labelledby="operations-approvals">
          <div className={styles.cardHeading}><h2 id="operations-approvals">Approval requests</h2></div>
          {(data.canPrice || data.canVoid) && <form className={styles.form} onSubmit={event => void submitForm(event, "request", "Request submitted for review.")}>
            <label className={styles.field}>Request type<select name="kind" value={requestKind} onChange={event => setKind(event.target.value as "price" | "void")}>
              {data.canVoid && <option value="void">Void a sale</option>}
              {data.canPrice && <option value="price">Set a new product price</option>}
            </select></label>
            <label className={styles.field}>{requestKind === "price" ? "Product code" : "Transaction number"}<input name="reference" maxLength={requestKind === "price" ? 6 : 8} required /></label>
            {requestKind === "price" && <>
              <label className={styles.field}>Effective date<input type="date" name="date" required /></label>
              <label className={styles.field}>Price<input type="number" name="price" min="0.01" step="0.01" required /></label>
            </>}
            <label className={styles.field}>Reason<input name="reason" maxLength={250} required /></label>
            <button className={styles.primary} disabled={busy}>Submit request</button>
          </form>}
          <ul className={local.list}>
            {data.approvals.map(item => <li key={item.request_id}>
              <strong>{item.kind === "price" ? "Price" : "Void"} · {item.reference}</strong>
              {item.price !== null && <> · {formatMoney(item.price)} from {item.effective_date}</>}
              {" · "}{item.status}<p>{item.reason}</p>
              {item.status === "pending" && item.requester_id !== data.actor &&
                (item.kind === "price" ? data.canReviewPrice : data.canReviewVoid) && <div className={local.actions}>
                <button type="button" className={styles.primary} disabled={busy} onClick={() => void submit({ action: "review", id: item.request_id, approve: true }, "Request approved and applied.")}>Approve</button>
                <button type="button" className={styles.secondary} disabled={busy} onClick={() => void submit({ action: "review", id: item.request_id, approve: false }, "Request rejected.")}>Reject</button>
              </div>}
            </li>)}
            {!data.approvals.length && <li>No approval requests.</li>}
          </ul>
        </section>

        {data.manager && <section className={styles.card} aria-labelledby="operations-offboarding">
          <div className={styles.cardHeading}><h2 id="operations-offboarding">Employee offboarding</h2></div>
          <p className={styles.notice}>Choose an account to revoke access immediately and record the departure. Enter the employee number if the account has no employee link.</p>
          <form className={styles.form} onSubmit={event => {
            event.preventDefault();
            if (window.confirm("Revoke workspace access for the selected account now?")) void submitForm(event, "offboard", "Access revoked and departure recorded.");
          }}>
            <label className={styles.field}>Employee account<select name="account" value={account} onChange={event => setAccount(event.target.value)} required>
              <option value="">Choose an account</option>
              {data.accounts?.map(entry => <option key={entry.id} value={entry.id}>{entry.first_name} {entry.last_name} · {entry.empno ?? "Unlinked"}</option>)}
            </select></label>
            {selectedAccount && !selectedAccount.empno && <label className={styles.field}>Employee number<input name="employee" maxLength={5} required /></label>}
            <label className={styles.field}>Departure date<input name="date" type="date" defaultValue={today} max={today} required /></label>
            <button className={styles.danger} disabled={busy || !account}>Revoke access</button>
          </form>
          <ul className={local.list}>
            {data.offboarded?.map(entry => <li key={entry.empno + entry.completed_at}>{entry.empno} departed {entry.departure_date} · completed by {entry.actor_name}</li>)}
            {!data.offboarded?.length && <li>No offboarding records to show.</li>}
          </ul>
        </section>}
      </>}
    </ModuleWorkspace>
  );
}
