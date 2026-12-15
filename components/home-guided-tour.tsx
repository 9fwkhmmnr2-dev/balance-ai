"use client";

import { useEffect, useRef, useState } from "react";

const steps = [
  {
    target: "health",
    eyebrow: "01 · SALUD FINANCIERA",
    title: "Conocé tu situación financiera",
    body: "Tu puntuación resume cómo están tus finanzas. Tiene en cuenta tus ingresos, gastos, ahorro, compromisos y liquidez registrados.",
  },
  {
    target: "liquidity",
    eyebrow: "02 · LIQUIDEZ DISPONIBLE",
    title: "Consultá el dinero disponible",
    body: "Acá podés ver los saldos de tus cuentas, distinguir las monedas y consultar tus cuentas destacadas. También podés revisar una proyección de fin de mes.",
  },
  {
    target: "flow",
    eyebrow: "03 · FLUJO MENSUAL",
    title: "Entendé cómo se mueve tu dinero",
    body: "Compará ingresos y gastos del mes, revisá tu excedente y observá cómo se distribuyen los movimientos por categoría.",
  },
  {
    target: "movement",
    eyebrow: "04 · CARGAR MOVIMIENTO",
    title: "Mantené tus datos actualizados",
    body: "Registrá tus ingresos y gastos desde este acceso. Para transferencias, podés hacerlo desde Movimientos.",
  },
];

type Rect = { top: number; left: number; width: number; height: number };

export default function HomeGuidedTour() {
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [visible, setVisible] = useState(false);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const current = steps[step];

  useEffect(() => {
    setVisible(true);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const target = document.querySelector<HTMLElement>(`[data-tour-target="${current.target}"]`);
    if (!target) {
      setRect(null);
      return;
    }

    target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    let timeout = 0;
    const update = () => {
      const bounds = target.getBoundingClientRect();
      setRect({
        top: bounds.top,
        left: bounds.left,
        width: bounds.width,
        height: bounds.height,
      });
    };
    timeout = window.setTimeout(update, 280);
    const observer = new ResizeObserver(update);
    observer.observe(target);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.clearTimeout(timeout);
      observer.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [current.target, visible]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setVisible(false);
      if (event.key === "ArrowRight") setStep((value) => Math.min(steps.length - 1, value + 1));
      if (event.key === "ArrowLeft") setStep((value) => Math.max(0, value - 1));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible]);

  if (!visible) return null;

  const tooltipWidth = Math.min(360, windowWidth());
  const tooltipLeft = rect
    ? Math.max(16, Math.min(rect.left + rect.width / 2 - tooltipWidth / 2, windowWidth() - tooltipWidth - 16))
    : 16;
  const belowTop = rect ? rect.top + rect.height + 14 : 100;
  const tooltipTop = rect && belowTop + 210 < windowHeight()
    ? belowTop
    : rect ? Math.max(16, rect.top - 214) : 100;

  return (
    <div className="ft-tour-layer" role="presentation">
      <div className="ft-tour-backdrop" />
      {rect && (
        <div
          className="ft-tour-spotlight"
          style={{
            top: rect.top - 5,
            left: rect.left - 5,
            width: rect.width + 10,
            height: rect.height + 10,
          }}
        />
      )}
      <section
        ref={tooltipRef}
        className="ft-tour-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ft-tour-title"
        style={{ top: tooltipTop, left: tooltipLeft, width: tooltipWidth }}
      >
        <div className="ft-tour-card-top">
          <span>{current.eyebrow}</span>
          <button type="button" onClick={() => setVisible(false)} aria-label="Omitir recorrido" className="ft-tour-close">×</button>
        </div>
        <div className="ft-tour-progress" aria-label={`Paso ${step + 1} de ${steps.length}`}>
          {steps.map((item, index) => <i key={item.target} className={index <= step ? "active" : ""} />)}
        </div>
        <h2 id="ft-tour-title">{current.title}</h2>
        <p>{current.body}</p>
        <div className="ft-tour-actions">
          <button type="button" className="ft-tour-skip" onClick={() => setVisible(false)}>Omitir recorrido</button>
          <div className="ft-tour-navigation">
            {step > 0 && <button type="button" className="ft-tour-previous" onClick={() => setStep((value) => value - 1)}>Anterior</button>}
            <button
              type="button"
              className="ft-tour-next"
              onClick={() => step === steps.length - 1 ? setVisible(false) : setStep((value) => value + 1)}
            >
              {step === steps.length - 1 ? "Finalizar" : "Siguiente"}
            </button>
          </div>
        </div>
      </section>
      <style jsx>{`
        .ft-tour-layer { position: fixed; inset: 0; z-index: 12000; pointer-events: none; }
        .ft-tour-backdrop { position: absolute; inset: 0; background: rgba(5, 5, 7, .76); pointer-events: auto; }
        .ft-tour-spotlight { position: fixed; z-index: 1; border: 1px solid rgba(213, 184, 119, .95); border-radius: 18px; box-shadow: 0 0 0 9999px rgba(5, 5, 7, .76), 0 0 28px rgba(200, 169, 107, .22); pointer-events: none; }
        .ft-tour-card { position: fixed; z-index: 2; box-sizing: border-box; max-width: calc(100vw - 32px); padding: 19px; border: 1px solid rgba(200, 169, 107, .42); border-radius: 18px; background: #111114; color: #f5f1e8; box-shadow: 0 18px 60px rgba(0,0,0,.48); pointer-events: auto; }
        .ft-tour-card-top { display:flex; align-items:center; justify-content:space-between; gap:12px; color:#d4b978; font-size:10px; font-weight:700; letter-spacing:.12em; }
        .ft-tour-close { border:0; background:transparent; color:#aaa; font-size:23px; line-height:1; padding:0 2px; cursor:pointer; }
        .ft-tour-progress { display:flex; gap:5px; margin:14px 0 17px; }
        .ft-tour-progress i { display:block; height:3px; flex:1; border-radius:4px; background:#39363a; }
        .ft-tour-progress i.active { background:#c8a96b; }
        .ft-tour-card h2 { margin:0 0 8px; font-size:19px; line-height:1.25; font-weight:650; }
        .ft-tour-card p { margin:0; color:#c4c0c8; font-size:13px; line-height:1.55; }
        .ft-tour-actions { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-top:19px; }
        .ft-tour-navigation { display:flex; align-items:center; gap:8px; }
        .ft-tour-skip,.ft-tour-previous { border:0; background:transparent; color:#aaa5af; font-size:12px; padding:9px 2px; cursor:pointer; }
        .ft-tour-next { border:1px solid #c8a96b; border-radius:10px; padding:10px 15px; background:linear-gradient(135deg,#d7bf86,#a98a4e); color:#17140e; font-size:12px; font-weight:700; cursor:pointer; }
        @media (max-width: 420px) { .ft-tour-card { padding:16px; } .ft-tour-card h2 { font-size:17px; } .ft-tour-actions { align-items:flex-end; } .ft-tour-skip { font-size:11px; } }
      `}</style>
    </div>
  );
}

function windowWidth() {
  return typeof window === "undefined" ? 360 : Math.max(280, Math.min(360, window.innerWidth - 32));
}

function windowHeight() {
  return typeof window === "undefined" ? 700 : window.innerHeight;
}
