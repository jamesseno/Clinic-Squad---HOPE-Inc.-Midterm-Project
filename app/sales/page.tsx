"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import SearchAutocomplete, { useDebouncedSearch } from "@/components/SearchAutocomplete";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import styles from "@/components/ModuleWorkspace.module.css";
import { formatSaleTotal } from "@/lib/sales-display";
import detailStyles from "./[transno]/SalesDetail.module.css";

interface Sale {
  transno: string;
  salesdate: string | null;
  custno: string | null;
  empno: string | null;
  transaction_total: number | null;
  is_deleted?: boolean;
  stamp?: string | null;
}

interface SalesPermissions {
  add: boolean;
  editHeader?: boolean;
  editHeaderNeedsGrant?: boolean;
  canOpenDetail: boolean;
  canManageLifecycle: boolean;
}

interface SalesResponse {
  sales?: Sale[];
  permissions?: SalesPermissions;
  canViewList?: boolean;
  hasMore?: boolean;
  nextOffset?: number | null;
  error?: string;
}

export default function SalesPage() {
  const router = useRouter();
  const [sales, setSales] = useState<Sale[]>([]);
  const [permissions, setPermissions] = useState<SalesPermissions | null>(null);
  const [canViewList, setCanViewList] = useState(true);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedSearch(query.trim());
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [knownTransactionNo, setKnownTransactionNo] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [paginationAnnouncement, setPaginationAnnouncement] = useState("");
  const [lifecycleNotice, setLifecycleNotice] = useState("");
  const [busyTransno, setBusyTransno] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const salesRequest = useRef<AbortController | null>(null);
  const loadingMoreRequest = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    salesRequest.current?.abort();
    salesRequest.current = controller;
    loadingMoreRequest.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronize the list and pagination with the server query
    setSales([]);
    setHasMore(false);
    setNextOffset(null);
    setLoading(true);
    setLoadingMore(false);
    setPaginationAnnouncement("");
    setError(null);
    const params = new URLSearchParams({ offset: "0" });
    if (debouncedQuery) params.set("q", debouncedQuery);
    if (includeDeleted) params.set("includeDeleted", "true");

    void fetch("/api/sales?" + params.toString(), {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json()) as SalesResponse;
        if (controller.signal.aborted) return;
        if (!response.ok) {
          if (response.status === 401) {
            router.replace("/");
            return;
          }
          setError(body.error ?? "Could not load sales.");
          return;
        }

        setSales(body.sales ?? []);
        setPermissions(body.permissions ?? null);
        setCanViewList(body.canViewList ?? true);
        setHasMore(body.hasMore ?? false);
        setNextOffset(body.nextOffset ?? null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Could not reach the sales service.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          if (salesRequest.current === controller) salesRequest.current = null;
          setLoading(false);
        }
      });

    return () => {
      salesRequest.current?.abort();
      salesRequest.current = null;
    };
  }, [includeDeleted, debouncedQuery, refreshKey, router]);

  async function loadMoreSales() {
    if (query.trim() !== debouncedQuery || loading || loadingMoreRequest.current || nextOffset === null) return;

    const controller = new AbortController();
    salesRequest.current?.abort();
    salesRequest.current = controller;
    loadingMoreRequest.current = true;
    setLoadingMore(true);
    setPaginationAnnouncement("Loading more sales.");
    setError(null);
    const params = new URLSearchParams({ offset: String(nextOffset) });
    if (debouncedQuery) params.set("q", debouncedQuery);
    if (includeDeleted) params.set("includeDeleted", "true");

    try {
      const response = await fetch("/api/sales?" + params.toString(), {
        cache: "no-store",
        signal: controller.signal,
      });
      const body = (await response.json()) as SalesResponse;
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (response.status === 401) {
          setPaginationAnnouncement("");
          router.replace("/");
          return;
        }
        setPaginationAnnouncement("");
        setError(body.error ?? "Could not load more sales.");
        return;
      }

      const appendedSales = body.sales ?? [];
      const shownCount = sales.length + appendedSales.length;
      setSales((current) => [...current, ...appendedSales]);
      setPermissions(body.permissions ?? null);
      setCanViewList(body.canViewList ?? true);
      setHasMore(body.hasMore ?? false);
      setNextOffset(body.nextOffset ?? null);
      setPaginationAnnouncement(
        appendedSales.length
          ? "Loaded " + appendedSales.length + " more sales. " + shownCount + " shown."
          : "No additional sales were returned. " + shownCount + " shown.",
      );
    } catch {
      if (!controller.signal.aborted) {
        setPaginationAnnouncement("");
        setError("Could not reach the sales service.");
      }
    } finally {
      if (salesRequest.current === controller) {
        salesRequest.current = null;
        loadingMoreRequest.current = false;
        setLoadingMore(false);
      }
    }
  }

  function openKnownSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const transno = knownTransactionNo.trim().toUpperCase();
    if (!transno) return;
    router.push("/sales/" + encodeURIComponent(transno));
  }

  async function changeSaleStatus(sale: Sale, restore: boolean) {
    if (!permissions?.canManageLifecycle || busyTransno !== null) return;
    if (!restore && !window.confirm(`Delete Sale ${sale.transno}? Active detail lines or payments will block deletion.`)) {
      return;
    }

    setBusyTransno(sale.transno);
    setLifecycleNotice(`${restore ? "Restoring" : "Deleting"} Sale ${sale.transno}.`);
    setError(null);
    try {
      const response = await fetch(
        `/api/sales/${encodeURIComponent(sale.transno)}${restore ? "/restore" : ""}`,
        { method: restore ? "POST" : "DELETE", cache: "no-store" },
      );
      const body = (await response.json()) as { error?: string };
      if (response.status === 401) {
        setLifecycleNotice("");
        router.replace("/");
        return;
      }
      if (!response.ok) {
        setLifecycleNotice("");
        setError(body.error ?? `Could not ${restore ? "restore" : "delete"} this Sale.`);
        return;
      }

      setLifecycleNotice(`Sale ${sale.transno} ${restore ? "restored" : "deleted"}.`);
      setRefreshKey((current) => current + 1);
    } catch {
      setLifecycleNotice("");
      setError(`Could not reach the service to ${restore ? "restore" : "delete"} this Sale.`);
    } finally {
      setBusyTransno(null);
    }
  }

  return (
    <ModuleWorkspace section="Sales">
      <div className={styles.heading}>
        <div>
          <h1>Sales management</h1>
          <p>Search transactions and create new sale headers.</p>
        </div>
        {permissions?.add && (
          <Link className={styles.primary} href="/sales/new">New Sale</Link>
        )}
      </div>

      <section className={styles.card} aria-labelledby="sales-title">
        <div className={styles.cardHeading}>
          <div>
            <h2 id="sales-title">Sales</h2>
            {!error && canViewList && <p>{sales.length} record{sales.length === 1 ? "" : "s"} shown</p>}
          </div>
        </div>

        <div className={styles.toolbar}>
          <SearchAutocomplete
            id="sales-search"
            label="Search sales"
            fieldClassName={styles.field}
            inputClassName={styles.search}
            value={query}
            onValueChange={setQuery}
            placeholder="Transaction, customer, or employee code"
            loading={loading || query.trim() !== debouncedQuery}
            unavailable={Boolean(error)}
            disabled={!canViewList}
            serverFiltered
            suggestions={sales.map((sale) => ({
              id: sale.transno,
              value: sale.transno,
              label: sale.transno,
              detail: [sale.custno, sale.empno, sale.salesdate, sale.transaction_total === null ? null : formatSaleTotal(sale.transaction_total)].filter(Boolean).join(" · "),
            }))}
          />
          {permissions?.canManageLifecycle && (
            <label className={styles.checkLabel}>
              <input
                type="checkbox"
                checked={includeDeleted}
                onChange={(event) => setIncludeDeleted(event.target.checked)}
              />
              Include inactive sales
            </label>
          )}
        </div>

        {lifecycleNotice && <p className={styles.empty} role="status">{lifecycleNotice}</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {!error && permissions?.editHeaderNeedsGrant && (
          <p className={styles.empty} role="status">This account can view sales. Apply the Supabase Sales access migration to enable editing.</p>
        )}
        {!loading && !canViewList && (
          <p className={styles.empty}>
            {permissions?.canOpenDetail
              ? "Sale and line details are hidden. Enter a transaction number you already know to open the actions allowed for this account."
              : "You can create sales, but do not have Sale Detail access to view existing transactions."}
          </p>
        )}
        {!loading && !canViewList && permissions?.canOpenDetail && (
          <form className={styles.toolbar} onSubmit={openKnownSale}>
            <label className={styles.field} htmlFor="known-sale-number">
              Known transaction number
              <input
                className={styles.search}
                id="known-sale-number"
                type="text"
                value={knownTransactionNo}
                onChange={(event) => setKnownTransactionNo(event.target.value)}
                placeholder="TR000123"
                maxLength={8}
                pattern="[A-Za-z0-9_-]{1,8}"
                required
              />
            </label>
            <button className={styles.secondary} type="submit">Open Sale Detail</button>
          </form>
        )}
        {loading ? (
          <p className={styles.empty} role="status">Loading sales...</p>
        ) : !canViewList ? null : sales.length === 0 ? (
          error ? null : <p className={styles.empty} role="status">No sales match your search.</p>
        ) : (
          <>
            <div className={styles.tableWrap} role="region" aria-label="Sales results" tabIndex={0}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Transaction</th>
                    <th scope="col">Sales date</th>
                    <th scope="col">Customer</th>
                    <th scope="col">Employee</th>
                    <th scope="col">Total</th>
                    {permissions?.canManageLifecycle && (
                      <>
                        <th scope="col">Status</th>
                        <th scope="col">Stamp</th>
                        <th scope="col">Actions</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sales.map((sale) => (
                    <tr key={sale.transno}>
                      <td>
                        {sale.is_deleted ? (
                          <strong>{sale.transno}</strong>
                        ) : (
                          <Link
                            className={detailStyles.transactionLink}
                            href={`/sales/${encodeURIComponent(sale.transno)}`}
                            aria-label={`Open Sale Detail for ${sale.transno}`}
                          >
                            <strong>{sale.transno}</strong>
                          </Link>
                        )}
                        {!sale.is_deleted && permissions?.editHeader && (
                          <Link
                            className={`${detailStyles.transactionLink} ${detailStyles.editTransactionLink}`}
                            href={`/sales/${encodeURIComponent(sale.transno)}?edit=header`}
                            aria-label={`Edit sale ${sale.transno}`}
                          >
                            Edit sale
                          </Link>
                        )}
                      </td>
                      <td>{sale.salesdate ?? "—"}</td>
                      <td>{sale.custno ?? "—"}</td>
                      <td>{sale.empno ?? "—"}</td>
                      <td>{sale.is_deleted ? "—" : formatSaleTotal(sale.transaction_total)}</td>
                      {permissions?.canManageLifecycle && (
                        <>
                          <td>{sale.is_deleted ? "Inactive" : "Active"}</td>
                          <td>{sale.stamp ?? "—"}</td>
                          <td>
                            {sale.is_deleted ? (
                              <button
                                className={`${styles.smallButton} ${styles.lifecycleButton}`}
                                type="button"
                                disabled={busyTransno !== null}
                                aria-busy={busyTransno === sale.transno}
                                aria-label={`${busyTransno === sale.transno ? "Restoring" : "Restore"} Sale ${sale.transno}`}
                                onClick={() => void changeSaleStatus(sale, true)}
                              >
                                {busyTransno === sale.transno ? "Restoring…" : "Restore"}
                              </button>
                            ) : (
                              <button
                                className={`${styles.danger} ${styles.lifecycleButton}`}
                                type="button"
                                disabled={busyTransno !== null}
                                aria-busy={busyTransno === sale.transno}
                                aria-label={`${busyTransno === sale.transno ? "Deleting" : "Delete"} Sale ${sale.transno}`}
                                onClick={() => void changeSaleStatus(sale, false)}
                              >
                                {busyTransno === sale.transno ? "Deleting…" : "Delete"}
                              </button>
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p
              className={paginationAnnouncement ? styles.empty : styles.srOnly}
              role="status"
              aria-live="polite"
            >
              {paginationAnnouncement}
            </p>
            {hasMore && nextOffset !== null && (
              <div className={styles.toolbar}>
                <button
                  className={styles.secondary}
                  type="button"
                  onClick={() => void loadMoreSales()}
                  aria-disabled={loadingMore}
                  aria-busy={loadingMore}
                >
                  Load more sales
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </ModuleWorkspace>
  );
}
