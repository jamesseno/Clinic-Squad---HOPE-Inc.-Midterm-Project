import { NextResponse } from "next/server";
import { jobCodePattern, loadJobOptions } from "@/lib/job-filters";
import { dashboardTypes, defaultViewRights, managementSections, type DashboardType, type ManagementRole, type ManagementSection } from "@/lib/management";
import { getSprint2ApiContext, type Sprint2ApiContext } from "@/lib/sprint2-api";

const headers = { "Cache-Control": "no-store" };
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });
const fail = (message: string, status: number) => reply({ error: message }, status);
const owned = <T extends object>(value: T, key: string): key is Extract<keyof T, string> => Object.hasOwn(value, key);
const object = (body: unknown): Record<string, unknown> | null =>
  body !== null && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
const codePattern = /^[A-Z0-9_-]{1,6}$/;
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const text = (value: unknown, limit: number) =>
  typeof value === "string" && value.trim().length <= limit ? value.trim() : null;
const amount = (value: unknown, minimum: number, maximum: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum &&
  Math.abs(Math.round(value * 100) - value * 100) < 1e-5;
const literal = (value: string) => value.replace(/[\\%_]/g, "\\$&");

function databaseError(error: { code?: string; message?: string }) {
  if (error.code === "42501" && error.message?.startsWith("permission denied for ")) {
    console.error("Workspace database object access denied:", error.message);
    return fail("Workspace data could not load. Contact your workspace administrator if this continues.", 503);
  }
  if (error.code === "42501") return fail(error.message ?? "You do not have access.", 403);
  if (error.code === "PGRST103") return fail("This page no longer has records.",416);
  if (error.code === "P0002") return fail(error.message ?? "Record not found.", 404);
  if (error.code === "40001" || error.code === "23505") return fail("The record changed or already exists. Refresh and try again.", 409);
  if (["22023", "22P02", "22007", "22008", "23514", "23502", "23503"].includes(error.code ?? "")) {
    return fail(error.code === "22023" ? error.message ?? "Check the entered values." : "Check the values or the linked record.", 400);
  }
  console.error("Workspace management database request failed:", error.code);
  return fail("Could not complete the workspace request.", 503);
}

async function roleDefaults(context: Sprint2ApiContext, role: ManagementRole) {
  const { data, error } = await context.admin.from("role_permission")
    .select("rights_catalog!inner(right_code,is_active),app_role!inner(role_code)")
    .eq("app_role.role_code", role).eq("rights_catalog.is_active", true);
  if (error) throw error;
  return data.map((row) => row.rights_catalog as unknown as { right_code: string }).map((row) => row.right_code);
}

async function authorize(context: Sprint2ApiContext, requestedRole?: string | null) {
  const actorRole = context.access.roleCode;
  const role = actorRole === "superadmin" && (requestedRole === "user" || requestedRole === "admin") ? requestedRole : actorRole;
  const rights = new Set<string>(role === actorRole ? context.access.rights : await roleDefaults(context, role));
  const { data, error } = await context.admin.from("workspace_module_setting").select("module_key,enabled");
  if (error) throw error;
  const settings = Object.fromEntries(data.map(row => [row.module_key, Boolean(row.enabled)]));
  const can = (right: string) => role === "superadmin" || rights.has(right) ||
    (role === "admin" && (right.endsWith("_dashboard") || ["view_dashboard","edit_dashboard","view_product","view_price",
      "add_product","edit_product","delete_product","add_price","edit_price","delete_price","view_sale_detail"].includes(right)));
  const dashboards = (Object.keys(dashboardTypes) as DashboardType[]).filter(key => {
    const def = dashboardTypes[key];
    return can(def.view) || can(def.edit);
  }).map(key => ({ key, name: dashboardTypes[key].name, canEdit: can(dashboardTypes[key].edit) && role === actorRole }));
  const catalogList = ["view_product","view_price","add_product","edit_product","delete_product","edit_price"].some(can);
  const productHistory = can("view_product_history");
  const archiveHistory = can("view_archive_history") || (role === "admin" && can("delete_product"));
  const sectionRights: Record<ManagementSection, boolean> = {
    dashboards: dashboards.length > 0,
    catalog: catalogList || productHistory || archiveHistory,
    pricing: ["view_price","add_price","edit_price","delete_price"].some(can),
    orders: can("view_sale_detail"),
    users: role !== "user",
    audit: role === "superadmin",
    settings: role === "superadmin",
  };
  const sections = (Object.keys(managementSections) as ManagementSection[])
    .filter(key => sectionRights[key] && (role === "superadmin" || settings[key] !== false));
  return { actorRole, role, sections, dashboards, settings, can, catalogList, productHistory, archiveHistory };
}

export async function GET(request: Request) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  const params = new URL(request.url).searchParams;
  const section = params.get("section") ?? "dashboards";
  if (!owned(managementSections, section)) return fail("Choose a workspace module.", 400);
  const department = params.get("department") || null;
  const job = params.get("job") || null;
  const query = (params.get("q") ?? "").trim();
  const size = Number(params.get("size") ?? "10");
  const page = Number(params.get("page") ?? "1");
  if (query.length > 100 || (department && !/^[A-Z0-9_-]{1,3}$/i.test(department)) ||
    (job && !jobCodePattern.test(job)) ||
    ![10,25,50].includes(size) || !Number.isSafeInteger(page) || page < 1 || page > Math.floor(2147483647 / size)) {
    return fail("Check the search, department, and page filters.", 400);
  }
  const offset = (page - 1) * size;

  try {
    const auth = await authorize(context, params.get("preview"));
    const { role, actorRole, sections, can, dashboards, settings } = auth;
    if (!sections.includes(section)) return reply({ actorRole, role, sections, error: "You do not have access to this module." }, 403);
    const status = params.get("status");
    const permissions = {
      add: role === actorRole && can("add_product"),
      edit: role === actorRole && can("edit_product"),
      archive: role === actorRole && can("delete_product"),
      restore: role === actorRole && role === "superadmin",
      prices: role === actorRole && can("edit_price"),
      paymentBalances: role === actorRole && can("view_payment"),
      catalogList: auth.catalogList,
      productHistory: auth.productHistory,
      archiveHistory: auth.archiveHistory,
    };
    if (section === "catalog") {
      const allowed = status === "deleted" ? permissions.productHistory
        : status === "archived-only" ? permissions.archiveHistory : permissions.catalogList;
      if (!allowed) {
        return reply({ actorRole, role, sections, permissions, error: "You do not have access to this product list." }, 403);
      }
    }
    const dashboard = section === "dashboards" ? params.get("dashboard") || dashboards[0]?.key : undefined;
    const supportsJobFilter = section === "orders" || dashboard === "sales";
    if (job && !supportsJobFilter) return fail("Job filtering is available for orders and the Sales dashboard.", 400);
    const [departmentOptions, jobOptions] = await Promise.all([
      context.admin.from("department").select("deptcode,deptname").eq("is_deleted", false).order("deptname"),
      supportsJobFilter ? loadJobOptions(context.admin, true) : Promise.resolve({ jobs: [], error: null }),
    ]);
    if (departmentOptions.error) return databaseError(departmentOptions.error);
    if (jobOptions.error) return databaseError(jobOptions.error);
    const common = { actorRole, role, sections, permissions,
      departments: departmentOptions.data.map(row => ({ code: row.deptcode, name: row.deptname })),
      jobs: jobOptions.jobs };

    if (section === "dashboards") {
      if (!dashboard || !owned(dashboardTypes, dashboard) || !dashboards.some(row => row.key === dashboard)) {
        return fail("You do not have access to this dashboard.", 403);
      }
      const [layout, metrics] = await Promise.all([
        context.admin.from("dashboard_layout").select("dashboard,title,widgets,revision").eq("dashboard", dashboard).single(),
        context.admin.rpc("management_dashboard_metrics", {
          p_department: department,
          p_catalog: dashboard === "inventory" || (dashboard === "overview" && sections.includes("catalog") && permissions.catalogList),
          p_sales: dashboard === "sales" || (dashboard === "overview" && sections.includes("orders")),
          ...(job ? { p_job: job } : {}),
        }),
      ]);
      if (layout.error || metrics.error) return databaseError(layout.error ?? metrics.error!);
      const quickEdit = dashboard !== "sales" && permissions.edit && sections.includes("catalog");
      let quickProducts: unknown[] = [];
      if (quickEdit) {
        let products = context.admin.from("management_catalog").select("sku,name,stock").eq("archived",false).order("sku").limit(8);
        if (department) products = products.eq("department_code",department);
        if (query) products = products.ilike("search_key",`%${literal(query)}%`);
        const result = await products;
        if (result.error) return databaseError(result.error);
        quickProducts = result.data;
      }
      return reply({ ...common, dashboards, layout: layout.data, metrics: metrics.data, quickProducts });
    }
    if (section === "settings") {
      const defaults = (await roleDefaults(context, "user")).filter(key => owned(defaultViewRights, key));
      return reply({ ...common, settings, defaults });
    }
    if (section === "users" || section === "audit") return reply(common);

    if (section === "pricing" && params.get("tab") === "quote") {
      const sku = (params.get("sku") ?? "").trim().toUpperCase();
      const quantity = Number(params.get("quantity") ?? "");
      if (!codePattern.test(sku) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999999) {
        return fail("Enter a SKU and a whole quantity between 1 and 999,999.", 400);
      }
      const date = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Manila",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      const [product, rules] = await Promise.all([
        context.admin.from("management_catalog").select("name,base_price,sale_price,tax_rate")
          .eq("sku",sku).eq("archived",false).maybeSingle(),
        context.admin.from("pricing_rule").select("name,discount_percent,ends_on")
          .eq("prodcode",sku).eq("is_active",true).lte("minimum_quantity",quantity).lte("starts_on",date)
          .or(`ends_on.is.null,ends_on.gte.${date}`).order("discount_percent",{ascending:false})
          .order("minimum_quantity",{ascending:false}).order("id").limit(1),
      ]);
      if (product.error || rules.error) return databaseError(product.error ?? rules.error!);
      if (!product.data || product.data.base_price === null) return fail("This product has no current base price.",404);
      const base = Number(product.data.base_price);
      const advertised = product.data.sale_price === null ? base : Math.min(base,Number(product.data.sale_price));
      const winner = rules.data[0];
      const cents = (value:number) => Math.round((value + Number.EPSILON) * 100);
      const unit = cents(advertised * (1 - Number(winner?.discount_percent ?? 0) / 100));
      const net = unit * quantity;
      const tax = Math.round(net * Number(product.data.tax_rate) / 100);
      if (!Number.isSafeInteger(net + tax)) return fail("Use a smaller quantity for this price.",400);
      return reply({product:product.data.name, quantity, rule:winner?.name ?? null,
        unit:unit/100, subtotal:net/100, tax:tax/100, total:(net+tax)/100});
    }

    if (section === "pricing" && params.get("tab") === "rules") {
      let list = context.admin.from("management_pricing_rules")
        .select("id,name,prodcode,minimum_quantity,discount_percent,starts_on,ends_on,is_active", { count: "exact" })
        .order("name").order("id");
      if (department) list = list.eq("department_code", department);
      if (query) list = list.ilike("name", `%${literal(query)}%`);
      const { data, count, error } = await list.range(offset, offset + size - 1);
      if (error) return databaseError(error);
      return reply({ ...common, rows: data, total: count ?? 0 });
    }

    const table = section === "orders" ? "management_orders" : "management_catalog";
    const showPrices = sections.includes("pricing");
    const columns = section === "orders"
      ? "transno,salesdate,custno,custname,empno,department_name,job_name,transaction_total,archived"
      : "sku,name,description,category,unit,department_code,department_name,module_code,stock,archived" +
        (showPrices ? ",base_price,sale_price,tax_rate" : "");
    let list = context.admin.from(table).select(columns, { count: "exact" });
    if (department) list = list.eq("department_code", department);
    if (job) list = list.eq("job_code", job);
    if (query) list = list.ilike("search_key", `%${literal(query)}%`);
    if (section === "catalog" && (status === "deleted" || status === "archived-only")) {
      list = list.eq("archived", true).eq("catalog_archive_only", status === "archived-only");
    } else {
      list = list.eq("archived", section === "catalog" && status === "archived" && role === "superadmin");
    }
    list = section === "orders"
      ? list.order("salesdate", { ascending: false }).order("transno", { ascending: false })
      : list.order("sku");
    const result = await list.range(offset, offset + size - 1);
    if (result.error) return databaseError(result.error);
    const modules = section === "catalog" ? await context.admin.from("module")
      .select("module_code,module_name").eq("is_active", true).neq("module_code", "dashboard_access").order("display_order") : null;
    if (modules?.error) return databaseError(modules.error);
    return reply({ ...common, rows: result.data, total: result.count ?? 0,
      modules: modules?.data?.map(row => ({ code: row.module_code, name: row.module_name })) });
  } catch (error) {
    return databaseError(error as { code?: string; message?: string });
  }
}

