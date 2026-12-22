"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import styles from "./finance-plus.module.css";

const features = [
  ["40 mensajes diarios de VERA", "✓"],
  ["Contexto conversacional ampliado", "✓"],
  ["Guardado ilimitado de canastas", "✓"],
  ["Análisis avanzado de períodos, categorías y tendencias", "✓"],
  ["Simulador de compras, pagos y decisiones", "✓"],
  ["Planificación personalizada de objetivos", "✓"],
  ["Análisis de imágenes y documentos PDF con VERA", "✓"],
  ["Cierre mensual inteligente", "✓"],
  ["Análisis de canastas con VERA", "✓"],
] as const;

export default function FinancePlusView() {
  const [checkoutLoading, setCheckoutLoading] = useState<"monthly" | "annual" | null>(null);
  const [checkoutError, setCheckoutError] = useState("");
  const sandboxEnabled = process.env.NEXT_PUBLIC_PAYPAL_SANDBOX_ENABLED === "true";

  async function startCheckout(interval: "monthly" | "annual") {
    setCheckoutError("");
    setCheckoutLoading(interval);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
      const response = await fetch("/api/paypal/create-subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ interval }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pudimos iniciar la prueba.");
      const approval = new URL(payload.approvalUrl);
      if (approval.protocol !== "https:" || !/^(www\\.)?sandbox\\.paypal\\.com$/i.test(approval.hostname)) {
        throw new Error("El enlace de PayPal Sandbox no pasó la validación.");
      }
      window.location.assign(approval.toString());
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : "No pudimos iniciar el checkout Sandbox.");
      setCheckoutLoading(null);
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <a className={styles.back} href="/">← Volver a Inicio</a>
        <span className={styles.topTag}>FINANCETRACK / PLANES</span>
      </header>
      <main className={styles.main}>
        <section className={styles.intro}>
          <p className={styles.eyebrow}>MÁS CAPACIDAD PARA TU GESTIÓN FINANCIERA</p>
          <div className={styles.wordmark}>FINANCETRACK <span>PLUS</span></div>
          <h1>Elegí el plan que acompaña tu forma de organizarte.</h1>
          <p>FinanceTrack Free incluye las herramientas esenciales. FinanceTrack Plus suma más capacidad de VERA, análisis y herramientas avanzadas.</p>
        </section>

        <section className={styles.checkout} aria-label="Beneficios exclusivos de FinanceTrack Plus">
          <div className={styles.sectionHeading}>
            <div><span className={styles.eyebrow}>FINANCETRACK PLUS</span><h2>Todo lo que suma Plus</h2></div>
            
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.comparison}>
              <thead><tr><th>Beneficio</th><th>FREE</th><th>FINANCETRACK PLUS</th></tr></thead>
              <tbody>{features.map(([name]) => (
                <tr key={name}><td>{name}</td><td><span className={styles.dash}>—</span></td><td><span className={styles.check}>✓</span></td></tr>
              ))}</tbody>
            </table>
          </div>

          <div className={styles.prices}>
            <article className={styles.priceCard}>
              <span>Plan mensual</span>
              <strong>USD 6,99<small>/mes</small></strong>
              <p>Acceso a todas las ventajas de FinanceTrack Plus.</p>
              {sandboxEnabled && <button type="button" disabled={checkoutLoading !== null} onClick={() => startCheckout("monthly")} style={{marginTop:12,width:"100%",padding:"12px 14px",border:0,borderRadius:10,background:"linear-gradient(135deg,#e0c58e,#b28b4e)",color:"#17130d",fontWeight:750,cursor:checkoutLoading ? "wait" : "pointer"}}>{checkoutLoading === "monthly" ? "Conectando…" : "Probar plan mensual · Sandbox"}</button>}
            </article>
            <article className={styles.priceCard}>
              <span>Plan anual</span>
              <strong>USD 59,99<small>/año</small></strong>
              <p>Ahorro de 28,5% frente a 12 pagos mensuales.</p>
              {sandboxEnabled && <button type="button" disabled={checkoutLoading !== null} onClick={() => startCheckout("annual")} style={{marginTop:12,width:"100%",padding:"12px 14px",border:0,borderRadius:10,background:"linear-gradient(135deg,#e0c58e,#b28b4e)",color:"#17130d",fontWeight:750,cursor:checkoutLoading ? "wait" : "pointer"}}>{checkoutLoading === "annual" ? "Conectando…" : "Probar plan anual · Sandbox"}</button>}
            </article>
          </div>

          {checkoutError && <p role="alert" style={{color:"#f2a7a7",marginTop:16}}>{checkoutError}</p>}
          {!sandboxEnabled && <p style={{color:"#a9a19a",fontSize:12,marginTop:16}}>El checkout de prueba todavía no está habilitado en este entorno.</p>}
          <a className={styles.backToVera} href="/">Volver a Inicio</a>
        </section>
      </main>
    </div>
  );
}
