"use client";

export function OperationsContent({ embedded = false }: { embedded?: boolean }) {
  return (
    <div className={`operations-page ${embedded ? "operations-embedded" : ""}`}>
      <main className="operations-main">
        <div className="operations-heading">
          <div>
            <p className="operations-eyebrow">VERA GOLD · CENTRO DE OPERACIONES</p>
            <h1>Operaciones inteligentes</h1>
            <p>Convertí tus objetivos y tu planificación de ahorro en análisis, recomendaciones y seguimientos con VERA GOLD.</p>
          </div>
        </div>

        <section className="operations-list-section">
          <div className="operations-section-heading">
            <div>
              <p className="operations-eyebrow">COPILOTO FINANCIERO</p>
              <h2>Trabajá con VERA GOLD</h2>
            </div>
          </div>
          <div className="operations-cards">
            <article className="operation-card">
              <div className="operation-card-top">
                <div className="operation-card-title">
                  <span className="operation-card-icon" aria-hidden="true">✦</span>
                  <div><span className="operation-type-label">VERA GOLD</span><h3>Análisis y planes de acción</h3></div>
                </div>
              </div>
              <p className="operation-note">Analizá tu situación financiera, prepará estrategias, revisá prioridades y mantené el seguimiento de tus decisiones.</p>
              <div className="operation-actions">
                <a className="operations-primary" href="/vera">Abrir VERA GOLD</a>
              </div>
            </article>
            <article className="operation-card">
              <div className="operation-card-top">
                <div className="operation-card-title">
                  <span className="operation-card-icon" aria-hidden="true">⌂</span>
                  <div><span className="operation-type-label">MODO AHORRO</span><h3>Plan ahorro</h3></div>
                </div>
              </div>
              <p className="operation-note">Organizá las compras del hogar, compará precios y prepará una canasta. Desde allí podés enviar el contexto actual a VERA GOLD para analizarlo.</p>
              <div className="operation-actions">
                <a className="operations-primary" href="/plan-ahorro">Abrir Plan ahorro</a>
              </div>
            </article>
          </div>
        </section>

        <section className="operations-stats" aria-label="Alcance del centro de operaciones">
          <article className="operations-stat"><span>Asistencia</span><strong>VERA GOLD</strong><small>Análisis y recomendaciones</small></article>
          <article className="operations-stat"><span>Contexto conectado</span><strong>Plan ahorro</strong><small>Datos de la sesión actual</small></article>
          <article className="operations-stat"><span>Control</span><strong>Tu aprobación</strong><small>Sin cambios automáticos</small></article>
        </section>
        <p className="operations-footer-note">Las recomendaciones no ejecutan pagos, transferencias ni cambios en tus datos. Toda acción con efectos requiere tu aprobación explícita. Los seguimientos persistentes se incorporarán con la futura capa de almacenamiento compartido.</p>
      </main>
    </div>
  );
}
