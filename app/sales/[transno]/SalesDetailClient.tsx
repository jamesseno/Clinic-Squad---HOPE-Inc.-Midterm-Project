"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import shared from "@/components/ModuleWorkspace.module.css";
import { formatSaleTotal } from "@/lib/sales-display";
import styles from "./SalesDetail.module.css";
import SaleHeaderEditor from "./SaleHeaderEditor";
import SaleRecordHistory from "./SaleRecordHistory";
import SalePayments, { type SalePaymentPermissions } from "./SalePayments";

type Amount = number | string | null;

interface SaleHeader {
  transno: string;
  salesdate: string | null;
  custno: string | null;
  custname: string | null;
  empno: string | null;
  firstname: string | null;
  lastname: string | null;
}

interface SaleDetailLine {
  prodcode: string;
  proddesc: string | null;
  quantity: Amount;
  unit_price?: Amount;
  line_amount?: Amount;
}

interface ProductOption {
  prodcode: string;
  proddesc: string | null;
  unit_price?: Amount;
}

interface Permissions {
  view: boolean;
  add: boolean;
  edit: boolean;
  delete: boolean;
  viewAmounts: boolean;
  editHeader?: boolean;
  lineHistory?: boolean;
  payments?: SalePaymentPermissions;
}

interface SaleDetailResponse {
  sale?: SaleHeader | null;
  lines?: SaleDetailLine[];
  transactionTotal?: Amount;
  permissions?: Permissions;
  error?: string;
}

interface ProductsResponse {
  products?: ProductOption[];
  error?: string;
}

const noPermissions: Permissions = {
  view: false,
  add: false,
  edit: false,
  delete: false,
  viewAmounts: false,
};

function displayMoney(value: Amount | undefined) {
  if (value === undefined) return "—";
  if (value === null) return "Incomplete";
  const amount = Number(value);
  return Number.isFinite(amount) ? formatSaleTotal(amount) : "—";
}

function displayQuantity(value: Amount) {
  if (value === null) return "Missing";
  const quantity = Number(value);
  return Number.isFinite(quantity)
    ? quantity.toLocaleString("en-US", { maximumFractionDigits: 2 })
    : "—";
}

function employeeName(sale: SaleHeader) {
  return [sale.firstname, sale.lastname].filter(Boolean).join(" ") || sale.empno || "—";
}

function employeeLabel(sale: SaleHeader) {
  const name = employeeName(sale);
  return sale.empno && name !== sale.empno ? `${sale.empno} — ${name}` : name;
}

