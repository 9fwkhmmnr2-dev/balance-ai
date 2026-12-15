import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import VeraLegalGate from "../../components/vera-legal-gate";
import MobileMenu from "../../components/mobile-menu";
import VeraView from "../../components/vera-view";
import VeraGuidedTour from "../../components/vera-guided-tour";

export default function VeraPage() {
  return (
    <AuthGuard>
      <OnboardingGate>
        <VeraLegalGate>
          <div className="dashboard">
            <MobileMenu />
            <main className="main-content">
              <VeraView />
              <VeraGuidedTour />
            </main>
          </div>
        </VeraLegalGate>
      </OnboardingGate>
    </AuthGuard>
  );
}
