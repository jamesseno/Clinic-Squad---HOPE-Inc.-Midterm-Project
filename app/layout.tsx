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
      <body data-theme="light">
        <ThemeAppearance />
        {children}
      </body>
    </html>
  );
}