export async function POST(request: Request) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  const payload = object(await request.json().catch(() => null));
  if (!payload) return fail("Send valid workspace data.", 400);
  if (payload.preview) return fail("Role preview displays permissions without saving changes.", 403);

  try {
    const auth = await authorize(context);
    const section = typeof payload.section === "string" && owned(managementSections, payload.section) ? payload.section : null;
    if (!section || !auth.sections.includes(section)) return fail("You do not have access to this module.", 403);
    const { session } = context;
    const run = async (name: string, args: Record<string, unknown>, message: string) => {
      const { error } = await session.rpc(name, args);
      return error ? databaseError(error) : reply({ message });
    };

    if (section === "dashboards" && payload.action === "layout") {
      const key = typeof payload.dashboard === "string" && owned(dashboardTypes, payload.dashboard) ? payload.dashboard : null;
      const title = text(payload.title, 80);
      const widgets = payload.widgets;
      if (!key || !auth.can(dashboardTypes[key].edit)) return fail("You cannot edit this dashboard.", 403);
      if (!title || typeof payload.revision !== "number" || !Number.isInteger(payload.revision) ||
          !Array.isArray(widgets) || widgets.length === 0 || !widgets.every(w => (dashboardTypes[key].widgets as readonly unknown[]).includes(w))) {
        return fail("Enter a dashboard title and choose valid widgets.", 400);
      }
      return run("set_dashboard_layout", { p_dashboard: key, p_title: title, p_widgets: widgets, p_revision: payload.revision }, "Dashboard saved.");
    }

    if (section === "catalog" && payload.action === "stock") {
      const sku = text(payload.sku,6)?.toUpperCase();
      if (!sku || !codePattern.test(sku) || !amount(payload.stock,0,9999999999.99)) {
        return fail("Enter a product SKU and a valid stock quantity.",400);
      }
      return run("workspace_update_stock", { p_sku:sku,p_stock:payload.stock }, "Stock updated.");
    }

    if (section === "catalog" && (payload.action === "create" || payload.action === "edit")) {
      const item = object(payload.item);
      if (!item) return fail("Enter product details.", 400);
      const sku = text(item.sku, 6)?.toUpperCase();
      const name = text(item.name, 100);
      const description = text(item.description, 500);
      const category = item.category == null ? item.category : text(item.category, 60);
      const moduleCode = item.module === undefined ? undefined : text(item.module, 40);
      const unit = text(item.unit, 3);
      if (!sku || !codePattern.test(sku) || !name || description === null ||
          (item.category != null && category === null) || (item.module !== undefined && !moduleCode) ||
          !unit || !["ea","pc","mtr","pkg","ltr"].includes(unit) ||
          (item.department != null && (typeof item.department !== "string" || !/^[\w-]{1,3}$/.test(item.department))) ||
          (item.stock !== null && !amount(item.stock, 0, 9999999999.99))) {
        return fail("Check the SKU, product details, unit and stock.", 400);
      }
      if (item.basePrice === null && (item.salePrice != null || (item.taxRate != null && item.taxRate !== 0))) {
        return fail("Enter a base price when setting a sale price or tax rate.", 400);
      }
      if (item.basePrice !== null && (!amount(item.basePrice,0.01,99999999.99) ||
          (item.salePrice !== null && !amount(item.salePrice,0,Number(item.basePrice))) || !amount(item.taxRate,0,100))) {
        return fail("Enter a valid base price, a sale price no higher than the base price, and a tax rate from 0 to 100.", 400);
      }
      const create = payload.action === "create";
      return run("workspace_save_catalog_product", { p_create: create, p_item: {
        sku, name, description, unit,
        ...(category !== undefined ? { category: category || null } : {}),
        ...(moduleCode !== undefined ? { module: moduleCode } : {}),
        ...(item.department !== undefined ? { department: item.department } : {}),
        stock: item.stock, basePrice: item.basePrice, salePrice: item.salePrice, taxRate: item.taxRate, archived: item.archived === true,
      } },
      create ? "Product added." : "Product saved.");
    }

    if ((section === "catalog" && (payload.action === "archive" || payload.action === "archiveProduct" || payload.action === "restore")) ||
        (section === "pricing" && payload.action === "prices")) {
      const codes = payload.skus;
      if (!Array.isArray(codes) || codes.length < 1 || codes.length > 50 ||
          !codes.every(code => typeof code === "string" && codePattern.test(code))) return fail("Select up to 50 products.", 400);
      if (section === "catalog") {
        const restore = payload.action === "restore";
        const subject = codes.length === 1 ? "Product" : `${codes.length} products`;
        if (payload.action === "archiveProduct") {
          return run("workspace_set_product_disposition", { p_codes: codes, p_disposition: "archive" }, `${subject} archived.`);
        }
        return run("workspace_archive_products", { p_codes: codes, p_restore: restore },
          `${subject} ${restore ? "restored" : "deleted"}.`);
      }
      if (!amount(payload.base,0.01,99999999.99) || (payload.sale !== null && !amount(payload.sale,0,Number(payload.base))) ||
          !amount(payload.tax,0,100)) return fail("Enter valid base, sale and tax amounts.", 400);
      return run("workspace_set_prices", { p_codes: codes, p_base: payload.base, p_sale: payload.sale, p_tax: payload.tax }, "Prices updated.");
    }

    if (section === "pricing" && (payload.action === "rule" || payload.action === "deleteRule")) {
      const id = payload.id ?? null;
      if (id !== null && (typeof id !== "string" || !idPattern.test(id))) return fail("Choose a valid rule.", 400);
      if (payload.action === "deleteRule" && id) return run("workspace_write_pricing_rule", { p_id: id, p_rule: null }, "Pricing rule deleted.");
      const rule = object(payload.rule);
      const name = text(rule?.name, 80);
      const sku = text(rule?.sku, 6)?.toUpperCase();
      if (!rule || !name || !sku || !codePattern.test(sku) || typeof rule.minimumQuantity !== "number" ||
          !Number.isInteger(rule.minimumQuantity) || !amount(rule.minimumQuantity,1,999999) || !amount(rule.discountPercent,0,100) ||
          typeof rule.startsOn !== "string" || !datePattern.test(rule.startsOn) ||
          (rule.endsOn !== null && (typeof rule.endsOn !== "string" || !datePattern.test(rule.endsOn) || rule.endsOn < rule.startsOn))) {
        return fail("Check the pricing rule, quantities and dates.", 400);
      }
      return run("workspace_write_pricing_rule", { p_id: id, p_rule: { name, sku, minimumQuantity: rule.minimumQuantity,
        discountPercent: rule.discountPercent, startsOn: rule.startsOn, endsOn: rule.endsOn, enabled: rule.enabled === true } }, "Pricing rule saved.");
    }

    if (section === "settings" && payload.action === "settings") {
      const settings = object(payload.settings);
      const defaults = payload.defaults;
      if (!settings || !Object.entries(settings).every(([key,value]) => ["dashboards","catalog","pricing","orders"].includes(key) && typeof value === "boolean") ||
        !Array.isArray(defaults) || !defaults.every(key => typeof key === "string" && owned(defaultViewRights, key))) {
        return fail("Check the module and default permission selections.", 400);
      }
      return run("workspace_save_module_settings", { p_settings: settings, p_defaults: defaults }, "Workspace settings saved.");
    }
    return fail("Choose a valid workspace action.", 400);
  } catch (error) {
    return databaseError(error as { code?: string; message?: string });
  }
}
