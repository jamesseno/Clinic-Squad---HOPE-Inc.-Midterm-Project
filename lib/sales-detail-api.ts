import { mapBusinessDatabaseError } from "@/lib/sprint2-api";

export function mapSalesDetailDatabaseError(
  error: { code?: string; message?: string },
  operation: string,
) {
  if (error.code === "P0002") {
    return { status: 404, error: "The Sale or Sale Detail no longer exists." };
  }
  if (error.code === "23503") {
    return { status: 400, error: "The selected Sale or Product is no longer active." };
  }
  if (error.code === "23505") {
    return { status: 409, error: "This Product already has a detail row in the Sale." };
  }
  if (error.code === "22023") {
    return { status: 400, error: "The submitted Sale Detail values are invalid." };
  }
  return mapBusinessDatabaseError(error, operation);
}
