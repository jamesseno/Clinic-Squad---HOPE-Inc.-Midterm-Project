const auditActions = ["ADD", "EDIT", "DELETE", "RESTORE"] as const;

export type AuditAction = (typeof auditActions)[number];

export interface AuditFilters {
  from: string | null;
  to: string | null;
  action: AuditAction | null;
  table: string | null;
  actor: string | null;
  page: number;
}

export function escapeAuditActorPattern(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

type AuditFiltersResult =
  | { ok: true; filters: AuditFilters }
  | { ok: false; error: string };

function parseDate(value: string | null) {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return false;

  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? value
    : false;
}

export function parseAuditFilters(params: URLSearchParams): AuditFiltersResult {
  const from = parseDate(params.get("from"));
  const to = parseDate(params.get("to"));
  if (from === false || to === false) {
    return { ok: false, error: "Dates must be valid YYYY-MM-DD values." };
  }
  if (from && to && from > to) {
    return { ok: false, error: "The start date must be on or before the end date." };
  }

  const rawAction = params.get("action")?.trim().toUpperCase() ?? "";
  if (rawAction && !auditActions.includes(rawAction as AuditAction)) {
    return { ok: false, error: "Choose a valid audit action." };
  }

  const tableValue = params.get("table")?.trim() ?? "";
  if (tableValue.length > 30) {
    return { ok: false, error: "Table filters are limited to 30 characters." };
  }

  const actorValue = params.get("actor")?.trim() ?? "";
  if (actorValue.length > 50) {
    return { ok: false, error: "Actor filters are limited to 50 characters." };
  }

  const rawPage = params.get("page") ?? "1";
  if (!/^[1-9]\d*$/.test(rawPage)) {
    return { ok: false, error: "Page must be a whole number from 1 to 1000." };
  }
  const page = Number(rawPage);
  if (!Number.isSafeInteger(page) || page > 1000) {
    return { ok: false, error: "Page must be a whole number from 1 to 1000." };
  }

  return {
    ok: true,
    filters: {
      from,
      to,
      action: rawAction ? (rawAction as AuditAction) : null,
      table: tableValue ? tableValue.toLowerCase() : null,
      actor: actorValue || null,
      page,
    },
  };
}
