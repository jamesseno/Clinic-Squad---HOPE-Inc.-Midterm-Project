"use client";

import { Fragment } from "react";
import styles from "./NumberedPagination.module.css";

export default function NumberedPagination({ page, size, total, label, onPage, onSize }: {
  page: number;
  size: number;
  total: number;
  label: string;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
}) {
  const last = Math.max(1, Math.ceil(total / size));
  const visible = Array.from(new Set([1, page - 1, page, page + 1, last]))
    .filter(number => number >= 1 && number <= last).sort((a, b) => a - b);

  return (
    <div className={styles.pagination}>
      <span role="status">{total ? `${(page - 1) * size + 1}–${Math.min(page * size, total)} of ${total} ${label}` : `0 ${label}`}</span>
      <label className={styles.pageSize}>Per page
        <select value={size} onChange={event => onSize(Number(event.target.value))}>
          <option value={10}>10</option><option value={25}>25</option><option value={50}>50</option>
        </select>
      </label>
      <nav aria-label={`${label} pages`} className={styles.buttons}>
        <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        {visible.map((number, index) => (
          <Fragment key={number}>
            {index > 0 && number - visible[index - 1] > 1 && <span aria-hidden="true">…</span>}
            <button type="button" aria-label={`Page ${number}`} aria-current={page === number ? "page" : undefined}
              onClick={() => onPage(number)}>{number}</button>
          </Fragment>
        ))}
        <button type="button" disabled={page >= last} onClick={() => onPage(page + 1)}>Next</button>
      </nav>
    </div>
  );
}
