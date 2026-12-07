import pdfMake from "pdfmake/build/pdfmake";
import fonts from "pdfmake/build/vfs_fonts";
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import type { AuditChange } from "@/lib/audit-diff";

interface AuditPdfEntry {
  when: string;
  table: string;
  action: string;
  record: string;
  actor: string;
  changes: AuditChange[];
}

pdfMake.addVirtualFileSystem(fonts);

export async function downloadAuditPdf(entries: AuditPdfEntry[], page: number, filters: string) {
  const content: Content[] = [
    { text: "Superadmin Audit Log", style: "title" },
    { text: filters, margin: [0, 0, 0, 4] },
    { text: `Audit page ${page} · ${entries.length} ${entries.length === 1 ? "entry" : "entries"}`, color: "#525566" },
  ];

  for (const entry of entries) {
    content.push({
      stack: [
        { text: `${entry.table} · ${entry.action}`, style: "entryTitle" },
        { text: `${entry.when} · Record ${entry.record}` },
        { text: `Actor ${entry.actor}` },
      ],
      unbreakable: true,
      margin: [0, 14, 0, 5],
    });

    if (entry.changes.length === 0) {
      content.push({ text: "No visible field changes.", color: "#525566" });
      continue;
    }

    content.push({
      layout: "lightHorizontalLines",
      table: {
        headerRows: 1,
        widths: ["24%", "38%", "38%"],
        body: [
          ["Field", "Previous", "Updated"].map((text) => ({ text, bold: true, fillColor: "#f0eef8" })),
          ...entry.changes.map(({ field, before, after }) =>
            [field, before, after].map((text) => ({ text, wordBreak: "break-all" as const })),
          ),
        ],
      },
    });
  }

  const document: TDocumentDefinitions = {
    info: { title: "HOPE Superadmin Audit Log" },
    pageSize: "A4",
    pageMargins: [36, 36, 36, 44],
    defaultStyle: { font: "Roboto", fontSize: 10, color: "#25232d" },
    styles: {
      title: { fontSize: 21, bold: true, margin: [0, 0, 0, 8] },
      entryTitle: { fontSize: 12, bold: true },
    },
    footer: (current, total) => ({
      text: `HOPE Audit Log · PDF page ${current} of ${total}`,
      alignment: "right",
      fontSize: 9,
      color: "#525566",
      margin: [36, 10, 36, 0],
    }),
    content,
  };

  await pdfMake.createPdf(document).download(`hope-audit-page-${page}.pdf`);
}
