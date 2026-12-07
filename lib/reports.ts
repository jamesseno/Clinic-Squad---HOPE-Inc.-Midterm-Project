export type ReportRight =
  | "top_customers"
  | "top_products"
  | "top_sales"
  | "product_master_list"
  | "active_employees"
  | "all_employees"
  | "employee_job_history";

interface ReportDefinition {
  id: ReportRight;
  name: string;
  filter: "ranking" | "asOf" | "employee";
  columns: readonly (readonly [field: string, label: string])[];
}

const employeeColumns = [
  ["empno", "Employee no."], ["lastname", "Last name"], ["firstname", "First name"],
  ["hiredate", "Hire date"], ["sepdate", "Separation date"],
  ["jobdesc", "Job"], ["deptname", "Department"],
] as const;

export const reports: readonly ReportDefinition[] = [
  {
    id: "top_customers", name: "Top Customers", filter: "ranking",
    columns: [["rank", "Rank"], ["custno", "Customer no."], ["custname", "Customer"], ["total_sales", "Net sales"]],
  },
  {
    id: "top_products", name: "Top Products", filter: "ranking",
    columns: [["rank", "Rank"], ["prodcode", "Product code"], ["description", "Product"], ["total_qty", "Quantity"], ["total_amount", "Net sales"]],
  },
  {
    id: "top_sales", name: "Top Sales", filter: "ranking",
    columns: [["rank", "Rank"], ["transno", "Transaction no."], ["salesdate", "Sale date"], ["custno", "Customer no."], ["empno", "Employee no."], ["total_amount", "Net sales"]],
  },
  {
    id: "product_master_list", name: "Product Master List", filter: "asOf",
    columns: [["prodcode", "Product code"], ["description", "Product"], ["unit", "Unit"], ["effdate", "Price effective date"], ["unitprice", "Unit price"]],
  },
  { id: "active_employees", name: "Active Employees", filter: "asOf", columns: employeeColumns },
  { id: "all_employees", name: "All Employees", filter: "asOf", columns: [...employeeColumns, ["is_deleted", "Record status"]] },
  {
    id: "employee_job_history", name: "Employee Job History", filter: "employee",
    columns: [["empno", "Employee no."], ["lastname", "Last name"], ["firstname", "First name"], ["jobdesc", "Job"], ["deptname", "Department"], ["effdate", "Effective date"], ["salary", "Salary"], ["is_deleted", "Record status"]],
  },
];

export type ReportRow = Record<string, string | number | boolean | null>;
