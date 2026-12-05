"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import styles from "@/components/ModuleWorkspace.module.css";

interface CustomerOption {
  custno: string;
  custname: string | null;
}

interface EmployeeOption {
  empno: string;
  firstname: string | null;
  lastname: string | null;
}

interface HeaderOptionsResponse {
  customers?: CustomerOption[];
  employees?: EmployeeOption[];
  customerHasMore?: boolean;
  employeeHasMore?: boolean;
  error?: string;
}

interface SaleResponse {
  sale?: {
    transno: string;
    salesdate: string;
    custno: string;
    empno: string;
  };
  permissions?: { canOpenDetail?: boolean };
  error?: string;
  fieldErrors?: Record<string, string>;
}

function isValidSalesDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

async function requestHeaderOptions(params: URLSearchParams, signal: AbortSignal) {
  const response = await fetch("/api/sales?" + params.toString(), {
    cache: "no-store",
    signal,
  });
  const body = (await response.json()) as HeaderOptionsResponse;
  return { response, body };
}

export default function NewSalePage() {
  const router = useRouter();
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [customerHasMore, setCustomerHasMore] = useState(false);
  const [employeeHasMore, setEmployeeHasMore] = useState(false);
  const [customerAnnouncement, setCustomerAnnouncement] = useState("");
  const [employeeAnnouncement, setEmployeeAnnouncement] = useState("");
  const [salesdate, setSalesdate] = useState("");
  const [custno, setCustno] = useState("");
  const [empno, setEmpno] = useState("");
  const [transactionNo, setTransactionNo] = useState<string | null>(null);
  const [canOpenDetail, setCanOpenDetail] = useState(false);
  const [customerLoading, setCustomerLoading] = useState(true);
  const [employeeLoading, setEmployeeLoading] = useState(false);
  const [customerLoadingMore, setCustomerLoadingMore] = useState(false);
  const [employeeLoadingMore, setEmployeeLoadingMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [customerError, setCustomerError] = useState<string | null>(null);
  const [employeeError, setEmployeeError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const customerRequest = useRef<AbortController | null>(null);
  const employeeRequest = useRef<AbortController | null>(null);
  const customerLoadingMoreRequest = useRef(false);
  const employeeLoadingMoreRequest = useRef(false);
  const successNotice = useRef<HTMLParagraphElement | null>(null);
  const validSalesDate = isValidSalesDate(salesdate);

  useEffect(() => {
    const controller = new AbortController();
    customerRequest.current?.abort();
    customerRequest.current = controller;
    const params = new URLSearchParams({
      mode: "header",
      customerSearch: customerSearch.trim(),
      customerOffset: "0",
    });

    void requestHeaderOptions(params, controller.signal)
      .then(({ response, body }) => {
        if (controller.signal.aborted) return;
        if (!response.ok) {
          if (response.status === 401) {
            router.replace("/");
            return;
          }
          setCustomerError(body.error ?? "Could not load eligible customers.");
          return;
        }
        setCustomers(body.customers ?? []);
        setCustomerHasMore(body.customerHasMore ?? false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCustomerError("Could not reach the sales service.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          if (customerRequest.current === controller) customerRequest.current = null;
          setCustomerLoading(false);
        }
      });

    return () => {
      customerRequest.current?.abort();
      customerRequest.current = null;
    };
  }, [customerSearch, router]);

  useEffect(() => {
    if (!validSalesDate) return;

    const controller = new AbortController();
    employeeRequest.current?.abort();
    employeeRequest.current = controller;
    const params = new URLSearchParams({
      mode: "header",
      employeeSearch: employeeSearch.trim(),
      employeeOffset: "0",
      salesDate: salesdate,
    });

    void requestHeaderOptions(params, controller.signal)
      .then(({ response, body }) => {
        if (controller.signal.aborted) return;
        if (!response.ok) {
          if (response.status === 401) {
            router.replace("/");
            return;
          }
          setEmployeeError(body.error ?? "Could not load eligible employees.");
          return;
        }
        setEmployees(body.employees ?? []);
        setEmployeeHasMore(body.employeeHasMore ?? false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setEmployeeError("Could not reach the sales service.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          if (employeeRequest.current === controller) employeeRequest.current = null;
          setEmployeeLoading(false);
        }
      });

    return () => {
      employeeRequest.current?.abort();
      employeeRequest.current = null;
    };
  }, [employeeSearch, router, salesdate, validSalesDate]);

  useEffect(() => {
    if (transactionNo) successNotice.current?.focus();
  }, [transactionNo]);

  async function loadMoreCustomers() {
    if (
      !customerHasMore ||
      customerLoading ||
      customerLoadingMoreRequest.current ||
      transactionNo
    ) return;

    const controller = new AbortController();
    customerRequest.current?.abort();
    customerRequest.current = controller;
    customerLoadingMoreRequest.current = true;
    setCustomerLoadingMore(true);
    setCustomerAnnouncement("Loading more customers.");
    setCustomerError(null);
    const params = new URLSearchParams({
      mode: "header",
      customerSearch: customerSearch.trim(),
      customerOffset: String(customers.length),
    });

    try {
      const { response, body } = await requestHeaderOptions(params, controller.signal);
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (response.status === 401) {
          setCustomerAnnouncement("");
          router.replace("/");
          return;
        }
        setCustomerAnnouncement("");
        setCustomerError(body.error ?? "Could not load more customers.");
        return;
      }
      const appendedCustomers = body.customers ?? [];
      const availableCount = customers.length + appendedCustomers.length;
      setCustomers((current) => [...current, ...appendedCustomers]);
      setCustomerHasMore(body.customerHasMore ?? false);
      setCustomerAnnouncement(
        appendedCustomers.length
          ? "Loaded " + appendedCustomers.length + " more customers. " + availableCount + " available."
          : "No additional customers were returned. " + availableCount + " available.",
      );
    } catch {
      if (!controller.signal.aborted) {
        setCustomerAnnouncement("");
        setCustomerError("Could not reach the sales service.");
      }
    } finally {
      if (customerRequest.current === controller) {
        customerRequest.current = null;
        customerLoadingMoreRequest.current = false;
        setCustomerLoadingMore(false);
      }
    }
  }

  async function loadMoreEmployees() {
    if (
      !validSalesDate ||
      !employeeHasMore ||
      employeeLoading ||
      employeeLoadingMoreRequest.current ||
      transactionNo
    ) return;

    const controller = new AbortController();
    employeeRequest.current?.abort();
    employeeRequest.current = controller;
    employeeLoadingMoreRequest.current = true;
    setEmployeeLoadingMore(true);
    setEmployeeAnnouncement("Loading more employees.");
    setEmployeeError(null);
    const params = new URLSearchParams({
      mode: "header",
      employeeSearch: employeeSearch.trim(),
      employeeOffset: String(employees.length),
      salesDate: salesdate,
    });

    try {
      const { response, body } = await requestHeaderOptions(params, controller.signal);
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (response.status === 401) {
          setEmployeeAnnouncement("");
          router.replace("/");
          return;
        }
        setEmployeeAnnouncement("");
        setEmployeeError(body.error ?? "Could not load more employees.");
        return;
      }
      const appendedEmployees = body.employees ?? [];
      const availableCount = employees.length + appendedEmployees.length;
      setEmployees((current) => [...current, ...appendedEmployees]);
      setEmployeeHasMore(body.employeeHasMore ?? false);
      setEmployeeAnnouncement(
        appendedEmployees.length
          ? "Loaded " + appendedEmployees.length + " more employees. " + availableCount + " available."
          : "No additional employees were returned. " + availableCount + " available.",
      );
    } catch {
      if (!controller.signal.aborted) {
        setEmployeeAnnouncement("");
        setEmployeeError("Could not reach the sales service.");
      }
    } finally {
      if (employeeRequest.current === controller) {
        employeeRequest.current = null;
        employeeLoadingMoreRequest.current = false;
        setEmployeeLoadingMore(false);
      }
    }
  }

  async function createSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || transactionNo) return;

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ salesdate, custno, empno }),
      });
      const body = (await response.json()) as SaleResponse;
      if (!response.ok) {
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        setError(body.error ?? "Could not create the sale.");
        return;
      }
      if (!body.sale?.transno) {
        setError("The database did not return the generated transaction number.");
        return;
      }
      setTransactionNo(body.sale.transno);
      setCanOpenDetail(body.permissions?.canOpenDetail ?? false);
      setNotice("Sale " + body.sale.transno + " created.");
    } catch {
      setError("Could not reach the sales service.");
    } finally {
      setSaving(false);
    }
  }

  function resetForm() {
    employeeRequest.current?.abort();
    employeeRequest.current = null;
    employeeLoadingMoreRequest.current = false;
    setSalesdate("");
    setCustno("");
    setEmpno("");
    setEmployees([]);
    setEmployeeHasMore(false);
    setEmployeeLoading(false);
    setEmployeeLoadingMore(false);
    setEmployeeAnnouncement("");
    setTransactionNo(null);
    setCanOpenDetail(false);
    setNotice(null);
    setError(null);
  }

  function changeSalesDate(value: string) {
    employeeRequest.current?.abort();
    employeeRequest.current = null;
    employeeLoadingMoreRequest.current = false;
    setSalesdate(value);
    setEmpno("");
    setEmployees([]);
    setEmployeeHasMore(false);
    setEmployeeError(null);
    setEmployeeAnnouncement("");
    setEmployeeLoading(isValidSalesDate(value));
    setEmployeeLoadingMore(false);
  }

  return (
    <ModuleWorkspace section="Sales">
      <div className={styles.heading}>
        <div>
          <h1>Create sale</h1>
          <p>Create a sale header with an active customer and employee.</p>
        </div>
      </div>

      <section className={styles.card} aria-labelledby="sale-header-title">
        <div className={styles.cardHeading}>
          <div>
            <h2 id="sale-header-title">Sale header</h2>
            <p>Select active records. Required fields are marked.</p>
          </div>
        </div>

        {error && <p className={styles.error} role="alert">{error}</p>}
        {notice && (
          <p ref={successNotice} className={styles.notice} role="status" aria-live="polite" tabIndex={-1}>
            {notice}
          </p>
        )}

        <div className={styles.toolbar} role="group" aria-label="Customer options">
          <label className={styles.field} htmlFor="customer-search">
            Search customers
            <input
              id="customer-search"
              type="search"
              value={customerSearch}
              onChange={(event) => {
                customerRequest.current?.abort();
                customerRequest.current = null;
                customerLoadingMoreRequest.current = false;
                setCustomerSearch(event.target.value);
                setCustno("");
                setCustomers([]);
                setCustomerHasMore(false);
                setCustomerAnnouncement("");
                setCustomerError(null);
                setCustomerLoading(true);
                setCustomerLoadingMore(false);
              }}
              placeholder="Customer code or name"
              maxLength={100}
              disabled={transactionNo !== null}
            />
          </label>
          {customerHasMore && (
            <button
              className={styles.secondary}
              type="button"
              onClick={() => void loadMoreCustomers()}
              aria-disabled={customerLoadingMore}
              aria-busy={customerLoadingMore}
              disabled={transactionNo !== null}
            >
              Load more customers
            </button>
          )}
        </div>
        {customerLoading && <p className={styles.empty} role="status">Loading customers...</p>}
        <p
          className={customerAnnouncement ? styles.empty : styles.srOnly}
          role="status"
          aria-live="polite"
        >
          {customerAnnouncement}
        </p>
        {customerError && <p className={styles.error} role="alert">{customerError}</p>}
        {!customerLoading && !customerError && customers.length === 0 && (
          <p className={styles.empty} role="status">
            {customerSearch.trim()
              ? "No active customers match this search."
              : "No eligible active customers are available."}
          </p>
        )}

        <div className={styles.toolbar} role="group" aria-label="Employee options">
          <label className={styles.field} htmlFor="employee-search">
            Search employees
            <input
              id="employee-search"
              type="search"
              value={employeeSearch}
              onChange={(event) => {
                employeeRequest.current?.abort();
                employeeRequest.current = null;
                employeeLoadingMoreRequest.current = false;
                setEmployeeSearch(event.target.value);
                setEmpno("");
                setEmployees([]);
                setEmployeeHasMore(false);
                setEmployeeAnnouncement("");
                setEmployeeError(null);
                setEmployeeLoading(validSalesDate);
                setEmployeeLoadingMore(false);
              }}
              placeholder="Employee code or name"
              maxLength={100}
              disabled={transactionNo !== null}
            />
          </label>
          {employeeHasMore && (
            <button
              className={styles.secondary}
              type="button"
              onClick={() => void loadMoreEmployees()}
              aria-disabled={employeeLoadingMore}
              aria-busy={employeeLoadingMore}
              disabled={transactionNo !== null}
            >
              Load more employees
            </button>
          )}
        </div>
        {!validSalesDate && (
          <p className={styles.empty} role="status">
            Enter a valid Sales Date before eligible employees can be loaded.
          </p>
        )}
        {validSalesDate && employeeLoading && (
          <p className={styles.empty} role="status">Loading employees active on this Sales Date...</p>
        )}
        <p
          className={employeeAnnouncement ? styles.empty : styles.srOnly}
          role="status"
          aria-live="polite"
        >
          {employeeAnnouncement}
        </p>
        {employeeError && <p className={styles.error} role="alert">{employeeError}</p>}
        {validSalesDate && !employeeLoading && !employeeError && employees.length === 0 && (
          <p className={styles.empty} role="status">
            {employeeSearch.trim()
              ? "No eligible active employees match this search for the Sales Date."
              : "No eligible active employees are available for the Sales Date."}
          </p>
        )}

        <form onSubmit={createSale}>
          <div className={styles.form}>
            <label className={styles.field} htmlFor="sale-transno">
              Transaction No.
              <input
                id="sale-transno"
                type="text"
                value={transactionNo ?? "Assigned when saved"}
                readOnly
                aria-readonly="true"
              />
            </label>

            <label className={styles.field} htmlFor="sale-date">
              Sales date <span aria-hidden="true">*</span>
              <input
                id="sale-date"
                type="date"
                value={salesdate}
                onChange={(event) => changeSalesDate(event.target.value)}
                required
                disabled={transactionNo !== null}
              />
            </label>

            <label className={styles.field} htmlFor="sale-customer">
              Customer <span aria-hidden="true">*</span>
              <select
                id="sale-customer"
                value={custno}
                onChange={(event) => setCustno(event.target.value)}
                aria-describedby="sale-customer-help"
                required
                disabled={customerLoading || customers.length === 0 || transactionNo !== null}
              >
                <option value="">Select active customer</option>
                {customers.map((customer) => (
                  <option key={customer.custno} value={customer.custno}>
                    {customer.custno} — {customer.custname ?? customer.custno}
                  </option>
                ))}
              </select>
              <span id="sale-customer-help" className={styles.muted}>
                Choose from active customers matching the search.
              </span>
            </label>

            <label className={styles.field} htmlFor="sale-employee">
              Employee <span aria-hidden="true">*</span>
              <select
                id="sale-employee"
                value={empno}
                onChange={(event) => setEmpno(event.target.value)}
                aria-describedby="sale-employee-help"
                required
                disabled={!validSalesDate || employeeLoading || employees.length === 0 || transactionNo !== null}
              >
                <option value="">Select active employee</option>
                {employees.map((employee) => (
                  <option key={employee.empno} value={employee.empno}>
                    {employee.empno} — {[employee.firstname, employee.lastname].filter(Boolean).join(" ")}
                  </option>
                ))}
              </select>
              <span id="sale-employee-help" className={styles.muted}>
                {!validSalesDate
                  ? "Enter a valid Sales Date to load eligible employees."
                  : "Only employees active on this Sales Date are available."}
              </span>
            </label>
          </div>

          <div className={styles.formActions}>
            <button className={styles.secondary} type="button" onClick={() => router.push("/sales")}>
              Cancel
            </button>
            {transactionNo ? (
              <>
                {canOpenDetail && (
                  <button
                    className={styles.primary}
                    type="button"
                    onClick={() => router.push("/sales/" + encodeURIComponent(transactionNo))}
                  >
                    Open Sale Detail
                  </button>
                )}
                <button className={styles.secondary} type="button" onClick={resetForm}>
                  Create another sale
                </button>
              </>
            ) : (
              <button
                className={styles.primary}
                type="submit"
                disabled={
                  saving ||
                  !validSalesDate ||
                  !custno ||
                  !empno ||
                  customerLoading ||
                  employeeLoading
                }
              >
                {saving ? "Creating..." : "Create sale"}
              </button>
            )}
          </div>
        </form>
      </section>
    </ModuleWorkspace>
  );
}
