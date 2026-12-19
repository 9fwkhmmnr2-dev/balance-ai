"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import NavigationIcon, { type NavigationIconName } from "./navigation-icon";

const navigation: Array<{ label: string; href: string; icon: NavigationIconName }> = [
  { label: "Inicio", href: "/", icon: "home" },
  { label: "Movimientos", href: "/movimientos", icon: "receipt" },
  { label: "Mis cuentas", href: "/cuentas", icon: "wallet" },
  { label: "Organizador", href: "/organizador", icon: "activity" },
  { label: "Planificación", href: "/planificacion", icon: "target" },
  { label: "Conversor", href: "/conversor", icon: "exchange" },
  { label: "Canasta", href: "/plan-ahorro", icon: "basket" },
  { label: "FINANCE WRAPPED", href: "/wrapped", icon: "sparkles" },
  { label: "Notificaciones", href: "/notificaciones", icon: "bell" },
  { label: "VERA IA", href: "/vera", icon: "vera" },
  { label: "Perfil y configuración", href: "/perfil", icon: "user" }
];

export default function MobileMenu() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <div className="mobile-menu">
      <div className="mobile-menu-bar">
        <a className="mobile-brand" href="/" aria-label="Fintrack, ir al inicio">FINANCE<span>.</span>TRACK</a>
        <a href="/finance-plus" aria-label="Conocer FinanceTrack Plus" title="FinanceTrack Plus" style={{ marginLeft: 8, width: 28, height: 28, display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "0 0 28px", color: "#d8b66f", fontSize: 18, lineHeight: 1, textDecoration: "none", background: "#111216", border: "1px solid rgba(200,169,107,.72)", borderRadius: 8, boxShadow: "inset 0 0 0 1px rgba(200,169,107,.10)" }}>✦</a>
        <button
          className="mobile-menu-button"
          onClick={() => setOpen(!open)}
          aria-label={open ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={open}
          aria-controls="mobile-navigation"
        >
          <span className="menu-button-icon" aria-hidden="true">{open ? "×" : "≡"}</span>
          <span>{open ? "Cerrar" : "Menú"}</span>
        </button>
      </div>

      {open && (
        <nav className="mobile-menu-panel" id="mobile-navigation" aria-label="Navegación principal">
          {navigation.map((item) => {
            const active = pathname === item.href || (item.href === "/vera" && pathname.startsWith("/vera/")) || (item.href === "/organizador" && pathname.startsWith("/organizador")) || (item.href === "/plan-ahorro" && (pathname.startsWith("/plan-ahorro") || pathname.startsWith("/comparador") || pathname.startsWith("/finance-plus/ahorro")));
            return (
              <a
                key={item.href}
                className={`mobile-nav-item ${active ? "active" : ""}`}
                href={item.href}
                aria-current={pathname === item.href ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                <NavigationIcon name={item.icon} className="nav-item-icon" />
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>
      )}
    </div>
  );
}
