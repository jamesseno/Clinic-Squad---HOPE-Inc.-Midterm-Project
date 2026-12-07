import type { BusinessAccess } from "@/lib/business-access";
import { isManager } from "@/lib/sprint2-api";

export function productView<T extends { is_deleted: boolean; stamp: string | null }>(
  access: BusinessAccess,
  record: T,
) {
  if (isManager(access)) return record;
  const businessFields: Partial<T> = { ...record };
  delete businessFields.is_deleted;
  delete businessFields.stamp;
  return businessFields;
}
