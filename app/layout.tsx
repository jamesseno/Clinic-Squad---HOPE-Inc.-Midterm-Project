import type { Metadata } from "next";
import { ThemeAppearance } from "@/components/ThemeSwitch";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hope, Inc. | One workspace. Better work.",
  description:
    "Bring products, people, sales, and customer relationships together in one clear workspace.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600;700&family=DM+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body data-theme="light">
        <ThemeAppearance />
        {children}
      </body>
    </html>
  );
}
