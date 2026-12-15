import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import PlanAhorro from "../../components/plan-ahorro";
import CanastaGuidedTour from "../../components/canasta-guided-tour";

export default function PlanAhorroPage() {
  return (
    <AuthGuard>
      <OnboardingGate>
        <div className="dashboard">
          <MobileMenu />
          <main className="main-content">
            <PlanAhorro />
            <CanastaGuidedTour />
          </main>
        </div>
      </OnboardingGate>
    </AuthGuard>
  );
}
