import { mapBusinessDatabaseError } from "@/lib/sprint2-api";

export function mapSalesDetailDatabaseError(
  error: { code?: string; message?: string },
  operation: string,
) {
  if (error.code === "P2010") {
    return { status: 409, error: "This change would leave the sale total below recorded payments or incomplete." };
  }
  if (error.code === "P2001") {
    return { status: 400, error: "Enter a quantity for this tracked product." };
  }
  if (error.code === "P2002") {
    return { status: 409, error: "There is insufficient stock for this sale quantity." };
  }
  if (error.code === "55P03" || error.code === "40P01") {
    return { status: 409, error: "Stock is being updated. Try saving the sale detail again." };
  }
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
