const iconPaths: Readonly<Record<string, string>> = {
  overview: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  operations: "M4 6h4m4 0h8M4 12h10m4 0h2M4 18h2m4 0h10M10 4v4m6 2v4m-8 2v4",
  customer: "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5zM3 8h4m-4 8h4 M15 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM9 16a4 4 0 0 1 8 0",
  product: "m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3ZM4 7.5l8 4.5 8-4.5M12 12v9M8 5.25l8 4.5",
  sales: "M3 4h2l2.5 11H18l3-8H6M10 20a1 1 0 1 1-2 0 1 1 0 1 1 2 0Zm8 0a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z",
  reports: "M4 4v16h16M8 16v-3m5 3V9m5 7V5",
  human_resources: "M14 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM5 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M18 5a3 3 0 0 1 0 6m1 3a4 4 0 0 1 2 4v2",
  employees: "M4 6h16v13H4zM9 6V4h6v2m-2 5h4m-4 4h4M8.5 12a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm-2 4a2 2 0 0 1 4 0",
  jobs: "M3 8h18v12H3zM8 8V5h8v3M3 13c5 3 13 3 18 0m-9 1v3",
  departments: "M9 3h6v5H9zM3 16h6v5H3zm12 0h6v5h-6zM12 8v4m-6 4v-4h12v4",
  audit: "M12 7v5l3 2M3 9a9 9 0 1 1 1 9M3 4v5h5",
  settings: "M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4",
  users: "M14 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM5 20v-2a4 4 0 0 1 4-4h3m6 0v6m-3-3h6",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "M6 6l12 12M18 6 6 18",
  search: "M15.5 15.5 21 21M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
};

export default function WorkspaceNavIcon({ code, className }: { code: string; className: string }) {
  return (
    <span className={className} aria-hidden="true">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        <path d={Object.hasOwn(iconPaths, code) ? iconPaths[code] : iconPaths.overview} />
      </svg>
    </span>
  );
}
