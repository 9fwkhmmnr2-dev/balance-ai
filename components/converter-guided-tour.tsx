"use client";

import { useEffect, useState } from "react";
import { useGuidedTour } from "../lib/use-guided-tour";

const steps = [
  {
    "target": "converter-amount",
    "eyebrow": "01 · IMPORTE",
    "title": "Ingresá el valor que querés convertir",
    "body": "Escribí el importe. El conversor calcula una equivalencia informativa sin modificar tus cuentas ni registrar movimientos."
  },
  {
    "target": "converter-currencies",
    "eyebrow": "02 · MONEDAS",
    "title": "Elegí origen y destino",
    "body": "Seleccioná las monedas de origen y destino. Podés intercambiarlas con el control central."
  },
  {
    "target": "converter-result",
    "eyebrow": "03 · RESULTADO",
    "title": "Consultá la equivalencia",
    "body": "El resultado utiliza la cotización disponible y muestra si la referencia está desactualizada o si el mercado está cerrado."
  },
  {
    "target": "converter-mode-switch",
    "eyebrow": "04 · MODO AVANZADO",
    "title": "Compará distintas referencias",
    "body": "Pasá al modo avanzado para revisar varias cotizaciones y sus diferencias antes de tomar una referencia."
  },
  {
    "target": "converter-advanced-sources",
    "eyebrow": "05 · COMPARACIÓN",
    "title": "Elegí qué fuentes incluir",
    "body": "Activá o desactivá las referencias disponibles y compará sus equivalencias estimadas para el mismo importe."
  },
  {
    "target": "converter-quotes-tab",
    "eyebrow": "06 · COTIZACIONES",
    "title": "Consultá el seguimiento de monedas",
    "body": "En Cotizaciones podés revisar los valores y variaciones disponibles sin iniciar una conversión. Son referencias informativas y no modifican tus cuentas."
  }
];

type Rect = { top: number; left: number; right: number; bottom: number; width: number; height: number };

