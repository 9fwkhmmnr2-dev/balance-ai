import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import FinanceAlgorithmPanel from "../../components/finance-algorithm-panel";

export default function FinanceAlgorithmPage() {
  return (
    <AuthGuard>
      <OnboardingGate>
        <div className="dashboard">
          <MobileMenu />
          <main className="main-content" style={{ padding: "28px 20px" }}>
            <FinanceAlgorithmPanel />
          </main>
        </div>
      </OnboardingGate>
    </AuthGuard>
  );
}
