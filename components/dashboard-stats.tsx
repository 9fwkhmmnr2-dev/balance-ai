"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import FinanceTrackLoader from "./finance-track-loader";
import DashboardHomeCards from "./dashboard-home-cards";

type Movement = {
  id: string;
  account_id: string | null;
  type: "income" | "expense";
  amount: number;
  currency: string;
  movement_date: string;
  description: string;
  category: string;
  recurring_rule_id: string | null;
  recurring_period_date: string | null;
  voided_at: string | null;
};
type Account = {
  id: string;
  name: string;
  currency: string;
  initial_balance: number;
  is_archived: boolean;
  is_featured: boolean | null;
};
type Transfer = { from_account_id: string; to_account_id: string; amount: number; to_amount: number; fee_amount: number };

export default function DashboardStats() {
  const [movements, setMovements] = useState<Movement[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [currency, setCurrency] = useState("ARS");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadData = useCallback(async () => {
    try {
      setError("");
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error("No pudimos verificar tu sesión.");
      const userId = auth.user.id;
      const [{ data: profile, error: profileError }, { data: movementRows, error: movementError }, { data: accountRows, error: accountError }, { data: transferRows, error: transferError }] = await Promise.all([
        supabase.from("financial_profiles").select("currency").eq("user_id", userId).maybeSingle(),
        supabase.from("movements").select("id, account_id, type, amount, currency, movement_date, description, category, recurring_rule_id, recurring_period_date, voided_at").eq("user_id", userId).order("movement_date", { ascending: false }).order("created_at", { ascending: false }),
        supabase.from("financial_accounts").select("id, name, currency, initial_balance, is_archived, is_featured").eq("user_id", userId).order("created_at", { ascending: true }),
        supabase.from("account_transfers").select("from_account_id, to_account_id, amount, to_amount, fee_amount").eq("user_id", userId)
      ]);
      if (profileError) throw profileError;
      if (movementError) throw movementError;
      if (accountError) throw accountError;
      if (transferError) throw transferError;
      setCurrency(profile?.currency || "ARS");
      setMovements((movementRows ?? []) as Movement[]);
      setAccounts((accountRows ?? []) as Account[]);
      setTransfers((transferRows ?? []) as Transfer[]);
    } catch {
      setError("No pudimos cargar tus datos financieros. Intentá recargar.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const refresh = () => { void loadData(); };
    window.addEventListener("finance:movement-saved", refresh);
    window.addEventListener("finance:transfer-saved", refresh);
    return () => {
      window.removeEventListener("finance:movement-saved", refresh);
      window.removeEventListener("finance:transfer-saved", refresh);
    };
  }, [loadData]);

  const accountBalances = useMemo(() => {
    const balances: Record<string, number> = {};
    accounts.forEach((account) => { balances[account.id] = Number(account.initial_balance) || 0; });
    movements.forEach((movement) => {
      if (movement.voided_at || !movement.account_id || balances[movement.account_id] === undefined) return;
      balances[movement.account_id] += (movement.type === "income" ? 1 : -1) * Number(movement.amount);
    });
    transfers.forEach((transfer) => {
      if (balances[transfer.from_account_id] !== undefined) balances[transfer.from_account_id] -= Number(transfer.amount) + Number(transfer.fee_amount ?? 0);
      if (balances[transfer.to_account_id] !== undefined) balances[transfer.to_account_id] += Number(transfer.to_amount ?? transfer.amount);
    });
    return balances;
  }, [accounts, movements, transfers]);

  const activeAccounts = useMemo(() => accounts.filter((account) => !account.is_archived).map((account) => ({
    id: account.id,
    name: account.name,
    currency: account.currency,
    is_featured: account.is_featured,
    balance: accountBalances[account.id] ?? (Number(account.initial_balance) || 0)
  })), [accounts, accountBalances]);

  const selectedMovements = useMemo(() => movements, [movements]);

  if (loading) return <FinanceTrackLoader message="Preparando tu panorama financiero" />;
  if (error) return <section className="card"><p>{error}</p><button className="text-button" onClick={() => { setLoading(true); void loadData(); }}>Reintentar</button></section>;

  return <DashboardHomeCards currency={currency} movements={selectedMovements} accounts={activeAccounts} />;
}
