"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import SearchAutocomplete, { useDebouncedSearch } from "@/components/SearchAutocomplete";
import styles from "@/components/ModuleWorkspace.module.css";

interface Fields {
  salesdate: string | null;
  custno: string | null;
  empno: string | null;
}

type Options = {
  customers?: { custno: string; custname: string | null }[];
  employees?: { empno: string; firstname: string | null; lastname: string | null }[];
  customerHasMore?: boolean;
  employeeHasMore?: boolean;
};

export default function SaleHeaderEditor({ transno, sale, onCancel, onSaved }: {
  transno: string;
  sale: Fields;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const router = useRouter();
  const [salesdate, setSalesdate] = useState(sale.salesdate ?? "");
  const [customerSearch, setCustomerSearch] = useState("");
  const [employeeSearch, setEmployeeSearch] = useState("");
  const customerQuery = useDebouncedSearch(customerSearch.trim());
  const employeeQuery = useDebouncedSearch(employeeSearch.trim());
  const requestKey = new URLSearchParams({ mode: "header", customerSearch: customerQuery, employeeSearch: employeeQuery, salesDate: salesdate }).toString();
  const [loadedKey, setLoadedKey] = useState("");
  const [custno, setCustno] = useState(sale.custno ?? "");
  const [empno, setEmpno] = useState(sale.empno ?? "");
  const [options, setOptions] = useState<Options>({});
  const [optionError, setOptionError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    formRef.current?.focus();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/sales?${requestKey}`, { signal: controller.signal });
        if (response.status === 401) { router.replace("/"); return; }
        const body = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(body.error ?? "Could not load customer and employee options.");
        setOptions(body);
        setOptionError("");
      } catch (cause) {
        if (!controller.signal.aborted) {
          setOptions({});
          setOptionError(cause instanceof Error ? cause.message : "Could not load options.");
        }
      } finally {
        if (!controller.signal.aborted) setLoadedKey(requestKey);
      }
    }
    void load();
    return () => controller.abort();
  }, [requestKey, router]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const response = await fetch(`/api/sales/${encodeURIComponent(transno)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ salesdate, custno, empno }),
      });
      if (response.status === 401) { router.replace("/"); return; }
      if (!response.ok) {
        const body = await response.json();
        const fieldErrors = Object.values(body.fieldErrors ?? {}).join(" ");
        setSaveError(fieldErrors || body.error || "Could not save sale changes.");
        return;
      }
      onSaved();
    } catch {
      setSaveError("Could not confirm the save. Refresh the sale before trying again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className={styles.cardHeading}><p>Changing the date recalculates line prices and the sale total.</p></div>
      {optionError && <p className={styles.error} role="alert">{optionError}</p>}
      {saveError && <p className={styles.error} role="alert">{saveError}</p>}
      <form ref={formRef} className={styles.form} aria-label="Edit sale header" tabIndex={-1} onSubmit={save}>
        <label className={styles.field}>Sale date
          <input type="date" required value={salesdate} disabled={saving} onChange={(event) => setSalesdate(event.target.value)} />
        </label>
        <SearchAutocomplete
          id="edit-sale-search-customer"
          label="Find customer"
          fieldClassName={styles.field}
          value={customerSearch}
          onValueChange={setCustomerSearch}
          onSelect={(item) => {
            setCustno(item.value);
            setCustomerSearch(item.value);
          }}
          loading={loadedKey !== requestKey || customerSearch.trim() !== customerQuery}
          unavailable={Boolean(optionError)}
          disabled={saving}
          serverFiltered
          suggestions={(options.customers ?? []).map((row) => ({
            id: row.custno,
            value: row.custno,
            label: row.custname || row.custno,
            detail: row.custno,
          }))}
        />
        <label className={styles.field} htmlFor="edit-sale-customer">Customer
          <select id="edit-sale-customer" value={custno} required disabled={saving} onChange={(event) => setCustno(event.target.value)}>
            <option value="">Choose customer</option>
            {custno && !options.customers?.some((row) => row.custno === custno) && <option value={custno}>{custno} (selected)</option>}
            {options.customers?.map((row) => <option key={row.custno} value={row.custno}>{row.custno} · {row.custname}</option>)}
          </select>
          {options.customerHasMore && <small>Search for more customers.</small>}
        </label>
        <SearchAutocomplete
          id="edit-sale-search-employee"
          label="Find employee"
          fieldClassName={styles.field}
          value={employeeSearch}
          onValueChange={setEmployeeSearch}
          onSelect={(item) => {
            setEmpno(item.value);
            setEmployeeSearch(item.value);
          }}
          loading={loadedKey !== requestKey || employeeSearch.trim() !== employeeQuery}
          unavailable={Boolean(optionError)}
          disabled={saving}
          serverFiltered
          suggestions={(options.employees ?? []).map((row) => ({
            id: row.empno,
            value: row.empno,
            label: [row.firstname, row.lastname].filter(Boolean).join(" ") || row.empno,
            detail: row.empno,
          }))}
        />
        <label className={styles.field} htmlFor="edit-sale-employee">Employee
          <select id="edit-sale-employee" value={empno} required disabled={saving} onChange={(event) => setEmpno(event.target.value)}>
            <option value="">Choose employee</option>
            {empno && !options.employees?.some((row) => row.empno === empno) && <option value={empno}>{empno} (selected)</option>}
            {options.employees?.map((row) => <option key={row.empno} value={row.empno}>{row.empno} · {[row.firstname, row.lastname].filter(Boolean).join(" ")}</option>)}
          </select>
          {options.employeeHasMore && <small>Search for more employees.</small>}
        </label>
        <div className={styles.formActions}>
          <button className={styles.secondary} type="button" disabled={saving} onClick={onCancel}>Cancel</button>
          <button className={styles.primary} type="submit" disabled={saving}>{saving ? "Saving…" : "Save sale changes"}</button>
        </div>
      </form>
    </>
  );
}
