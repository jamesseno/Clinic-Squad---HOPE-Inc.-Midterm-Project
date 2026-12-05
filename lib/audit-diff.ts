export interface AuditChange {
  field: string;
  before: string;
  after: string;
}

interface FlattenedAuditValue {
  display: string;
  comparison: string;
}

function flattenAuditValue(value: unknown, path: string, fields: Map<string, FlattenedAuditValue>) {
  // A NULL snapshot represents the absent side of an ADD or DELETE audit row.
  if (value === null && !path) return;

  if (Array.isArray(value)) {
    if (value.length === 0) {
      if (path) fields.set(path, { display: "[]", comparison: "array:[]" });
      return;
    }
    value.forEach((item, index) => flattenAuditValue(item, `${path}[${index}]`, fields));
    return;
  }

  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      if (path) fields.set(path, { display: "{}", comparison: "object:{}" });
      return;
    }
    for (const [key, child] of entries) {
      flattenAuditValue(child, path ? `${path}.${key}` : key, fields);
    }
    return;
  }

  const serialized = JSON.stringify(value) ?? String(value);
  const type = value === null ? "null" : typeof value;
  fields.set(path || "value", { display: serialized, comparison: `${type}:${serialized}` });
}

export function diffAuditValues(beforeValue: unknown, afterValue: unknown): AuditChange[] {
  const before = new Map<string, FlattenedAuditValue>();
  const after = new Map<string, FlattenedAuditValue>();
  flattenAuditValue(beforeValue, "", before);
  flattenAuditValue(afterValue, "", after);

  const fields = [...new Set([...before.keys(), ...after.keys()])].sort();
  return fields.flatMap((field) => {
    const beforeValue = before.get(field);
    const afterValue = after.get(field);
    if (beforeValue && afterValue && beforeValue.comparison === afterValue.comparison) return [];
    return [{
      field,
      before: beforeValue?.display ?? "—",
      after: afterValue?.display ?? "—",
    }];
  });
}
