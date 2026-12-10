"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import DepartmentFilter from "@/components/DepartmentFilter";
import shared from "@/components/ModuleWorkspace.module.css";
import { dashboardTypes, defaultViewRights, managementSections, widgetNames, type ManagementResponse, type ManagementRow, type Widget } from "@/lib/management";
import styles from "./Management.module.css";

export type Save = (payload: Record<string, unknown>) => Promise<boolean>;
const value = (row: ManagementRow | undefined, key: string, fallback = "") => String(row?.[key] ?? fallback);
const numeric = (form: FormData, key: string) => form.get(key) === "" || form.get(key) === null ? null : Number(form.get(key));
const read = (form: FormData, key: string) => String(form.get(key) ?? "");

function Input({ name, label, initial, kind = "text", required, maxLength, min, max, step }: {
  name: string; label: string; initial?: string; kind?: string; required?: boolean; maxLength?: number; min?: number; max?: number; step?: string;
}) {
  return <label className={shared.field}>{label}
    <input name={name} type={kind} defaultValue={initial} required={required} maxLength={maxLength} min={min} max={max} step={step} />
  </label>;
}

export function FormDialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className={styles.dialog} onCancel={close} aria-label={title}>
    <div className={styles.dialogHeading}><h2>{title}</h2></div>
    {children}
  </dialog>;
}

function FormActions({ close, busy, label = "Save" }: { close?: () => void; busy: boolean; label?: string }) {
  return <div className={styles.controls}>
    <button className={shared.primary} disabled={busy} type="submit">{busy ? "Saving…" : label}</button>
    {close && <button className={shared.secondary} type="button" onClick={close} disabled={busy}>Cancel</button>}
  </div>;
}

export function PriceFields({ row }: { row?: ManagementRow }) {
  return <>
    <Input name="base" label="Base price" kind="number" initial={value(row,"base_price")} min={0.01} max={99999999.99} step="0.01" />
    <Input name="sale" label="Sale price" kind="number" initial={value(row,"sale_price")} min={0} max={99999999.99} step="0.01" />
    <Input name="tax" label="Tax rate (%)" kind="number" initial={value(row,"tax_rate","0")} min={0} max={100} step="0.01" />
  </>;
}

export function ProductForm({ row, data, save, close, busy }: { row?: ManagementRow; data: ManagementResponse; save: Save; close: () => void; busy: boolean }) {
  const [department, setDepartment] = useState(value(row,"department_code"));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await save({ action:row ? "edit" : "create", item:{
      sku:read(form,"sku"), name:read(form,"name"), category:read(form,"category"),
      description:read(form,"description"), unit:read(form,"unit"), module:read(form,"module"),
      department:department || null, stock:numeric(form,"stock"), archived:read(form,"status")==="archived",
      basePrice:numeric(form,"base"), salePrice:numeric(form,"sale"), taxRate:numeric(form,"tax") ?? 0,
    } });
  }
  return <form className={styles.form} onSubmit={submit}>
    <div className={styles.formGrid}>
      {row ? <label className={shared.field}>SKU<input name="sku" readOnly value={value(row,"sku")} /></label>
        : <Input name="sku" label="SKU (up to 6 characters)" maxLength={6} required />}
      <Input name="name" label="Product name" initial={value(row,"name")} maxLength={100} required />
      <Input name="category" label="Category" initial={value(row,"category")} maxLength={60} />
      <DepartmentFilter emptyLabel="Unassigned" options={data.departments} value={department} onChange={setDepartment} className={shared.field} />
      <label className={shared.field}>Module assignment<select name="module" defaultValue={value(row,"module_code","product")} required>
        {data.modules?.map(module => <option key={module.code} value={module.code}>{module.name}</option>)}
      </select></label>
      <label className={shared.field}>Unit<select name="unit" defaultValue={value(row,"unit","ea")}>
        <option value="ea">Each</option><option value="pc">Piece</option><option value="pkg">Package</option>
        <option value="mtr">Meter</option><option value="ltr">Liter</option>
      </select></label>
      <Input name="stock" label="Stock quantity" initial={value(row,"stock", "0")} kind="number" min={0} step="0.01" />
      {data.permissions?.archive && <label className={shared.field}>Status<select name="status">
        <option value="active">Active</option><option value="archived">Archived</option>
      </select></label>}
      {data.permissions?.prices && !row && <PriceFields />}
    </div>
    <label className={shared.field}>Description<textarea name="description" maxLength={500} defaultValue={value(row,"description")} /></label>
    <FormActions close={close} busy={busy} label={row ? "Save product" : "Add product"} />
  </form>;
}

export function PriceForm({ row, skus, save, close, busy }: { row?: ManagementRow; skus: string[]; save: Save; close?: () => void; busy: boolean }) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await save({ action:"prices", skus, base:numeric(form,"base"), sale:numeric(form,"sale"), tax:numeric(form,"tax") ?? 0 });
  }
  return <form className={styles.form} onSubmit={submit}>
    <div className={styles.formGrid}><PriceFields row={row} /></div>
    <FormActions close={close} busy={busy} label={skus.length === 1 ? "Save price" : `Update ${skus.length} prices`} />
  </form>;
}

