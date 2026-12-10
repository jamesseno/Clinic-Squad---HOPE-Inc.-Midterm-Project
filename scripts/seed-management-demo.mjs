import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url || !["localhost","127.0.0.1","[::1]"].includes(new URL(url).hostname) || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error("Demo accounts may only be seeded into a local Supabase instance.");
}

const admin = createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const fixtureNames = [
  "Ava Reyes","Leo Santos","Mia Torres","Noah Rivera","Ella Cruz","Liam Garcia",
  "Sofia Diaz","Owen Ramos","Isla Flores","Lucas Mendoza","Zoe Campos","Mateo Gonzales",
  "Chloe Bautista","Eli Castro","Luna Navarro","Isaac Aquino","Nora Villanueva","Theo Castillo",
  "Emilia Salazar","Jude Dela Rosa","Cora Lim","Evan Mercado","Amelia Lopez","Miles Perez",
  "Aria David","Daniel Cortez","Maya Villareal","Hugo Francisco","Lea Tan","Adrian Yu",
];

function checked(result) {
  if (result.error) throw result.error;
  return result.data;
}

if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) throw new Error("Configure the local Supabase publishable key.");
const role = checked(await admin.from("app_role").select("role_id").eq("role_code","user").single());
const managerRole = checked(await admin.from("app_role").select("role_id").eq("role_code","admin").single());
const managerEmail = `workspace-seeder-${randomBytes(5).toString("hex")}@example.test`;
const password = randomBytes(24).toString("base64url") + "Aa1!";
const manager = checked(await admin.auth.admin.createUser({email:managerEmail,password,email_confirm:true})).user;
const session = createClient(url,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
try {
  checked(await admin.from("app_user").insert({id:manager.id,email:managerEmail,
    first_name:"Demo",last_name:"Seeder",role_id:managerRole.role_id,account_status:"active"}));
  checked(await session.auth.signInWithPassword({email:managerEmail,password}));

  const employees = checked(await admin.from("employee_current_position")
    .select("empno,deptcode").not("deptcode","is",null).order("empno").limit(30));
  const linked = new Set(checked(await admin.from("app_user").select("empno").not("empno","is",null)).map(row => row.empno));
  const available = employees.filter(record => !linked.has(record.empno));
  for (const [index, name] of fixtureNames.entries()) {
    const [first_name,...family] = name.split(" ");
    const email = `workspace-sample-${index + 1}@example.test`;
    const current = checked(await admin.from("app_user").select("id").eq("email",email).maybeSingle());
    if (current) continue;
    const created = checked(await admin.auth.admin.createUser({
      email, email_confirm:true, password:randomBytes(24).toString("base64url") + "Aa1!",
    })).user;
    const result = await admin.from("app_user").insert({
      id:created.id,email,first_name,last_name:family.join(" "),role_id:role.role_id,
      account_status:index % 7 === 0 ? "pending" : "active",
    });
    if (result.error) {
      await admin.auth.admin.deleteUser(created.id);
      throw result.error;
    }
    const linkedEmployee = available.shift();
    if (linkedEmployee) checked(await session.from("app_user").update({empno:linkedEmployee.empno}).eq("id",created.id));
  }

  const inventory = [
    ["Examination Gloves","Clinic supplies"],["Sterile Gauze","Clinic supplies"],["Elastic Bandage","Clinic supplies"],
    ["Surgical Mask","Clinic supplies"],["Adhesive Dressing","Clinic supplies"],["Irrigation Syringe","Clinic supplies"],
    ["Digital Thermometer","Diagnostic supplies"],["Finger Pulse Oximeter","Diagnostic supplies"],["Stethoscope","Diagnostic supplies"],
    ["Glucometer Strips","Diagnostic supplies"],["Blood Pressure Cuff","Diagnostic supplies"],["Infrared Thermometer","Diagnostic supplies"],
    ["Alcohol Wipes","Sanitation"],["Surface Disinfectant","Sanitation"],["Hand Sanitizer","Sanitation"],
    ["Sanitary Face Shield","Sanitation"],["Waste Bag Roll","Sanitation"],["Dispenser Bottle","Sanitation"],
    ["Patient File Folder","Administration"],["Appointment Card Pack","Administration"],["Thermal Label Roll","Administration"],
    ["Receipt Paper","Administration"],["Clipboard","Administration"],["Visitor Badge Pack","Administration"],
    ["USB Barcode Scanner","Equipment"],["Portable Label Printer","Equipment"],["Digital Platform Scale","Equipment"],
    ["Thermal Receipt Printer","Equipment"],["Tablet Stand","Equipment"],["Conference Webcam","Equipment"],
  ];
  const departments = checked(await admin.from("department").select("deptcode").eq("is_deleted",false).order("deptcode"));
  for (const [index,[name,category]] of inventory.entries()) {
    const sku = `DM${String(index + 1).padStart(4,"0")}`;
    const existing = checked(await admin.from("product").select("prodcode").eq("prodcode",sku).maybeSingle());
    if (!existing) checked(await session.rpc("workspace_save_catalog_product",{p_create:true,p_item:{
      sku,name,category,description:`Sample ${name.toLowerCase()} for workspace demos`,
      department:departments[index % departments.length]?.deptcode ?? null, module:"product",unit:"ea",
      stock:15+index*3,basePrice:12+index*4,salePrice:index % 3 === 0 ? 10+index*4 : null,taxRate:12,archived:false,
    }}));
    const ruleName = `Volume pricing · ${name}`;
    const rule = checked(await admin.from("pricing_rule").select("id").eq("name",ruleName).eq("prodcode",sku).maybeSingle());
    if (!rule) checked(await session.rpc("workspace_write_pricing_rule",{p_id:null,p_rule:{
      name:ruleName,sku,minimumQuantity:[5,10,20,30][index % 4],discountPercent:[5,8,10,12,15][index % 5],
      startsOn:"2025-01-01",endsOn:null,enabled:index % 6 !== 0,
    }}));
  }
  console.log(`Demo workspace prepared with ${fixtureNames.length} User profiles and ${inventory.length} department-assigned products and pricing rules.`);
} finally {
  checked(await admin.auth.admin.deleteUser(manager.id));
}
