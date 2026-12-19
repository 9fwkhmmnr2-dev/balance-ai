"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import styles from "./finance-plus.module.css";

const features = [
  ["40 mensajes diarios de VERA (Free: 20)", "✓"],
  ["Contexto conversacional ampliado", "✓"],
  ["Guardado ilimitado de canastas (Free: hasta 2)", "✓"],
  ["Análisis avanzado de períodos, categorías y tendencias", "✓"],
  ["Simulador de compras, pagos y decisiones", "✓"],
  ["Planificación personalizada de objetivos", "✓"],
  ["Análisis de imágenes y documentos PDF con VERA", "✓"],
  ["Cierre mensual inteligente", "✓"],
  ["Análisis de canastas con VERA", "✓"],
] as const;

export default function FinancePlusView() {


  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <a className={styles.back} href="/vera">← Volver a VERA</a>
        <span className={styles.topTag}>FINTRACK / PLANES</span>
      </header>
      <main className={styles.main}>
        <section className={styles.intro}>
          <p className={styles.eyebrow}>MÁS CAPACIDAD PARA TU GESTIÓN FINANCIERA</p>
          <div className={styles.wordmark}>FINTRACK <span>PLUS</span></div>
          <h1>Elegí el plan que acompaña tu forma de organizarte.</h1>
          <p>Fintrack Free incluye las herramientas esenciales. Fintrack Plus suma más capacidad de VERA, análisis y herramientas avanzadas.</p>
        </section>

        <section className={styles.checkout} aria-label="Beneficios exclusivos de Fintrack Plus">
          <div className={styles.sectionHeading}>
            <div><span className={styles.eyebrow}>FINTRACK PLUS</span><h2>Todo lo que suma Plus</h2></div>
            
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.comparison}>
              <thead><tr><th>Beneficios exclusivos de Fintrack Plus</th><th>Incluido</th></tr></thead>
              <tbody>{features.map(([name]) => (
                <tr key={name}><td>{name}</td><td><span className={styles.check}>✓</span></td></tr>
              ))}</tbody>
            </table>
          </div>

          <div className={styles.prices}>
            <article className={styles.priceCard}>
              <span>Plan mensual</span>
              <strong>USD 6,99<small>/mes</small></strong>
              <p>Acceso a todas las ventajas de Fintrack Plus.</p>
            </article>
            <article className={styles.priceCard}>
              <span>Plan anual</span>
              <strong>USD 59,99<small>/año</small></strong>
              <p>30% menos que 12 pagos mensuales.</p>
            </article>
          </div>

          <a className={styles.backToVera} href="/vera">Volver a VERA</a>
        </section>
      </main>
    </div>
  );
}
