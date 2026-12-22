"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

export default function FinancePlusReturnPage() {
  const [message, setMessage] = useState("Verificando la respuesta de PayPal Sandbox…");
  const [state, setState] = useState<"loading" | "success" | "pending" | "error">("loading");

  useEffect(() => {
    let active = true;
    async function confirm() {
      const subscriptionId = new URLSearchParams(window.location.search).get("subscription_id") || "";
      if (!subscriptionId) {
        if (active) { setState("error"); setMessage("PayPal no devolvió el identificador de la suscripción."); }
        return;
      }
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error("Tu sesión no está disponible. Iniciá sesión y volvé a consultar tu plan.");
        const response = await fetch("/api/paypal/confirm-subscription", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
          body: JSON.stringify({ subscriptionId }),
          cache: "no-store",
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "No pudimos confirmar la suscripción.");
        if (!active) return;
        if (payload.active) {
          setState("success");
          setMessage("PayPal confirmó la suscripción. FinanceTrack Plus ya está activo en este entorno de prueba.");
        } else {
          setState("pending");
          setMessage("PayPal todavía informa el estado " + payload.status + ". No habilitamos Plus hasta recibir una confirmación válida.");
        }
      } catch (error) {
        if (!active) return;
        setState("error");
        setMessage(error instanceof Error ? error.message : "No pudimos verificar la suscripción.");
      }
    }
    void confirm();
    return () => { active = false; };
  }, []);

  return (
    <main style={{minHeight:"70vh",display:"grid",placeItems:"center",padding:24,color:"#f4efe5"}}>
      <section style={{width:"min(520px,100%)",padding:28,border:"1px solid rgba(200,169,107,.28)",borderRadius:20,background:"#15121a",textAlign:"center"}}>
        <p style={{fontSize:11,letterSpacing:2,color:"#d9bd85",fontWeight:800}}>FINANCETRACK PLUS · SANDBOX</p>
        <h1 style={{fontSize:26,margin:"14px 0"}}>{state === "success" ? "Suscripción verificada" : state === "pending" ? "Confirmación pendiente" : state === "error" ? "No pudimos confirmar" : "Un momento…"}</h1>
        <p role="status" style={{color:"#c9c0b3",lineHeight:1.7}}>{message}</p>
        <Link href="/finance-plus" style={{display:"inline-block",marginTop:22,padding:"11px 18px",borderRadius:10,background:"linear-gradient(135deg,#e0c58e,#b28b4e)",color:"#17130d",fontWeight:750,textDecoration:"none"}}>Volver a FinanceTrack Plus</Link>
      </section>
    </main>
  );
}
