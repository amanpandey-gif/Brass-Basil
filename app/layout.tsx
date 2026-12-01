import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "Basil & Brass Headcount",
  description: "Upload a guest list, get a reliable headcount and dietary summary.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
