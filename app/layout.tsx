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
    icon: [
      { url: "/finance-track-icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/finance-track-logo.svg", type: "image/svg+xml", sizes: "any" }
    ],
    apple: [{ url: "/apple-touch-icon.png", type: "image/png", sizes: "180x180" }]
  }
};

export default function RootLayout({
  children
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="es">
      <head><link rel="apple-touch-icon" href="/apple-touch-icon.png" /></head>
      <body><RecurringRulesProvider>{children}<NotificationPush /></RecurringRulesProvider></body>
    </html>
  );
}