export function StockForm({row,save,close,busy}: {row:ManagementRow;save:Save;close:()=>void;busy:boolean}) {
  return <form className={styles.form} onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save({section:"catalog",action:"stock",sku:row.sku,stock:numeric(form,"stock")});
  }}>
    <Input name="stock" label="Stock quantity" initial={value(row,"stock","0")} kind="number" min={0} max={9999999999.99} step="0.01" required />
    <FormActions close={close} busy={busy} label="Save stock" />
  </form>;
}

export function RuleForm({ row, save, close, busy }: { row?: ManagementRow; save: Save; close: () => void; busy: boolean }) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await save({ action:"rule", id:row?.id, rule:{
      name:read(form,"name"), sku:read(form,"sku"), minimumQuantity:numeric(form,"minimumQuantity"),
      discountPercent:numeric(form,"discountPercent"), startsOn:read(form,"startsOn"),
      endsOn:read(form,"endsOn") || null, enabled:form.has("enabled"),
    } });
  }
  return <form className={styles.form} onSubmit={submit}>
    <div className={styles.formGrid}>
      <Input name="name" label="Rule name" initial={value(row,"name")} maxLength={80} required />
      <Input name="sku" label="Product SKU" initial={value(row,"prodcode")} maxLength={6} required />
      <Input name="minimumQuantity" label="Minimum quantity" initial={value(row,"minimum_quantity","1")} kind="number" min={1} max={999999} required />
      <Input name="discountPercent" label="Discount (%)" initial={value(row,"discount_percent")} kind="number" min={0} max={100} step="0.01" required />
      <Input name="startsOn" label="Starts on" initial={value(row,"starts_on")} kind="date" required />
      <Input name="endsOn" label="Ends on (optional)" initial={value(row,"ends_on")} kind="date" />
    </div>
    <label className={shared.checkLabel}><input name="enabled" type="checkbox" defaultChecked={row?.is_active !== false} /> Enable rule</label>
    <FormActions close={close} busy={busy} label="Save rule" />
  </form>;
}

export function DashboardForm({ layout, save, close, busy }: { layout: NonNullable<ManagementResponse["layout"]>; save: Save; close: () => void; busy: boolean }) {
  const [widgets, setWidgets] = useState(layout.widgets);
  const available = dashboardTypes[layout.dashboard].widgets as readonly Widget[];
  const ordered = [...widgets, ...available.filter(widget => !widgets.includes(widget))];
  function move(index: number, offset: number) {
    setWidgets(current => {
      const copy = [...current];
      [copy[index], copy[index + offset]] = [copy[index + offset], copy[index]];
      return copy;
    });
  }
  return <form className={styles.form} onSubmit={event => {
    event.preventDefault();
    void save({ action:"layout", dashboard:layout.dashboard, revision:layout.revision, title:new FormData(event.currentTarget).get("title"), widgets });
  }}>
    <Input name="title" label="Dashboard title" initial={layout.title} maxLength={80} required />
    <ul className={styles.options}>{ordered.map((widget,index) => {
      const enabled = widgets.includes(widget);
      return <li key={widget}>
        <label className={shared.checkLabel}><input type="checkbox" checked={enabled} onChange={() =>
          setWidgets(current => enabled ? current.filter(item => item !== widget) : [...current,widget])} />{widgetNames[widget]}</label>
        {enabled && <>
          <button type="button" className={shared.smallButton} onClick={() => move(index,-1)} disabled={index===0} aria-label={`Move ${widgetNames[widget]} up`}>↑</button>
          <button type="button" className={shared.smallButton} onClick={() => move(index,1)} disabled={index===widgets.length - 1} aria-label={`Move ${widgetNames[widget]} down`}>↓</button>
        </>}
      </li>;
    })}</ul>
    <FormActions close={close} busy={busy || widgets.length===0} label="Save layout" />
  </form>;
}

export function WorkspaceSettings({ data, save, busy }: { data: ManagementResponse; save: Save; busy: boolean }) {
  return <form className={styles.form} onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save({ action:"settings",
      settings:Object.fromEntries(Object.keys(data.settings ?? {}).map(key => [key,form.has(key)])),
      defaults:form.getAll("viewer"),
    });
  }}>
    <h2>Module availability</h2>
    {Object.entries(data.settings ?? {}).map(([key,enabled]) =>
      <label className={shared.checkLabel} key={key}><input type="checkbox" name={key} defaultChecked={enabled} />
        {managementSections[key as keyof typeof managementSections]}</label>)}
    <h2>Default User permissions</h2>
    {Object.entries(defaultViewRights).map(([key,label]) =>
      <label className={shared.checkLabel} key={key}><input type="checkbox" name="viewer" value={key} defaultChecked={data.defaults?.includes(key)} />{label}</label>)}
    <FormActions busy={busy} label="Save settings" />
  </form>;
}
