"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { usePathname } from "next/navigation";
import { supabase } from "../lib/supabase";
import VeraIsotype from "./vera-isotype";

type Point = { x: number; y: number };
type DragState = { pointerId: number; startX: number; startY: number; originX: number; originY: number; moved: boolean };

const integratedSections = [
  "/",
  "/movimientos",
  "/cuentas",
  "/organizador",
  "/planificacion",
  "/transferencias",
  "/conversor",
  "/cotizaciones",
  "/plan-ahorro",
  "/comparador",
  "/seguimientos",
  "/wrapped",
  "/documentos",
  "/algoritmo",
  "/finance-plus/ahorro",
];

export default function VeraCopilotLauncher() {
  const pathname = usePathname();
  const [isPlus, setIsPlus] = useState(false);
  const [position, setPosition] = useState<Point | null>(null);
  const drag = useRef<DragState | null>(null);
  const suppressClick = useRef(false);

  const visible = pathname === "/" || integratedSections.some(section => section !== "/" && pathname.startsWith(section));

  useEffect(() => {
    let active = true;
    try {
      const saved = window.localStorage.getItem("finance-track:vera-copilot-position");
      if (saved) {
        const parsed = JSON.parse(saved) as Point;
        if (Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
          setPosition({
            x: Math.max(8, Math.min(parsed.x, window.innerWidth - 72)),
            y: Math.max(8, Math.min(parsed.y, window.innerHeight - 72)),
          });
        }
      }
    } catch {
      // El acceso al almacenamiento es opcional; se usa la posición predeterminada.
    }
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) return;
        const response = await fetch("/api/vera/entitlement", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!response.ok) return;
        const entitlement = await response.json() as { isPlus?: boolean };
        if (active) setIsPlus(Boolean(entitlement.isPlus));
      } catch {
        // Ante una falla de verificación se conserva el estilo Free, sin elevar privilegios.
      }
    })();
    return () => { active = false; };
  }, []);

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (Math.abs(dx) + Math.abs(dy) > 7) current.moved = true;
    if (!current.moved) return;
    setPosition({
      x: Math.max(8, Math.min(current.originX + dx, window.innerWidth - 72)),
      y: Math.max(8, Math.min(current.originY + dy, window.innerHeight - 72)),
    });
  }

  function handlePointerUp(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (current.moved) {
      suppressClick.current = true;
      window.setTimeout(() => { suppressClick.current = false; }, 250);
      const next = {
        x: Math.max(8, Math.min(current.originX + event.clientX - current.startX, window.innerWidth - 72)),
        y: Math.max(8, Math.min(current.originY + event.clientY - current.startY, window.innerHeight - 72)),
      };
      setPosition(next);
      try { window.localStorage.setItem("finance-track:vera-copilot-position", JSON.stringify(next)); } catch {}
    }
    drag.current = null;
  }

  function openCopilot() {
    if (suppressClick.current) return;
    window.location.assign("/vera");
  }

  if (!visible) return null;

  const style: CSSProperties = {
    position: "fixed",
    zIndex: 1150,
    ...(position ? { left: position.x, top: position.y } : { right: 20, bottom: 112 }),
    width: 62,
    height: 62,
    display: "grid",
    placeItems: "center",
    borderRadius: 22,
    border: isPlus ? "1px solid rgba(230,207,151,.9)" : "1px solid rgba(190,151,255,.85)",
    background: isPlus
      ? "linear-gradient(145deg,#342a18 0%,#17140f 100%)"
      : "linear-gradient(145deg,#392454 0%,#191020 100%)",
    color: isPlus ? "#e8d29b" : "#d9bdff",
    boxShadow: isPlus
      ? "0 10px 34px rgba(0,0,0,.42),0 0 25px rgba(205,170,105,.22)"
      : "0 10px 34px rgba(0,0,0,.42),0 0 25px rgba(163,112,225,.26)",
    cursor: drag.current?.moved ? "grabbing" : "grab",
    touchAction: "none",
    userSelect: "none",
    WebkitTapHighlightColor: "transparent",
  };

  return (
    <>
      <button
        type="button"
        className={`vera-copilot-launcher ${isPlus ? "plus" : "free"}`}
        style={style}
        aria-label="Abrir VERA Copilot"
        title={isPlus ? "VERA Copilot · FINANCE PLUS" : "VERA Copilot"}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={openCopilot}
      >
        <VeraIsotype className="vera-copilot-launcher-mark" />
        <span className="vera-copilot-launcher-label">VERA</span>
      </button>
      <style jsx>{`
        .vera-copilot-launcher{padding:0;grid-template-rows:1fr auto;gap:0;transition:box-shadow .2s ease,transform .2s ease}
        .vera-copilot-launcher:active{transform:scale(.96)}
        .vera-copilot-launcher:focus-visible{outline:2px solid currentColor;outline-offset:4px}
        .vera-copilot-launcher-mark{display:grid;place-items:center;width:32px;height:32px}
        .vera-copilot-launcher-mark :global(svg){width:100%;height:100%}
        .vera-copilot-launcher-label{font-size:8px;line-height:1;font-weight:800;letter-spacing:1.6px;margin-bottom:8px}
        @media(prefers-reduced-motion:reduce){.vera-copilot-launcher{transition:none}}
      `}</style>
    </>
  );
}
