export const dashboardTypes = {
  overview: { name: "Dashboard Overview", view: "view_dashboard", edit: "edit_dashboard", widgets: ["products", "stock", "revenue", "orders", "openOrders", "reorder"] },
  inventory: { name: "Inventory Dashboard", view: "view_inventory_dashboard", edit: "edit_inventory_dashboard", widgets: ["products", "stock", "reorder"] },
  sales: { name: "Sales Dashboard", view: "view_sales_dashboard", edit: "edit_sales_dashboard", widgets: ["revenue", "orders", "openOrders"] },
} as const;

export const widgetNames = {
  products: "Active products",
  stock: "Units in stock",
  revenue: "Revenue this month",
  orders: "Transactions this month",
  openOrders: "Unpaid transactions",
  reorder: "Products at reorder level",
} as const;

export const managementSections = {
  dashboards: "Dashboard Overview",
  catalog: "Product Catalog & Inventory",
  pricing: "Product pricing",
  orders: "Sales & Orders",
  users: "User & Role Management",
  audit: "System Audit & Activity Logs",
  settings: "System Settings",
} as const;

export const defaultViewRights = {
  view_dashboard: "View Overview dashboard",
  view_inventory_dashboard: "View Inventory dashboard",
  view_sales_dashboard: "View Sales dashboard",
  view_product: "View product catalog",
  view_price: "View pricing and promotions",
} as const;

export type ManagementSection = keyof typeof managementSections;
export type DashboardType = keyof typeof dashboardTypes;
export type Widget = keyof typeof widgetNames;
export type ManagementRole = "user" | "admin" | "superadmin";
export const roleNames: Record<ManagementRole, string> = { user: "User", admin: "Admin", superadmin: "Superadmin" };
export type DepartmentOption = { code: string; name: string };
export type ManagementRow = Record<string, string | number | boolean | null>;

export interface ManagementResponse {
  actorRole: ManagementRole;
  role: ManagementRole;
  sections: ManagementSection[];
  departments: DepartmentOption[];
  jobs?: DepartmentOption[];
  modules?: { code: string; name: string }[];
  rows?: ManagementRow[];
  total?: number;
  permissions?: {
    add: boolean;
    edit: boolean;
    archive: boolean;
    restore: boolean;
    prices: boolean;
    paymentBalances?: boolean;
    catalogList: boolean;
    productHistory: boolean;
    archiveHistory: boolean;
  };
  dashboards?: { key: DashboardType; name: string; canEdit: boolean }[];
  layout?: { dashboard: DashboardType; title: string; widgets: Widget[]; revision: number };
  metrics?: Partial<Record<Widget, number>>;
  quickProducts?: ManagementRow[];
  settings?: Record<string, boolean>;
  defaults?: string[];
  error?: string;
}
