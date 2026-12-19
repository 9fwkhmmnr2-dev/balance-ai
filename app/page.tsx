import AuthGuard from "../components/auth-guard";
import LogoutButton from "../components/logout-button";
import OnboardingGate from "../components/onboarding-gate";
import DashboardStats from "../components/dashboard-stats";
import QuickMovement from "../components/quick-movement";
import NavigationIcon, { type NavigationIconName } from "../components/navigation-icon";
import PublicHomeGate from "../components/public-home";

const navigation: Array<{ label: string; href: string; icon: NavigationIconName }> = [{ label: "Inicio", href: "/", icon: "home" }, { label: "Movimientos", href: "/movimientos", icon: "receipt" }, { label: "Mis cuentas", href: "/cuentas", icon: "wallet" }, { label: "Organizador", href: "/organizador", icon: "activity" }, { label: "Objetivos", href: "/objetivos", icon: "target" }, { label: "Conversor", href: "/conversor", icon: "exchange" }, { label: "Notificaciones", href: "/notificaciones", icon: "bell" }, { label: "FINANCE WRAPPED", href: "/wrapped", icon: "sparkles" }, { label: "VERA IA", href: "/vera", icon: "vera" }];

export default function Home() {
  return (
    <PublicHomeGate>
      <AuthGuard>
      <OnboardingGate>
        <div className="dashboard">
          <aside className="sidebar">
            <div className="brand"><LogoutButton />FINANCE<span>.</span>TRACK</div>
            <div className="nav-label">MENÚ PRINCIPAL</div>
            <nav className="nav-list">
              {navigation.map((item) => <a key={item.href} href={item.href} className={`nav-item ${item.href === "/" ? "active" : ""}`}><NavigationIcon name={item.icon} className="nav-item-icon" /><span>{item.label}</span></a>)}
            </nav>
            <div className="nav-label" style={{ marginTop: 28 }}>CUENTA</div>
            <nav className="nav-list"><a className="nav-item" href="/finance-plus"><NavigationIcon name="sparkles" className="nav-item-icon" /><span>Fintrack Plus</span></a><a className="nav-item" href="/perfil"><NavigationIcon name="user" className="nav-item-icon" /><span>Perfil</span></a><a className="nav-item" href="/configuracion"><NavigationIcon name="settings" className="nav-item-icon" /><span>Configuración</span></a></nav>
            <div className="sidebar-footer">Personal Finance Intelligence<br />Version 0.1.0</div>
          </aside>
          <main className="main-content">
            <DashboardStats />
            <footer className="dashboard-footer">FINANCETRACK · Entendé tu dinero</footer>
          </main>
          <QuickMovement showButton />
        </div>
      </OnboardingGate>
      </AuthGuard>
    </PublicHomeGate>
  );
}
