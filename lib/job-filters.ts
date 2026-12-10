import { collectPages } from "@/lib/collect-pages";
import type { createAdminClient } from "@/lib/supabase/admin";

export const jobCodePattern = /^[\w-]{1,4}$/;

export async function loadJobOptions(admin: ReturnType<typeof createAdminClient>, includeArchived = false) {
  let query = admin.from("job").select("jobcode,jobdesc").order("jobdesc").order("jobcode");
  if (!includeArchived) query = query.eq("is_deleted", false);
  const { data, error } = await collectPages((start, end) => query.range(start, end));
  return { jobs: (data ?? []).map(row => ({ code: row.jobcode, name: row.jobdesc || row.jobcode })), error };
}
