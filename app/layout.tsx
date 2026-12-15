
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import NotificationPush from "../components/notification-push";
import { RecurringRulesProvider } from "../components/recurring-rules-provider";

export const metadata: Metadata = {
  title: "FINANCETRACK — Finanzas personales",
  description: "Entendé tu dinero.",
  manifest: "/manifest.webmanifest",
  themeColor: "#09090B",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "FINANCE.TRACK" },
  icons: { icon: "/finance-track-logo.svg", apple: "/finance-track-logo.svg" }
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
