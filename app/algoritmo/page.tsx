import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import FinanceAlgorithmPanel from "../../components/finance-algorithm-panel";
import "../planificacion/planificacion.css";

export default function FinanceAlgorithmPage() {
  return (
    <AuthGuard>
      <OnboardingGate>
        <div className="planning-page">
          <MobileMenu />
          <header className="planning-nav">
            <a href="/" className="planning-brand">FINANCE<span>.</span>TRACK</a>
            <nav aria-label="Navegación principal">
              <a href="/">Inicio</a>
              <a href="/planificacion">Planificación</a>
              <a href="/algoritmo" aria-current="page">Algoritmo</a>
              <a href="/vera">VERA</a>
              <a href="/perfil">Perfil</a>
            </nav>
          </header>
          <main className="planning-main">
            <FinanceAlgorithmPanel />
          </main>
        </div>
      </OnboardingGate>
    </AuthGuard>
  );
}
