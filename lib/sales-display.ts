export function formatSaleTotal(total: number | null): string {
  return total === null ? "Incomplete" : `$${total.toFixed(2)}`;
}
