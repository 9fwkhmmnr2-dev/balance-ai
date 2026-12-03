
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import VeraCopilotLauncher from "../components/vera-copilot-launcher";
import NotificationPush from "../components/notification-push";

export const metadata: Metadata = {
  title: "FINANCETRACK — Finanzas personales",
  description: "Entendé tu dinero."
};

export default function RootLayout({
  children
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="es">
      <body>{children}<VeraCopilotLauncher /><NotificationPush /></body>
    </html>
  );
}
