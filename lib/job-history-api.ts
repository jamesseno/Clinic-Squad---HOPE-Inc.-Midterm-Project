import { mapBusinessDatabaseError } from "@/lib/sprint2-api";

export function mapJobHistoryDatabaseError(error: { code?: string; message?: string }, operation: string) {
  if (["PGRST202", "PGRST204", "PGRST205"].includes(error.code ?? "")) {
    return { status: 503, error: "The database is not ready. Apply the required Job History migrations, then try again." };
  }
  if (error.code === "23505") return { status: 409, error: "An active Job History entry already uses that effective date." };
  if (error.code === "55000" || error.code === "P0001") {
    return { status: 409, error: "This Job History entry cannot be changed in its current state." };
  }
  if (error.code === "23503") return { status: 409, error: "A referenced Job History record is unavailable." };
  if (["23514", "22003", "22P02", "22007"].includes(error.code ?? "")) {
    return { status: 400, error: "The submitted Job History values do not meet the data requirements." };
  }
  return mapBusinessDatabaseError(error, operation);
}