export default function ConverterGuidedTour() {
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [visible, setVisible] = useGuidedTour("converter");
  const [typedTitle, setTypedTitle] = useState("");
  const [typedBody, setTypedBody] = useState("");
  const current = steps[step];


  // Keep the page still while the tour is open, restoring its previous behavior on close.
  useEffect(() => {
    if (!visible) return;
    const body = document.body;
    const html = document.documentElement;
    const previousBodyOverflow = body.style.overflow;
    const previousHtmlOverflow = html.style.overflow;
    const previousOverscroll = body.style.overscrollBehavior;
    body.style.overflow = "hidden";
    html.style.overflow = "hidden";
    body.style.overscrollBehavior = "none";
    return () => {
      body.style.overflow = previousBodyOverflow;
      html.style.overflow = previousHtmlOverflow;
      body.style.overscrollBehavior = previousOverscroll;
    };
  }, [visible]);

  // Wait for the workspace to finish loading, then track the highlighted element.
  useEffect(() => {
    if (!visible) return;
    let target: HTMLElement | null = null;
    let timeout = 0;
    let resizeObserver: ResizeObserver | null = null;
    const update = () => {
      if (!target) return;
      const bounds = target.getBoundingClientRect();
      setRect({
        top: Math.max(0, bounds.top - 5),
        left: Math.max(0, bounds.left - 5),
        right: Math.min(window.innerWidth, bounds.right + 5),
        bottom: Math.min(window.innerHeight, bounds.bottom + 5),
        width: bounds.width + 10,
        height: bounds.height + 10,
      });
    };
    const attach = () => {
      const found = document.querySelector<HTMLElement>(`[data-tour-target="${current.target}"]`);
      if (!found || found === target) return;
      target = found;
      target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
      resizeObserver?.disconnect();
      resizeObserver = new ResizeObserver(update);
      resizeObserver.observe(target);
      timeout = window.setTimeout(update, 320);
      update();
    };
    const mutationObserver = new MutationObserver(attach);
    mutationObserver.observe(document.body, { childList: true, subtree: true });
    attach();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.clearTimeout(timeout);
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [current.target, visible]);

  useEffect(() => {
    if (!visible) return;
    window.dispatchEvent(new CustomEvent("finance:converter-tour-step", { detail: step }));
  }, [step, visible]);

  // Type the heading first, then reveal the explanation progressively.
  useEffect(() => {
    if (!visible) return;
    setTypedTitle("");
    setTypedBody("");
    let titleIndex = 0;
    let bodyIndex = 0;
    const interval = window.setInterval(() => {
      if (titleIndex < current.title.length) {
        titleIndex += 1;
        setTypedTitle(current.title.slice(0, titleIndex));
      } else if (bodyIndex < current.body.length) {
        bodyIndex += 1;
        setTypedBody(current.body.slice(0, bodyIndex));
      } else {
        window.clearInterval(interval);
      }
    }, 19);
    return () => window.clearInterval(interval);
  }, [current, visible]);

  // A very light haptic pulse on devices/browser versions that support it.
  useEffect(() => {
    if (!visible) return;
    if ("vibrate" in navigator) navigator.vibrate(12);
  }, [step, visible]);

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
  const belowTop = rect ? rect.bottom + 14 : 100;
  const tooltipTop = rect && belowTop + 220 < windowHeight()
    ? belowTop
    : rect ? Math.max(16, rect.top - 224) : 100;

  return (
    <div className="ft-tour-layer" role="presentation">
      {rect ? (
        <>
          <div className="ft-tour-dim ft-tour-dim-top" style={{ height: rect.top }} />
          <div className="ft-tour-dim ft-tour-dim-left" style={{ top: rect.top, left: 0, width: rect.left, height: rect.height }} />
          <div className="ft-tour-dim ft-tour-dim-right" style={{ top: rect.top, left: rect.right, right: 0, height: rect.height }} />
          <div className="ft-tour-dim ft-tour-dim-bottom" style={{ top: rect.bottom, bottom: 0 }} />
          <div className="ft-tour-spotlight" style={{ top: rect.top, left: rect.left, width: rect.right - rect.left, height: rect.bottom - rect.top }} />
        </>
      ) : <div className="ft-tour-dim ft-tour-dim-full" />}
      <section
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
        <h2 id="ft-tour-title">{typedTitle}<span className="ft-tour-caret" aria-hidden="true" /></h2>
        <p>{typedBody}</p>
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
        .ft-tour-dim { position: fixed; background: rgba(5, 5, 7, .58); pointer-events: auto; touch-action: none; }
        .ft-tour-dim-top { top: 0; left: 0; right: 0; }
        .ft-tour-dim-left { }
        .ft-tour-dim-right { }
        .ft-tour-dim-bottom { left: 0; right: 0; }
        .ft-tour-dim-full { inset: 0; }
        .ft-tour-spotlight { position: fixed; z-index: 1; border: 1px solid rgba(225, 196, 130, .98); border-radius: 18px; background: transparent; box-shadow: 0 0 0 1px rgba(225,196,130,.16), 0 0 25px rgba(200,169,107,.28); pointer-events: none; }
        .ft-tour-card { position: fixed; z-index: 2; box-sizing: border-box; max-width: calc(100vw - 32px); padding: 19px; border: 1px solid rgba(200, 169, 107, .42); border-radius: 18px; background: #111114; color: #f5f1e8; box-shadow: 0 18px 60px rgba(0,0,0,.48); pointer-events: auto; touch-action: pan-y; }
        .ft-tour-card-top { display:flex; align-items:center; justify-content:space-between; gap:12px; color:#d4b978; font-size:10px; font-weight:700; letter-spacing:.12em; }
        .ft-tour-close { border:0; background:transparent; color:#aaa; font-size:23px; line-height:1; padding:0 2px; cursor:pointer; }
        .ft-tour-progress { display:flex; gap:5px; margin:14px 0 17px; }
        .ft-tour-progress i { display:block; height:3px; flex:1; border-radius:4px; background:#39363a; }
        .ft-tour-progress i.active { background:#c8a96b; }
        .ft-tour-card h2 { margin:0 0 8px; font-size:19px; line-height:1.25; font-weight:650; min-height:1.25em; }
        .ft-tour-card p { margin:0; color:#c4c0c8; font-size:13px; line-height:1.55; min-height:3.1em; }
        .ft-tour-caret { display:inline-block; width:1px; height:.95em; margin-left:2px; vertical-align:-.08em; background:#d4b978; animation:ft-tour-blink .8s steps(2,start) infinite; }
        @keyframes ft-tour-blink { to { opacity:0; } }
        .ft-tour-actions { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-top:19px; }
        .ft-tour-navigation { display:flex; align-items:center; gap:8px; }
        .ft-tour-skip,.ft-tour-previous { border:0; background:transparent; color:#aaa5af; font-size:12px; padding:9px 2px; cursor:pointer; }
        .ft-tour-next { border:1px solid #c8a96b; border-radius:10px; padding:10px 15px; background:linear-gradient(135deg,#d7bf86,#a98a4e); color:#17140e; font-size:12px; font-weight:700; cursor:pointer; }
        @media (max-width: 420px) { .ft-tour-card { padding:16px; } .ft-tour-card h2 { font-size:17px; } .ft-tour-actions { align-items:flex-end; } .ft-tour-skip { font-size:11px; } }
        @media (prefers-reduced-motion: reduce) { .ft-tour-caret { animation:none; } }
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
