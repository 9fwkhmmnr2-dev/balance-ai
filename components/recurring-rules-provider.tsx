"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "../lib/supabase";

export type FinanceRecurringRule = {
  id: string;
  user_id: string;
  title: string;
  event_type: "income" | "expense";
  amount: number;
  currency: string;
  category: string;
  frequency: "weekly" | "biweekly" | "monthly" | "yearly";
  start_date: string;
  next_due_date: string;
  end_date: string | null;
  source_type: string;
  source_id: string | null;
  notes: string | null;
  is_active: boolean;
  account_id: string | null;
};

type RecurringRulesContextValue = {
  rules: FinanceRecurringRule[];
  loading: boolean;
  refresh: () => Promise<void>;
};

const RecurringRulesContext = createContext<RecurringRulesContextValue | null>(null);

export function RecurringRulesProvider({ children }: { children: ReactNode }) {
  const [rules, setRules] = useState<FinanceRecurringRule[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setRules([]); setLoading(false); return; }
    const { data, error } = await supabase.from("finance_recurring_rules")
      .select("id,user_id,title,event_type,amount,currency,category,frequency,start_date,next_due_date,end_date,source_type,source_id,notes,is_active,account_id")
      .eq("user_id", auth.user.id).order("next_due_date", { ascending: true }).limit(1000);
    if (!error) setRules((data ?? []) as FinanceRecurringRule[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
    const { data: listener } = supabase.auth.onAuthStateChange(() => { void refresh(); });
    const onRulesUpdated = () => { void refresh(); };
    window.addEventListener("finance:recurring-rules-updated", onRulesUpdated);
    return () => {
      listener.subscription.unsubscribe();
      window.removeEventListener("finance:recurring-rules-updated", onRulesUpdated);
    };
  }, [refresh]);

  return <RecurringRulesContext.Provider value={{ rules, loading, refresh }}>{children}</RecurringRulesContext.Provider>;
}

export function useFinanceRecurringRules() {
  const value = useContext(RecurringRulesContext);
  if (!value) throw new Error("useFinanceRecurringRules debe utilizarse dentro de RecurringRulesProvider.");
  return value;
}
