import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import NotificationPush from "../components/notification-push";
import { RecurringRulesProvider } from "../components/recurring-rules-provider";

export const metadata: Metadata = {
  title: "FINANCE.TRACK — Finanzas personales",
  description: "Entendé tu dinero.",
  manifest: "/manifest.webmanifest",
  themeColor: "#09090B",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "FINANCE.TRACK" },
  icons: {
    icon: [{ url: "/finance-track-logo.svg", type: "image/svg+xml", sizes: "any" }],
    apple: [{ url: "/finance-track-logo.svg", type: "image/svg+xml" }]
  }
};

export default function RootLayout({
  children
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="es">
      <body><RecurringRulesProvider>{children}<NotificationPush /></RecurringRulesProvider></body>
    </html>
  );
}
