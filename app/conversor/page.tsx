import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import CurrencyConverterView from "../../components/currency-converter-view";
import ConverterGuidedTour from "../../components/converter-guided-tour";

export default function ConverterPage() {
  return (
    <AuthGuard>
      <OnboardingGate>
        <div className="dashboard">
          <MobileMenu />
          <main className="main-content">
            <CurrencyConverterView />
            <ConverterGuidedTour />
          </main>
        </div>
      </OnboardingGate>
    </AuthGuard>
  );
}
