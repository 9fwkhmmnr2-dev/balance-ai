import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import CurrencyQuotesView from "../../components/currency-quotes-view";

export default function CurrencyQuotesPage() {
  return (
    <AuthGuard>
      <OnboardingGate>
        <div className="dashboard">
          <MobileMenu />
          <main className="main-content">
            <CurrencyQuotesView />
          </main>
        </div>
      </OnboardingGate>
    </AuthGuard>
  );
}
