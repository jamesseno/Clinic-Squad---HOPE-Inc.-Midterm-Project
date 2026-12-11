"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import DepartmentFilter, { JobFilter } from "@/components/DepartmentFilter";
import NumberedPagination from "@/components/NumberedPagination";
import WorkspaceNavIcon from "@/components/WorkspaceNavIcon";
import shared from "@/components/ModuleWorkspace.module.css";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import SearchAutocomplete, { useDebouncedSearch } from "@/components/SearchAutocomplete";
import {
  managementSections, widgetNames, type ManagementResponse, type ManagementRow, type ManagementSection,
} from "@/lib/management";
import { DashboardForm, FormDialog, PriceForm, ProductForm, RuleForm, StockForm, WorkspaceSettings } from "./ManagementForms";
import styles from "./Management.module.css";
import PriceQuote from "./PriceQuote";
import ProductPriceHistory from "./ProductPriceHistory";

type Editor = { kind: "product" | "price" | "rule" | "layout" | "quote" | "stock"; row?: ManagementRow; skus?: string[] }
  | { kind: "history"; row: ManagementRow }
  | {kind:"confirm"; title:string; label:string; description?:string; payload:Record<string,unknown>};
const sectionTabs = {
  dashboards: { label: "Dashboards", icon: "overview" },
  catalog: { label: "Products", icon: "product" },
  pricing: { label: "Products", icon: "product" },
  orders: { label: "Orders", icon: "sales" },
  users: { label: "Users", icon: "users" },
  audit: { label: "Audit", icon: "audit" },
  settings: { label: "Settings", icon: "settings" },
};

const metricIcons = {
  products: "product", stock: "product", revenue: "reports",
  orders: "sales", openOrders: "audit", reorder: "operations",
};
const currency = new Intl.NumberFormat("en-PH", { style:"currency", currency:"USD" });
const number = new Intl.NumberFormat("en-PH", {maximumFractionDigits:2});
const money = (value: string | number | boolean | null | undefined) => value == null ? "—" : currency.format(Number(value));
const display = (value: string | number | boolean | null | undefined) => value == null || value === "" ? "—" : String(value);
const recordKey = (row:ManagementRow) => String(row.sku ?? row.id ?? row.transno);

