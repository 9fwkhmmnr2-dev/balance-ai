import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import OrganizerWorkspace from "../../components/organizer-workspace";
import "./organizador.css";

export default function OrganizerPage() {
  return (
    <AuthGuard>
      <OnboardingGate>
        <div className="organizer-page">
          <MobileMenu />
          <main className="organizer-main">
            <header className="organizer-page-heading">
              <p className="organizer-eyebrow">FINANCE.TRACK / ORGANIZACIÓN</p>
              <h1>Organizador</h1>
              <p>Planificá tus finanzas personales y tu actividad laboral desde un solo espacio.</p>
            </header>
            <OrganizerWorkspace />
          </main>
        </div>
      </OnboardingGate>
    </AuthGuard>
  );
}
