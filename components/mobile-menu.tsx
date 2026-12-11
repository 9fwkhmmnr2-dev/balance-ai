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
  { label: "Calendario", href: "/organizador", icon: "activity" },
  { label: "Novedades", href: "/notificaciones", icon: "bell" },
  { label: "Perfil y configuración", href: "/perfil", icon: "user" }
];

export default function MobileMenu() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <div className="mobile-menu">
      <div className="mobile-menu-bar">
        <a className="mobile-brand" href="/" aria-label="FINANCETRACK, ir al inicio">FINANCE<span>.</span>TRACK</a>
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
      <nav className="ft-bottom-tabs" aria-label="Navegación inferior">
        <a href="/" className={pathname === "/" ? "active" : ""} aria-current={pathname === "/" ? "page" : undefined}><NavigationIcon name="home" /><span>Inicio</span></a>
        <a href="/movimientos" className={pathname.startsWith("/movimientos") ? "active" : ""} aria-current={pathname.startsWith("/movimientos") ? "page" : undefined}><NavigationIcon name="receipt" /><span>Movimientos</span></a>
        <button type="button" className="ft-bottom-add" aria-label="Registrar movimiento" onClick={() => window.dispatchEvent(new Event("finance:open-quick-movement"))}>＋</button>
        <a href="/plan-ahorro" className={pathname.startsWith("/plan-ahorro") ? "active" : ""} aria-current={pathname.startsWith("/plan-ahorro") ? "page" : undefined}><NavigationIcon name="basket" /><span>Mi lista</span></a>
        <button type="button" className={open ? "active" : ""} onClick={() => setOpen(value => !value)} aria-expanded={open}><NavigationIcon name="settings" /><span>Más</span></button>
      </nav>
    </div>
  );
}
