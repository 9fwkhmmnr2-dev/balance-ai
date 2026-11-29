"use client";

import { useEffect, useState } from "react";
import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import FinancialGoalsView from "../../components/financial-goals-view";
import { OperationsContent } from "../../components/operations-view";
import "../../components/financial-goals.css";
import "../operaciones/operaciones.css";
import "./planificacion.css";

type PlanningTab = "goals" | "simulator" | "copilot";

function PlanningContent() {
  const [activeTab, setActiveTab] = useState<PlanningTab>("goals");

  useEffect(() => {
    const section = new URLSearchParams(window.location.search).get("section");
    if (section === "acciones" || section === "simulador") setActiveTab("simulator");
    if (section === "vera" || section === "copiloto") setActiveTab("copilot");
  }, []);

  return (
    <div className="planning-page">
      <MobileMenu />
      <header className="planning-nav">
        <a href="/" className="planning-brand">FINANCE<span>.</span>TRACK</a>
        <nav aria-label="Navegación principal">
          <a href="/">Inicio</a>
          <a href="/movimientos">Movimientos</a>
          <a href="/cuentas">Mis cuentas</a>
          <a href="/planificacion" aria-current="page">Planificación</a>
          <a href="/vera">VERA</a>
          <a href="/perfil">Perfil</a>
        </nav>
      </header>

      <main className="planning-main">
        <header className="planning-heading">
          <p className="planning-eyebrow">FINANCE.TRACK</p>
          <h1>Planificación</h1>
          <p>Definí tus objetivos, probá decisiones y analizá alternativas antes de actuar.</p>
        </header>

        <div className="planning-tabs" role="tablist" aria-label="Secciones de planificación">
          <button type="button" role="tab" id="planning-tab-goals" aria-controls="planning-panel-goals" aria-selected={activeTab === "goals"} className={activeTab === "goals" ? "active" : ""} onClick={() => setActiveTab("goals")}>
            Objetivos <span>Metas y progreso</span>
          </button>
          <button type="button" role="tab" id="planning-tab-simulator" aria-controls="planning-panel-simulator" aria-selected={activeTab === "simulator"} className={activeTab === "simulator" ? "active" : ""} onClick={() => setActiveTab("simulator")}>
            Simulador <span>Operaciones y escenarios</span>
          </button>
          <button type="button" role="tab" id="planning-tab-copilot" aria-controls="planning-panel-copilot" aria-selected={activeTab === "copilot"} className={activeTab === "copilot" ? "active" : ""} onClick={() => setActiveTab("copilot")}>
            VERA GOLD <span>Copiloto financiero</span>
          </button>
        </div>

        <section id="planning-panel-goals" className="planning-panel" role="tabpanel" aria-labelledby="planning-tab-goals" hidden={activeTab !== "goals"}>
          <FinancialGoalsView embedded />
        </section>
        <section id="planning-panel-simulator" className="planning-panel" role="tabpanel" aria-labelledby={activeTab === "copilot" ? "planning-tab-copilot" : "planning-tab-simulator"} hidden={activeTab === "goals"}>
          <OperationsContent embedded section={activeTab === "copilot" ? "copilot" : "simulator"} />
        </section>

        <p className="planning-future-note">El simulador trabaja con escenarios hipotéticos y no modifica tus cuentas. VERA GOLD analiza y recomienda; toda operación real requiere tu aprobación explícita.</p>
      </main>
    </div>
  );
}

export default function PlanningPage() {
  return <AuthGuard><OnboardingGate><PlanningContent /></OnboardingGate></AuthGuard>;
}