export default function ManagementWorkspace({ section, catalogStatus = "active" }: {
  section: ManagementSection;
  catalogStatus?: "active" | "deleted" | "archived-only";
}) {
  const router = useRouter();
  const [data,setData] = useState<ManagementResponse | null>(null);
  const [department,setDepartment] = useState("");
  const [job, setJob] = useState("");
  const [search,setSearch] = useState("");
  const query = useDebouncedSearch(search.trim());
  const [dashboard,setDashboard] = useState("");
  const [tab,setTab] = useState("prices");
  const inactive = catalogStatus !== "active";
  const [page,setPage] = useState(1);
  const [size,setSize] = useState(10);
  const [selected,setSelected] = useState<string[]>([]);
  const [editor,setEditor] = useState<Editor | null>(null);
  const [inline,setInline] = useState<ManagementRow | null>(null);
  const [quickProduct,setQuickProduct] = useState<ManagementRow | null>(null);
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [revision,setRevision] = useState(0);

  const supportsJobFilter = section === "orders" || (dashboard || data?.layout?.dashboard) === "sales";
  const params = new URLSearchParams({section, department, q:query, page:String(page), size:String(size), dashboard, tab,
    status: catalogStatus,
    ...(supportsJobFilter && job ? {job} : {})}).toString();
  const reload = useCallback(() => setRevision(current => current + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/management?${params}`, {signal:controller.signal,cache:"no-store"});
        const body = await response.json() as ManagementResponse;
        if (controller.signal.aborted) return;
        if (response.status === 416 && page > 1) {
          setPage(1);
          return;
        }
        if (response.status === 403 && section === "catalog" && catalogStatus === "active" && body.permissions) {
          const historyView = body.permissions.productHistory ? "deleted" : body.permissions.archiveHistory ? "archived" : null;
          if (historyView) {
            router.replace(`/management/catalog?view=${historyView}`);
            return;
          }
        }
        setData(body);
        setError(response.ok ? "" : body.error ?? "Could not load workspace records.");
      } catch {
        if (!controller.signal.aborted) setError("Could not reach the workspace service.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronize the list with its filters
    setLoading(true);
    void load();
    return () => controller.abort();
  }, [params, revision, page, section, catalogStatus, router]);

  useEffect(() => {
    if (!["dashboards","catalog","pricing","orders"].includes(section)) return;
    const channel = new BroadcastChannel("clinic-management");
    const supabase = createSupabaseBrowserClient();
    let scheduled: number | undefined;
    function scheduleRefresh() {
      window.clearTimeout(scheduled);
      scheduled = window.setTimeout(reload, 200);
    }
    channel.addEventListener("message", scheduleRefresh);
    const changes = supabase.channel("management-updates").on("postgres_changes", {
      event:"INSERT", schema:"public", table:"workspace_change_feed",
    }, scheduleRefresh).subscribe();
    const timer = window.setInterval(() => { if (!document.hidden) reload(); }, 20000);
    return () => {
      channel.close();
      window.clearInterval(timer);
      window.clearTimeout(scheduled);
      void supabase.removeChannel(changes);
    };
  }, [reload,section]);

  function resetSelection() {
    setPage(1); setSelected([]); setInline(null); setQuickProduct(null);
  }
  function choosePage(next: number) { setPage(next); setSelected([]); setInline(null); }

  async function save(payload: Record<string, unknown>) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/management", {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({section,...payload}),
      });
      const result = await response.json() as {message?:string; error?:string};
      if (!response.ok) { setError(result.error ?? "Could not save this change."); return false; }
      setNotice(result.message ?? "Changes saved.");
      setEditor(null); resetSelection(); reload();
      const channel = new BroadcastChannel("clinic-management");
      channel.postMessage("refresh");
      channel.close();
      return true;
    } catch {
      setError("Could not reach the workspace service. Try again.");
      return false;
    } finally { setBusy(false); }
  }

  async function invoice(row: ManagementRow) {
    setError(""); setNotice(""); setBusy(true);
    try {
      const result = await fetch(`/api/sales/${encodeURIComponent(String(row.transno))}/details`,{cache:"no-store"});
      if (!result.ok) { setError("This invoice is unavailable with your current access."); return; }
      const { downloadManagementInvoice } = await import("./invoice");
      await downloadManagementInvoice(await result.json());
      setNotice("Invoice downloaded.");
    } catch { setError("Could not generate the invoice."); }
    finally { setBusy(false); }
  }

  const rows = data?.rows ?? [];
  const caps = data?.permissions;
  const rules = section === "pricing" && tab === "rules";
  const priced = rows.some(row => Object.hasOwn(row,"base_price"));
  const selectRows = (section === "catalog" && (inactive ? caps?.restore : caps?.archive)) || (section === "pricing" && !rules && caps?.prices);
  const selectedAll = rows.length > 0 && rows.every(row => selected.includes(recordKey(row)));
  const selectedDashboard = data?.layout && data.dashboards?.find(row => row.key === data.layout?.dashboard);
  const hasContent = data?.sections?.includes(section);
  const name = catalogStatus === "deleted" ? "Product History" : catalogStatus === "archived-only" ? "Archive History" : managementSections[section];
  const productSection = section === "catalog" || section === "pricing";
  const sections = data?.sections ?? [];
  const canUpdatePricing = sections.includes("pricing") && caps?.prices;
  const showListActions = selected.length > 0 || section === "orders";
  function confirmProductStatus(action: "Archive" | "Delete" | "Restore", skus: string[], productName?: string) {
    const target = productName ?? `${skus.length} selected ${skus.length === 1 ? "product" : "products"}`;
    setError("");
    setEditor({
      kind: "confirm",
      title: `${action} ${target}?`,
      label: `${action} ${skus.length === 1 ? "product" : "products"}`,
      description: action === "Restore"
        ? "Restored products return to the active catalog."
        : action === "Archive"
          ? "Archived products move to Archive History. A Superadmin can restore them to the active catalog."
          : "Deleted products move to Product History. Past sales and price history are kept, and a Superadmin can restore deleted products.",
      payload: {action: { Archive: "archiveProduct", Delete: "archive", Restore: "restore" }[action], skus},
    });
  }

  const columns = section === "catalog"
    ? [{key:"sku",label:"SKU"},{key:"name",label:"Product"},{key:"stock",label:"Stock"},
      ...(priced ? [{key:"base_price",label:"Base price"}] : [])]
    : section === "orders"
    ? [{key:"transno",label:"Order"},{key:"salesdate",label:"Date"},{key:"custname",label:"Customer"},{key:"department_name",label:"Department"},{key:"job_name",label:"Job"},{key:"transaction_total",label:"Total"}]
    : rules
    ? [{key:"name",label:"Rule"},{key:"prodcode",label:"Product"},{key:"minimum_quantity",label:"Minimum quantity"},{key:"discount_percent",label:"Discount (%)"},
       {key:"starts_on",label:"Starts"},{key:"ends_on",label:"Ends"},{key:"is_active",label:"Enabled"}]
    : [{key:"sku",label:"SKU"},{key:"name",label:"Product"},
       {key:"base_price",label:"Base price"},{key:"sale_price",label:"Sale price"},{key:"tax_rate",label:"Tax (%)"}];

  return <ModuleWorkspace section={name}>
    <div className={styles.workspace}>
      {sections.length > 0 && <nav className={styles.navigation} aria-label="Management modules">
        {sections.filter(key => key !== "pricing" || !sections.includes("catalog")).map(key => <Link key={key}
          href={key === "users" || key === "audit" ? `/${key}` : key === "pricing" ? "/management/catalog?view=pricing" : `/management/${key}`}
          aria-current={key === section || (key === "catalog" && productSection) ? "page" : undefined}>
          <WorkspaceNavIcon code={sectionTabs[key].icon} className={styles.tabIcon} />
          {sectionTabs[key].label}
        </Link>)}
      </nav>}
      <div className={styles.content}>
        <header className={styles.top}>
          <h1>{data?.layout?.title ?? name}</h1>
          <div className={styles.headerActions}>
            {hasContent && section === "catalog" && !inactive && caps?.add && <button className={shared.primary} onClick={() => setEditor({kind:"product"})}>Add product</button>}
            {hasContent && rules && caps?.prices && <button className={shared.primary} onClick={() => setEditor({kind:"rule"})}>Add pricing rule</button>}
          </div>
        </header>
        {productSection && sections.includes("catalog") &&
          <nav className={styles.navigation} aria-label="Product tools">
            {caps?.catalogList && <Link href="/management/catalog" aria-current={section === "catalog" && !inactive ? "page" : undefined}>Product list</Link>}
            {sections.includes("pricing") && <Link href="/management/catalog?view=pricing" aria-current={section === "pricing" ? "page" : undefined}>Product pricing</Link>}
            {caps?.productHistory && <Link href="/management/catalog?view=deleted" aria-current={catalogStatus === "deleted" ? "page" : undefined}>Product History</Link>}
            {caps?.archiveHistory && <Link href="/management/catalog?view=archived" aria-current={catalogStatus === "archived-only" ? "page" : undefined}>Archive History</Link>}
          </nav>}
        {notice && <p className={styles.successNotice} role="status">{notice}</p>}
        {error && <p className={styles.errorNotice} role="alert">{error}</p>}
        {!data && loading && <p role="status">Loading workspace module…</p>}
        {hasContent && section === "dashboards" && data?.layout && <>
          <div className={`${styles.panel} ${styles.filters}`}>
            <label className={shared.field}>Dashboard
              <select value={dashboard || data.layout.dashboard} onChange={event => {setDashboard(event.target.value);setJob("");resetSelection();}}>
                {data.dashboards?.map(row => <option key={row.key} value={row.key}>{row.name}</option>)}
              </select>
            </label>
            <DepartmentFilter options={data.departments} value={department} onChange={value => {setDepartment(value);setQuickProduct(null);}} className={shared.field} />
            {data.layout.dashboard === "sales" &&
              <JobFilter options={data.jobs ?? []} value={job} onChange={setJob} className={shared.field} />}
            {(department || job) && <button className={shared.secondary} onClick={() => {setDepartment("");setJob("");setQuickProduct(null);}}>Clear filters</button>}
            {selectedDashboard?.canEdit && <button className={shared.primary} onClick={() => setEditor({kind:"layout"})}>Edit layout</button>}
          </div>
          <div className={styles.metricGrid}>
            {data.layout.widgets.filter(widget => data.metrics?.[widget] !== undefined).map(widget =>
              <article className={`${styles.panel} ${styles.metric}`} key={widget}>
                <span className={styles.metricLabel}><WorkspaceNavIcon code={metricIcons[widget]} className={styles.metricIcon} />{widgetNames[widget]}</span>
                <strong>{widget === "revenue" ? money(data.metrics?.[widget]) : number.format(data.metrics?.[widget] ?? 0)}</strong>
              </article>)}
          </div>
          {data.quickProducts && caps?.edit && <section className={styles.panel}>
            <div className={styles.controls}><h2>Quick stock updates</h2></div>
            <div className={styles.filters}>
              <SearchAutocomplete label="Find a product" placeholder="Name or SKU" fieldClassName={shared.field}
                value={search} onValueChange={value => {setSearch(value);setQuickProduct(null);}}
                loading={loading || search.trim() !== query} serverFiltered
                suggestions={data.quickProducts.map(row => ({id:recordKey(row), value:recordKey(row), label:display(row.name), detail:`${row.sku} · ${row.stock} in stock`}))}
                onSelect={item => {
                  setQuickProduct(data.quickProducts?.find(row => recordKey(row) === item.id) ?? null);
                  setSearch(item.value);
                }} />
              {quickProduct && caps?.edit && data.sections.includes("catalog") &&
                <button className={shared.secondary} onClick={() => setEditor({kind:"stock",row:quickProduct})}>Update stock</button>}

            </div>
          </section>}
        </>}
        {hasContent && section === "settings" && data && <section className={styles.panel}>
          <WorkspaceSettings data={data} save={save} busy={busy} />
          <div className={styles.controls}><Link href="/settings">Company name and branding</Link></div>
        </section>}
        {hasContent && (section === "users" || section === "audit") && <section className={styles.panel}>
          <div className={styles.controls}>
            <Link className={shared.primary} href={section === "users" ? "/users" : "/audit"}>Open {name}</Link>
          </div>
        </section>}
        {hasContent && ["catalog","pricing","orders"].includes(section) && data?.rows && <section className={styles.panel} aria-busy={loading}>
          {section === "pricing" && <div role="group" aria-label="Pricing views" className={`${styles.controls} ${styles.viewSwitch}`}>
            <button type="button" className={shared.secondary} aria-pressed={tab === "prices"} onClick={() => {setTab("prices");resetSelection();}}>Prices and tax</button>
            <button type="button" className={shared.secondary} aria-pressed={tab === "rules"} onClick={() => {setTab("rules");resetSelection();}}>Discounts and quantity tiers</button>
            <button type="button" className={shared.secondary} onClick={() => setEditor({kind:"quote"})}>Calculate price</button>
          </div>}
          <div className={styles.filters}>
            <label className={shared.field}>Search
              <input type="search" maxLength={100} value={search} placeholder={rules ? "Rule name" : section === "orders" ? "Order or customer" : "Product name or SKU"}
                onChange={event => {setSearch(event.target.value);resetSelection();}} />
            </label>
            {section === "orders" &&
              <DepartmentFilter options={data.departments} value={department} onChange={value => {setDepartment(value);resetSelection();}} className={shared.field} />}
            {section === "orders" &&
              <JobFilter options={data.jobs ?? []} value={job} onChange={value => {setJob(value);resetSelection();}} className={shared.field} />}
            {(department || job || search) && <button className={shared.secondary} onClick={() => {setDepartment("");setJob("");setSearch("");resetSelection();}}>Clear filters</button>}
          </div>
          {showListActions && <div className={styles.listActions}>
            {selected.length > 0 && section === "catalog" && selectRows && <>
              {!inactive && <button className={shared.secondary} disabled={loading || busy} onClick={() => confirmProductStatus("Archive", selected)}>Archive {selected.length} selected</button>}
              <button className={inactive ? shared.primary : shared.danger} disabled={loading || busy}
                onClick={() => confirmProductStatus(inactive ? "Restore" : "Delete", selected)}>{inactive ? "Restore" : "Delete"} {selected.length} selected</button>
            </>}
            {selected.length > 0 && section === "pricing" && selectRows && <button className={shared.primary} onClick={() => setEditor({kind:"price",skus:selected})}>Edit {selected.length} selected</button>}
            {section === "orders" && <Link href="/sales">Manage transactions <span aria-hidden="true">→</span></Link>}
            {section === "orders" && caps?.paymentBalances && <Link href="/sales/customer-balances">Customer balances <span aria-hidden="true">→</span></Link>}
          </div>}
          {loading && !rows.length && <p className={shared.empty} role="status">Loading records…</p>}
          {!loading && !rows.length && <p className={styles.emptyState}>{!search && inactive
            ? catalogStatus === "deleted" ? "No deleted products." : "No archived products."
            : "No records match these filters."}</p>}
          {rows.length > 0 && <div className={shared.tableWrap} tabIndex={0} role="region" aria-label={`${name} table`}>
            <table className={`${shared.table} ${styles.table}`}>
              <caption className={shared.srOnly}>{name}</caption>
              <thead><tr>
                {selectRows && <th scope="col"><input type="checkbox" aria-label="Select all on this page" checked={selectedAll}
                  onChange={() => setSelected(selectedAll ? [] : rows.map(recordKey))} /></th>}
                {columns.map(col => <th scope="col" key={col.key}>{col.label}</th>)}
                <th scope="col">Actions</th>
              </tr></thead>
              <tbody>{rows.map(row => {
                const key = recordKey(row);
                return <tr key={key}>
                  {selectRows && <td><input type="checkbox" aria-label={`Select ${display(row.name ?? row.sku)}`}
                    checked={selected.includes(key)} onChange={() => setSelected(current => current.includes(key) ? current.filter(item => item !== key) : [...current,key])} /></td>}
                  {columns.map(col => <td key={col.key}>{col.key.endsWith("_price") || col.key === "transaction_total" ? money(row[col.key]) :
                    col.key === "is_active" ? row[col.key] ? "Yes" : "No" : display(row[col.key])}</td>)}
                  <td><div className={shared.actions}>
                    {section === "catalog" && !inactive && caps?.edit && <button className={shared.smallButton} onClick={() => setEditor({kind:"product",row})}>Update product</button>}
                    {section === "catalog" && !inactive && canUpdatePricing &&
                      <button className={shared.secondary} onClick={() => setEditor({kind:"price",row,skus:[key]})}>Update pricing</button>}
                    {productSection && !rules && sections.includes("pricing") &&
                      <button className={shared.smallButton} onClick={() => setEditor({kind:"history",row})}>Price history</button>}
                    {section === "catalog" && selectRows && <>
                      {!inactive && <button className={shared.smallButton} aria-label={`Archive ${display(row.name ?? key)}`}
                        disabled={loading || busy} onClick={() => confirmProductStatus("Archive", [key], display(row.name ?? key))}>Archive</button>}
                      <button className={inactive ? shared.smallButton : shared.danger}
                        aria-label={`${inactive ? "Restore" : "Delete"} ${display(row.name ?? key)}`}
                        disabled={loading || busy} onClick={() => confirmProductStatus(inactive ? "Restore" : "Delete", [key], display(row.name ?? key))}>
                        {inactive ? "Restore" : "Delete"}
                      </button>
                    </>}
                    {section === "pricing" && caps?.prices && !rules && <>
                      <button className={shared.smallButton} onClick={() => setInline(row)}>Quick edit</button>
                      <button className={shared.secondary} onClick={() => setEditor({kind:"price",row,skus:[key]})}>Update pricing</button>
                    </>}
                    {rules && caps?.prices && <>
                      <button className={shared.smallButton} onClick={() => setEditor({kind:"rule",row})}>Edit rule</button>
                      <button className={shared.danger} onClick={() => setEditor({kind:"confirm",title:"Delete pricing rule?",label:"Delete rule",payload:{action:"deleteRule",id:row.id}})}>Delete</button>
                    </>}
                    {section === "orders" && <>
                      <Link href={`/sales/${encodeURIComponent(key)}`}>Details</Link>
                      <button className={shared.smallButton} disabled={busy || row.transaction_total === null} onClick={() => void invoice(row)}>Invoice PDF</button>
                    </>}
                  </div></td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
          {inline && <PriceForm key={recordKey(inline)} row={inline} skus={[recordKey(inline)]} save={save} busy={busy} close={() => setInline(null)} />}
          <NumberedPagination page={page} size={size} total={data.total ?? 0} label={section === "orders" ? "orders" : rules ? "pricing rules" : "products"}
            onPage={choosePage} onSize={value => {setSize(value);resetSelection();}} />
        </section>}
        {editor && data && <FormDialog title={editor.kind === "confirm" ? editor.title : {product:editor.row ? "Update product" : "Add product",price:"Update pricing",history:"Price history",rule:"Pricing rule",layout:"Edit dashboard layout",quote:"Price calculator",stock:"Update stock"}[editor.kind]} close={() => setEditor(null)}>
          {error && <p className={shared.error} role="alert">{error}</p>}
          {editor.kind === "product" && <ProductForm row={editor.row} data={data} save={save} busy={busy} close={() => setEditor(null)} />}
          {editor.kind === "price" && <PriceForm row={editor.row} skus={editor.skus ?? []} save={payload => save({...payload,section:"pricing"})} busy={busy} close={() => setEditor(null)} />}
          {editor.kind === "history" && <ProductPriceHistory sku={recordKey(editor.row)}
            name={display(editor.row.name ?? editor.row.sku)} close={() => setEditor(null)} />}
          {editor.kind === "stock" && editor.row && <StockForm row={editor.row} save={save} busy={busy} close={() => setEditor(null)} />}
          {editor.kind === "quote" && <PriceQuote close={() => setEditor(null)} />}
          {editor.kind === "rule" && <RuleForm row={editor.row} save={save} busy={busy} close={() => setEditor(null)} />}
          {editor.kind === "layout" && data.layout && <DashboardForm layout={data.layout} save={save} busy={busy} close={() => setEditor(null)} />}
          {editor.kind === "confirm" && <>
            {editor.description && <p>{editor.description}</p>}
            <div className={styles.controls}>
              <button className={shared.secondary} disabled={busy} onClick={() => setEditor(null)}>Cancel</button>
              <button className={editor.payload.action === "archive" || editor.payload.action === "deleteRule" ? shared.danger : shared.primary}
                disabled={busy} onClick={() => void save(editor.payload)}>{busy ? "Saving…" : editor.label}</button>
            </div>
          </>}
        </FormDialog>}
      </div>
    </div>
  </ModuleWorkspace>;
}
