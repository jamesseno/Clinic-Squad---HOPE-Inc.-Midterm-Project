import type { DepartmentRow, DepartmentStore } from "./logic";
import type { createClient } from "@/lib/supabase/server";

type SessionClient = Awaited<ReturnType<typeof createClient>>;

export function departmentStore(client: SessionClient): DepartmentStore {
  const writeFields = "deptcode, deptname, is_deleted";
  const result = <T>(data: unknown, error: { code?: string; message?: string } | null) => ({
    data: data as T | null,
    error: error ? { code: error.code, message: error.message } : null,
  });

  return {
    async list(status, includeAdminMetadata) {
      if (includeAdminMetadata) {
        let query = client.from("department").select("deptcode, deptname, is_deleted, stamp").order("deptcode", { ascending: true });
        if (status === "active") query = query.eq("is_deleted", false);
        if (status === "inactive") query = query.eq("is_deleted", true);
        const { data, error } = await query.limit(500);
        return result<DepartmentRow[]>(data, error);
      }

      let query = client.from("department").select("deptcode, deptname, is_deleted").order("deptcode", { ascending: true });
      if (status === "active") query = query.eq("is_deleted", false);
      if (status === "inactive") query = query.eq("is_deleted", true);
      const { data, error } = await query.limit(500);
      return result<DepartmentRow[]>(data, error);
    },
    async insert(input) {
      const { data, error } = await client.from("department").insert(input).select(writeFields).single();
      return result<DepartmentRow>(data, error);
    },
    async find(deptcode) {
      const { data, error } = await client
        .from("department")
        .select(writeFields)
        .eq("deptcode", deptcode)
        .maybeSingle();
      return result<DepartmentRow>(data, error);
    },
    async updateName(deptcode, deptname) {
      const { data, error } = await client
        .from("department")
        .update({ deptname })
        .eq("deptcode", deptcode)
        .eq("is_deleted", false)
        .select(writeFields)
        .maybeSingle();
      return result<DepartmentRow>(data, error);
    },
    async setDeleted(deptcode, isDeleted) {
      const { data, error } = await client
        .from("department")
        .update({ is_deleted: isDeleted })
        .eq("deptcode", deptcode)
        .eq("is_deleted", !isDeleted)
        .select(writeFields)
        .maybeSingle();
      return result<DepartmentRow>(data, error);
    },
  };
}
