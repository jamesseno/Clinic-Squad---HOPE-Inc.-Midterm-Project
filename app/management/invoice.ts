import pdfMake from "pdfmake/build/pdfmake";
import fonts from "pdfmake/build/vfs_fonts";

pdfMake.addVirtualFileSystem(fonts);
const amount = new Intl.NumberFormat("en-PH", { style:"currency", currency:"USD" });
const money = (value:unknown) => value == null || !Number.isFinite(Number(value)) ? "—" : amount.format(Number(value));

export async function downloadManagementInvoice(data: {
  permissions?: { viewAmounts?: boolean };
  sale?: { transno: string; salesdate: string; custno: string; custname?: string | null };
  lines?: { prodcode: string; proddesc?: string; quantity: string | number | null; unit_price?: string | number | null; line_amount?: string | number | null }[];
  transactionTotal?: number | string | null;
}) {
  if (!data.sale || !data.permissions?.viewAmounts || data.transactionTotal == null) throw new Error("Invoice totals unavailable.");
  const { sale } = data;
  await pdfMake.createPdf({ content:[
    {text:"Sales Invoice",fontSize:24,bold:true,margin:[0,0,0,15]},
    {text:`${sale.transno} · ${sale.salesdate ?? "Date unavailable"}`},
    {text:`Customer: ${sale.custname ?? sale.custno ?? "—"}`,margin:[0,5,0,14]},
    {layout:"lightHorizontalLines", table:{
      headerRows:1,widths:["*","auto","auto","auto"],
      body:[["Product","Quantity","Unit price","Line total"],...(data.lines ?? []).map(line =>
        [line.proddesc ?? line.prodcode,String(line.quantity ?? "—"), money(line.unit_price), money(line.line_amount)])],
    }},
    {text:`Total: ${money(data.transactionTotal)}`,bold:true,alignment:"right",margin:[0,14,0,0]},
  ] }).download(`invoice-${sale.transno}.pdf`);
}