export default function SalesDetailClient({ transno, openHeaderEditor }: { transno: string; openHeaderEditor: boolean }) {
  const router = useRouter();
  const [sale, setSale] = useState<SaleHeader | null>(null);
  const [lines, setLines] = useState<SaleDetailLine[]>([]);
  const [transactionTotal, setTransactionTotal] = useState<Amount>(null);
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [productOptions, setProductOptions] = useState<ProductOption[]>([]);
  const [productOptionsError, setProductOptionsError] = useState<string | null>(null);
  const [productOptionsLoading, setProductOptionsLoading] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [editingProduct, setEditingProduct] = useState<string | null>(null);
  const [editProductOptions, setEditProductOptions] = useState<ProductOption[]>([]);
  const [editOptionsLoading, setEditOptionsLoading] = useState(false);
  const [editProduct, setEditProduct] = useState("");
  const [editQuantity, setEditQuantity] = useState("");
  const [editTargetProduct, setEditTargetProduct] = useState("");
  const [deleteTargetProduct, setDeleteTargetProduct] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [editingHeader, setEditingHeader] = useState(openHeaderEditor);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadProductOptions = useCallback(async (signal: AbortSignal) => {
    setProductOptionsLoading(true);
    setProductOptionsError(null);
    try {
      const params = new URLSearchParams({ mode: "products" });
      const response = await fetch(
        "/api/sales/" + encodeURIComponent(transno) + "/details?" + params.toString(),
        { cache: "no-store", signal },
      );
      const body = (await response.json()) as ProductsResponse;
      if (signal.aborted) return;
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      if (!response.ok) {
        setProductOptionsError(body.error ?? "Could not load active products.");
        return;
      }
      setProductOptions(body.products ?? []);
    } catch {
      if (!signal.aborted) setProductOptionsError("Could not reach the product service.");
    } finally {
      if (!signal.aborted) setProductOptionsLoading(false);
    }
  }, [router, transno]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/sales/" + encodeURIComponent(transno) + "/details", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json()) as SaleDetailResponse;
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        if (!response.ok) {
          setPermissions(null);
          setError(body.error ?? "Could not load this Sale Detail.");
          return;
        }

        const currentPermissions = body.permissions ?? noPermissions;
        setSale(body.sale ?? null);
        setLines(body.lines ?? []);
        setTransactionTotal(body.transactionTotal ?? null);
        setPermissions(currentPermissions);
        setError(null);
        if (currentPermissions.add) void loadProductOptions(controller.signal);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPermissions(null);
          setError("Could not reach the Sale Detail service.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [loadProductOptions, refreshKey, router, transno]);

  async function readError(response: Response) {
    const body = (await response.json()) as { error?: string };
    return body.error ?? "The Sale Detail could not be saved.";
  }

  async function addLine(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProduct || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/sales/" + encodeURIComponent(transno) + "/details", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prodcode: selectedProduct,
          quantity: quantity.trim() === "" ? null : quantity,
        }),
      });
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      setSelectedProduct("");
      setQuantity("1");
      setNotice("Sale Detail added.");
      setRefreshKey((current) => current + 1);
    } catch {
      setError("Could not reach the Sale Detail service.");
    } finally {
      setSaving(false);
    }
  }

  async function beginEdit(line: SaleDetailLine) {
    setError(null);
    setNotice(null);
    setEditingProduct(line.prodcode);
    setEditProduct(line.prodcode);
    setEditQuantity(line.quantity === null ? "" : String(line.quantity));
    setEditProductOptions([]);
    setEditOptionsLoading(true);
    try {
      const params = new URLSearchParams({ mode: "products", currentProdcode: line.prodcode });
      const response = await fetch(
        "/api/sales/" + encodeURIComponent(transno) + "/details?" + params.toString(),
        { cache: "no-store" },
      );
      const body = (await response.json()) as ProductsResponse;
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      if (!response.ok) {
        setError(body.error ?? "Could not load Product options for editing.");
        return;
      }
      setEditProductOptions(body.products ?? []);
    } catch {
      setError("Could not reach the product service.");
    } finally {
      setEditOptionsLoading(false);
    }
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingProduct || !editProduct || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(
        "/api/sales/" + encodeURIComponent(transno) + "/details/" + encodeURIComponent(editingProduct),
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prodcode: editProduct,
            quantity: editQuantity.trim() === "" ? null : editQuantity,
          }),
        },
      );
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      setEditingProduct(null);
      setEditTargetProduct("");
      setNotice("Sale Detail updated.");
      setRefreshKey((current) => current + 1);
    } catch {
      setError("Could not reach the Sale Detail service.");
    } finally {
      setSaving(false);
    }
  }

  async function removeLine(prodcode: string) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(
        "/api/sales/" + encodeURIComponent(transno) + "/details/" + encodeURIComponent(prodcode),
        { method: "DELETE" },
      );
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      setConfirmDelete(null);
      setDeleteTargetProduct("");
      setNotice("Sale Detail removed.");
      setRefreshKey((current) => current + 1);
    } catch {
      setError("Could not reach the Sale Detail service.");
    } finally {
      setSaving(false);
    }
  }

  const canViewAmounts = permissions?.viewAmounts === true;
  const selectedProductOption = productOptions.find((product) => product.prodcode === selectedProduct);

  return (
    <div className={styles.pageStack}>
      <div className={shared.heading}>
        <div>
          <h1>Sale Detail</h1>
          <p>Review and update this transaction. Quantity changes update inventory for tracked products.</p>
        </div>
        <Link className={shared.secondary} href="/sales">Back to Sales</Link>
      </div>

      {error && <p className={shared.error} role="alert">{error}</p>}
      {notice && <p className={shared.notice} role="status" aria-live="polite">{notice}</p>}

      {loading ? (
        <section className={shared.card} aria-labelledby="sale-loading-title">
          <div className={shared.cardHeading}>
            <div>
              <h2 id="sale-loading-title">Loading Sale Detail</h2>
              <p>Loading the transaction and its active line items.</p>
            </div>
          </div>
          <p className={shared.empty} role="status">Loading Sale {transno}…</p>
        </section>
      ) : (
        <>
          {sale && (
            <section className={shared.card} aria-labelledby="sale-summary-title">
              <div className={shared.cardHeading}>
                <div>
                  <h2 id="sale-summary-title">Transaction details</h2>
                  <p>Product prices use the Sales Date.</p>
                </div>
                {permissions?.editHeader && !editingHeader && (
                  <button className={shared.secondary} type="button" onClick={() => setEditingHeader(true)}>Edit sale header</button>
                )}
              </div>
              <dl className={styles.summaryGrid}>
                <div className={styles.summaryItem}>
                  <dt>Transaction No.</dt>
                  <dd>{sale.transno}</dd>
                </div>
                <div className={styles.summaryItem}>
                  <dt>Sales Date</dt>
                  <dd>{sale.salesdate ?? "—"}</dd>
                </div>
                <div className={styles.summaryItem}>
                  <dt>Customer</dt>
                  <dd>{[sale.custno, sale.custname].filter(Boolean).join(" — ") || "—"}</dd>
                </div>
                <div className={styles.summaryItem}>
                  <dt>Employee</dt>
                  <dd>{employeeLabel(sale)}</dd>
                </div>
              </dl>
              {editingHeader && permissions?.editHeader && (
                <SaleHeaderEditor transno={transno} sale={sale} onCancel={() => setEditingHeader(false)} onSaved={() => {
                  setEditingHeader(false);
                  setNotice("Sale header updated.");
                  setRefreshKey((value) => value + 1);
                }} />
              )}
            </section>
          )}

          {permissions?.payments && (
            <SalePayments
              key={transno}
              transno={transno}
              permissions={permissions.payments}
              saleRevision={refreshKey}
            />
          )}

          {!permissions?.view && permissions && (permissions.add || permissions.edit || permissions.delete) && (
            <p className={shared.empty} role="status">
              Saved lines are hidden because this account does not have Sale Detail viewing access.
            </p>
          )}

          {!permissions?.view && permissions && (permissions.edit || permissions.delete) && (
            <section className={shared.card} aria-labelledby="restricted-sale-actions-title">
              <div className={shared.cardHeading}>
                <div>
                  <h2 id="restricted-sale-actions-title">Update by Product code</h2>
                  <p>Enter a known Product code to perform an authorized action without listing saved lines.</p>
                </div>
              </div>

              {permissions.edit && (
                <>
                  <form
                    className={styles.lineForm}
                    onSubmit={(event) => {
                      event.preventDefault();
                      const prodcode = editTargetProduct.trim().toUpperCase();
                      if (prodcode) void beginEdit({ prodcode, proddesc: null, quantity: null });
                    }}
                  >
                    <label className={`${shared.field} ${styles.productField}`} htmlFor="hidden-edit-product">
                      Product code to edit
                      <input
                        id="hidden-edit-product"
                        type="text"
                        value={editTargetProduct}
                        onChange={(event) => setEditTargetProduct(event.target.value)}
                        maxLength={6}
                        required
                        disabled={editOptionsLoading || saving}
                      />
                    </label>
                    <button className={shared.secondary} type="submit" disabled={editOptionsLoading || saving}>
                      {editOptionsLoading ? "Loading…" : "Load line"}
                    </button>
                  </form>

                  {editingProduct && (
                    <form onSubmit={saveEdit} className={styles.lineForm}>
                      <label className={`${shared.field} ${styles.productField}`} htmlFor="hidden-edit-replacement">
                        Replacement Product
                        <select
                          id="hidden-edit-replacement"
                          value={editProduct}
                          onChange={(event) => setEditProduct(event.target.value)}
                          required
                          disabled={editOptionsLoading || saving || editProductOptions.length === 0}
                        >
                          {editProductOptions.map((product) => (
                            <option key={product.prodcode} value={product.prodcode}>
                              {product.prodcode} — {product.proddesc ?? "Product"}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className={`${shared.field} ${styles.quantityField}`} htmlFor="hidden-edit-quantity">
                        New quantity
                        <input
                          id="hidden-edit-quantity"
                          type="number"
                          min="0"
                          max="99999999.99"
                          step="0.01"
                          inputMode="decimal"
                          value={editQuantity}
                          onChange={(event) => setEditQuantity(event.target.value)}
                          aria-describedby="hidden-edit-quantity-help"
                          disabled={saving}
                        />
                        <span id="hidden-edit-quantity-help" className={shared.muted}>
                          Tracked products require a quantity. Other lines can be left incomplete.
                        </span>
                      </label>
                      <button className={shared.primary} type="submit" disabled={saving || editOptionsLoading}>
                        {saving ? "Saving…" : "Save edit"}
                      </button>
                      <button
                        className={shared.secondary}
                        type="button"
                        onClick={() => setEditingProduct(null)}
                        disabled={saving}
                      >
                        Cancel
                      </button>
                    </form>
                  )}
                </>
              )}

              {permissions.delete && (
                <>
                  <form
                    className={styles.lineForm}
                    onSubmit={(event) => {
                      event.preventDefault();
                      setConfirmDelete(deleteTargetProduct.trim().toUpperCase());
                    }}
                  >
                    <label className={`${shared.field} ${styles.productField}`} htmlFor="hidden-delete-product">
                      Product code to remove
                      <input
                        id="hidden-delete-product"
                        type="text"
                        value={deleteTargetProduct}
                        onChange={(event) => setDeleteTargetProduct(event.target.value)}
                        maxLength={6}
                        required
                        disabled={saving}
                      />
                    </label>
                    <button className={shared.secondary} type="submit" disabled={saving}>
                      Prepare removal
                    </button>
                  </form>
                  {confirmDelete && confirmDelete === deleteTargetProduct.trim().toUpperCase() && (
                    <div className={styles.restrictedConfirm} role="group" aria-label="Confirm Sale Detail removal">
                      <span>Remove line {confirmDelete}?</span>
                      <button className={shared.danger} type="button" onClick={() => void removeLine(confirmDelete)} disabled={saving}>
                        {saving ? "Removing…" : "Confirm remove"}
                      </button>
                      <button className={shared.secondary} type="button" onClick={() => setConfirmDelete(null)} disabled={saving}>
                        Cancel
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {permissions?.add && (
            <section className={shared.card} aria-labelledby="add-sale-detail-title">
              <div className={shared.cardHeading}>
                <div>
                  <h2 id="add-sale-detail-title">Add line item</h2>
                  <p>Select an active Product. Its price is resolved for this Sale&apos;s date.</p>
                </div>
              </div>
              {productOptionsError && <p className={shared.error} role="alert">{productOptionsError}</p>}
              <form onSubmit={addLine} className={`${styles.lineForm} ${canViewAmounts ? styles.withPrice : styles.withoutPrice}`}>
                <label className={`${shared.field} ${styles.productField}`} htmlFor="sale-detail-product">
                  Product <span aria-hidden="true">*</span>
                  <select
                    id="sale-detail-product"
                    value={selectedProduct}
                    onChange={(event) => setSelectedProduct(event.target.value)}
                    required
                    disabled={productOptionsLoading || productOptions.length === 0 || saving}
                  >
                    <option value="">Choose an active Product</option>
                    {productOptions.map((product) => (
                      <option key={product.prodcode} value={product.prodcode}>
                        {product.prodcode} — {product.proddesc ?? "Product"}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={`${shared.field} ${styles.quantityField}`} htmlFor="sale-detail-quantity">
                  Quantity
                  <input
                    id="sale-detail-quantity"
                    type="number"
                    min="0"
                    max="99999999.99"
                    step="0.01"
                    inputMode="decimal"
                    value={quantity}
                    onChange={(event) => setQuantity(event.target.value)}
                    aria-describedby="sale-detail-quantity-help"
                    disabled={saving}
                  />
                  <span id="sale-detail-quantity-help" className={shared.muted}>
                    Leave blank to save an incomplete line; negative quantities are rejected.
                  </span>
                </label>
                {canViewAmounts && (
                  <div className={styles.pricePreview} aria-live="polite">
                    <span>Unit price at sale date</span>
                    <strong>
                      {!selectedProductOption
                        ? "Select a Product"
                        : displayMoney(selectedProductOption.unit_price)}
                    </strong>
                  </div>
                )}
                <button
                  className={`${shared.primary} ${styles.addButton}`}
                  type="submit"
                  disabled={saving || productOptionsLoading || !selectedProduct}
                  aria-busy={saving}
                >
                  {saving ? "Adding…" : "Add line"}
                </button>
              </form>
              {!productOptionsLoading && productOptions.length === 0 && !productOptionsError && (
                <p className={shared.empty} role="status">No unused active Products are available for this Sale.</p>
              )}
            </section>
          )}

          {permissions?.view && (
            <section className={shared.card} aria-labelledby="sale-lines-title">
              <div className={shared.cardHeading}>
                <div>
                  <h2 id="sale-lines-title">Line items</h2>
                  <p>Active lines contribute to the transaction total.</p>
                </div>
                <p>{lines.length} line{lines.length === 1 ? "" : "s"}</p>
              </div>

              {lines.length === 0 ? (
                <p className={shared.empty} role="status">No active line items yet.</p>
              ) : (
                <div className={styles.linesWrap} role="region" aria-label="Sale line items" tabIndex={0}>
                  <table className={styles.linesTable}>
                    <caption className={shared.srOnly}>Active products and quantities in Sale {transno}</caption>
                    <thead>
                      <tr>
                        <th scope="col">Product</th>
                        {canViewAmounts && <th scope="col">Unit price at sale date</th>}
                        <th scope="col">Quantity</th>
                        {canViewAmounts && <th scope="col">Line total</th>}
                        {(permissions.edit || permissions.delete) && <th scope="col">Actions</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((line) => (
                        <tr key={line.prodcode}>
                          {editingProduct === line.prodcode ? (
                            <>
                              <td data-label="Product">
                                <form id={`edit-${line.prodcode}`} onSubmit={saveEdit} className={styles.inlineEdit}>
                                  <label className={`${shared.field} ${styles.inlineProduct}`} htmlFor={`edit-product-${line.prodcode}`}>
                                    Product
                                    <select
                                      id={`edit-product-${line.prodcode}`}
                                      value={editProduct}
                                      onChange={(event) => setEditProduct(event.target.value)}
                                      disabled={editOptionsLoading || saving}
                                    >
                                      {editProductOptions.map((product) => (
                                        <option key={product.prodcode} value={product.prodcode}>
                                          {product.prodcode} — {product.proddesc ?? "Product"}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                </form>
                              </td>
                              {canViewAmounts && (
                                <td data-label="Unit price at sale date">
                                  {displayMoney(editProductOptions.find((product) => product.prodcode === editProduct)?.unit_price)}
                                </td>
                              )}
                              <td data-label="Quantity">
                                <label className={`${shared.field} ${styles.inlineQuantity}`} htmlFor={`edit-quantity-${line.prodcode}`}>
                                  Quantity
                                  <input
                                    id={`edit-quantity-${line.prodcode}`}
                                    type="number"
                                    min="0"
                                    max="99999999.99"
                                    step="0.01"
                                    inputMode="decimal"
                                    value={editQuantity}
                                    onChange={(event) => setEditQuantity(event.target.value)}
                                    form={`edit-${line.prodcode}`}
                                    disabled={saving}
                                  />
                                </label>
                              </td>
                              {canViewAmounts && <td data-label="Line total">Recalculate on save</td>}
                              <td data-label="Actions" className={styles.rowActions}>
                                <button className={shared.primary} type="submit" form={`edit-${line.prodcode}`} disabled={saving || editOptionsLoading}>
                                  {saving ? "Saving…" : "Save"}
                                </button>
                                <button className={shared.secondary} type="button" onClick={() => setEditingProduct(null)} disabled={saving}>
                                  Cancel
                                </button>
                              </td>
                            </>
                          ) : (
                            <>
                              <td data-label="Product">
                                <strong>{line.prodcode}</strong>
                                <span className={styles.productDescription}>{line.proddesc ?? ""}</span>
                              </td>
                              {canViewAmounts && <td data-label="Unit price at sale date">{displayMoney(line.unit_price)}</td>}
                              <td data-label="Quantity">{displayQuantity(line.quantity)}</td>
                              {canViewAmounts && <td data-label="Line total">{displayMoney(line.line_amount)}</td>}
                              {(permissions.edit || permissions.delete) && (
                                <td data-label="Actions" className={styles.rowActions}>
                                  {permissions.edit && (
                                    <button className={shared.secondary} type="button" onClick={() => void beginEdit(line)} disabled={saving}>
                                      Edit
                                    </button>
                                  )}
                                  {permissions.delete && (confirmDelete === line.prodcode ? (
                                    <>
                                      <span>Remove this line?</span>
                                      <button className={shared.danger} type="button" onClick={() => void removeLine(line.prodcode)} disabled={saving}>
                                        Confirm remove
                                      </button>
                                      <button className={shared.secondary} type="button" onClick={() => setConfirmDelete(null)} disabled={saving}>
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <button className={shared.danger} type="button" onClick={() => setConfirmDelete(line.prodcode)} disabled={saving}>
                                      Remove
                                    </button>
                                  ))}
                                </td>
                              )}
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {permissions.lineHistory && (
                <SaleRecordHistory
                  transno={transno} kind="lines" revision={refreshKey}
                  onChanged={() => setRefreshKey((current) => current + 1)}
                />
              )}

              {canViewAmounts && (
                <div className={styles.totalRow} aria-live="polite">
                  <span>Transaction total</span>
                  <strong>{displayMoney(transactionTotal)}</strong>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
