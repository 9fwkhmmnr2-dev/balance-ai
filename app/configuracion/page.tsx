import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import LogoutButton from "../../components/logout-button";
import LegalConsentSettings from "../../components/legal-consent-settings";
import FinanceAlgorithmPanel from "../../components/finance-algorithm-panel";
import NotificationPreferences from "../../components/notification-preferences";
import AccountSetupReminder from "../../components/account-setup-reminder";

export default function SettingsPage() {
  return (
    <AuthGuard>
      <OnboardingGate>
        <div className="dashboard">
          <MobileMenu />
          <main className="main-content" style={{maxWidth:900,margin:"0 auto",width:"100%"}}>
            <AccountSetupReminder />
            <header style={{marginBottom:24}}>
              <p style={{fontSize:11,fontWeight:700,letterSpacing:1.5,color:"#8d78b4"}}>FINANCE.TRACK</p>
              <h1 style={{fontSize:30,marginTop:6,color:"#C8A96B"}}>Configuración</h1>
              <p style={{marginTop:8,color:"#AAA7B0"}}>Administrá tu cuenta, sesión y condiciones de uso.</p>
            </header>
            <section className="card" style={{marginBottom:20}}>
              <h2 className="section-title" style={{color:"#C8A96B"}}>Cuenta</h2>
              <p className="card-note" style={{marginBottom:14}}>Cerrá tu sesión de FINANCE.TRACK desde acá.</p>
              <LogoutButton />
            </section>
            <section className="card" style={{marginBottom:20}}>
              <h2 className="section-title" style={{color:"#C8A96B"}}>FINANCE: ALGORITMO</h2>
              <p className="card-note" style={{marginBottom:14}}>Motor interno de análisis y coordinación. Consultá su funcionamiento y las señales calculadas con tus datos autorizados.</p>
              <FinanceAlgorithmPanel />
            </section>
            <section className="card" style={{marginBottom:20}}>
              <h2 className="section-title" style={{color:"#C8A96B"}}>Notificaciones y comunicación</h2>
              <p className="card-note" style={{marginBottom:14}}>Elegí qué módulos pueden avisarte y por qué canales querés recibir novedades.</p>
              <NotificationPreferences />
            </section>
            <LegalConsentSettings />
          </main>
        </div>
      </OnboardingGate>
    </AuthGuard>
  );
}
