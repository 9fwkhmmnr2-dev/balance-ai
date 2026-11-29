import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import IntelligentComparator from "../../components/intelligent-comparator";

export default function IntelligentComparatorPage() {
  return (
    <AuthGuard>
      <OnboardingGate>
        <div className="dashboard">
          <MobileMenu />
          <main className="main-content">
            <IntelligentComparator />
          </main>
        </div>
      </OnboardingGate>
    </AuthGuard>
  );
}
