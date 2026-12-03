"use client";

import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

export default function AccountSetupReminder() {
  const [missing, setMissing] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) return;
        const userId = auth.user.id;
        const [profile, accounts, recurring] = await Promise.all([
          supabase.from("financial_profiles")
            .select("onboarding_completed,country_code,default_currency,pay_frequency")
            .eq("user_id", userId).maybeSingle(),
          supabase.from("financial_accounts")
            .select("id", { count: "exact", head: true })
            .eq("user_id", userId).eq("is_archived", false),
          supabase.from("finance_recurring_rule_settings")
            .select("setup_status").eq("user_id", userId).maybeSingle(),
        ]);
        const items: string[] = [];
        if (!profile.data) items.push("perfil financiero");
        else {
          if (!profile.data.onboarding_completed) items.push("configuración inicial");
          if (!profile.data.country_code) items.push("país");
          if (!profile.data.default_currency) items.push("moneda principal");
          if (!profile.data.pay_frequency || profile.data.pay_frequency === "not_set") items.push("frecuencia de ingresos");
        }
        if (!accounts.error && (accounts.count ?? 0) === 0) items.push("primera cuenta");
        if (!recurring.error && (!recurring.data || recurring.data.setup_status === "pending")) items.push("reglas recurrentes");
        if (active) setMissing(items);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  if (loading || missing.length === 0) return null;
  return (
    <section style={{ marginBottom: 20, padding: 17, borderRadius: 14, border: "1px solid rgba(197,173,120,.45)", background: "linear-gradient(120deg,rgba(197,173,120,.10),rgba(17,17,21,.96))", color: "#f3f0e9" }}>
      <p style={{ margin: 0, color: "#c5ad78", fontSize: 10, fontWeight: 800, letterSpacing: 1.4 }}>CONFIGURACIÓN DE CUENTA</p>
      <h2 style={{ margin: "7px 0", fontSize: 17 }}>Aún faltan configurar partes de tu cuenta</h2>
      <p style={{ margin: 0, color: "#b9b5bd", fontSize: 13, lineHeight: 1.5 }}>
        Para aprovechar mejor FINANCE.TRACK, revisá estos puntos: {missing.join(", ")}.
      </p>
    </section>
  );
}
