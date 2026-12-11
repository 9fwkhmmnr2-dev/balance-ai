"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import FinanceTrackLoader from "./finance-track-loader";
import DashboardHomeCards from "./dashboard-home-cards";
import BusinessDashboardCards from "./business-dashboard-cards";
import DashboardWorkspaceSelector, { type DashboardWorkspaceOption } from "./dashboard-workspace-selector";

type Movement = {
  id: string;
  workspace_id: string | null;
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
type Workspace = { id: string; name: string; workspace_type: "personal" | "business" };

export default function DashboardStats() {
  const [movements, setMovements] = useState<Movement[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [currency, setCurrency] = useState("ARS");
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadData = useCallback(async () => {
    try {
      setError("");
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error("No pudimos verificar tu sesión.");
      const userId = auth.user.id;
      const [{ data: profile, error: profileError }, { data: movementRows, error: movementError }, { data: accountRows, error: accountError }, { data: transferRows, error: transferError }, { data: workspaceRows, error: workspaceError }, { data: preferenceRow, error: preferenceError }] = await Promise.all([
        supabase.from("financial_profiles").select("currency").eq("user_id", userId).maybeSingle(),
        supabase.from("movements").select("id, workspace_id, account_id, type, amount, currency, movement_date, description, category, recurring_rule_id, recurring_period_date, voided_at").eq("user_id", userId).order("movement_date", { ascending: false }).order("created_at", { ascending: false }),
        supabase.from("financial_accounts").select("id, name, currency, initial_balance, is_archived, is_featured").eq("user_id", userId).order("created_at", { ascending: true }),
        supabase.from("account_transfers").select("from_account_id, to_account_id, amount, to_amount, fee_amount").eq("user_id", userId),
        supabase.from("finance_organizer_workspaces").select("id,name,workspace_type").eq("user_id", userId).order("created_at", { ascending: true }),
        supabase.from("finance_organizer_preferences").select("active_workspace_id").eq("user_id", userId).maybeSingle()
      ]);
      if (profileError) throw profileError;
      if (movementError) throw movementError;
      if (accountError) throw accountError;
      if (transferError) throw transferError;
      if (workspaceError) throw workspaceError;
      if (preferenceError) throw preferenceError;
      setCurrency(profile?.currency || "ARS");
      setMovements((movementRows ?? []) as Movement[]);
      setAccounts((accountRows ?? []) as Account[]);
      setTransfers((transferRows ?? []) as Transfer[]);
      const availableWorkspaces = (workspaceRows ?? []) as Workspace[];
      setWorkspaces(availableWorkspaces);
      const personal = availableWorkspaces.find(item => item.workspace_type === "personal");
      const preferred = availableWorkspaces.find(item => item.id === preferenceRow?.active_workspace_id);
      setSelectedWorkspaceId((preferred ?? personal ?? availableWorkspaces[0])?.id ?? "");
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

  const personalWorkspace = workspaces.find(item => item.workspace_type === "personal");
  const activeWorkspace = workspaces.find(item => item.id === selectedWorkspaceId) ?? personalWorkspace ?? workspaces[0] ?? null;
  const businessWorkspaces = workspaces.filter(item => item.workspace_type === "business");
  const workspaceOptions: DashboardWorkspaceOption[] = [
    ...(personalWorkspace ? [{ id: personalWorkspace.id, label: "Personal", kind: "personal" as const }] : []),
    ...businessWorkspaces.map(item => ({ id: item.id, label: item.name, kind: "business" as const })),
  ];
  const selectWorkspace = async (workspaceId: string) => {
    setSelectedWorkspaceId(workspaceId);
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;
    const { error: saveError } = await supabase.from("finance_organizer_preferences").upsert({ user_id: auth.user.id, active_workspace_id: workspaceId, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (saveError) setError("No pudimos guardar el panorama seleccionado. " + saveError.message);
  };
  const workspaceSelector = workspaceOptions.length > 1 ? <DashboardWorkspaceSelector options={workspaceOptions} selectedId={activeWorkspace?.id ?? ""} onSelect={id => void selectWorkspace(id)} /> : null;
  const isBusiness = activeWorkspace?.workspace_type === "business";
  const personalMovements = useMemo(() => movements.filter(movement => !movement.workspace_id || movement.workspace_id === personalWorkspace?.id), [movements, personalWorkspace?.id]);

  const accountBalances = useMemo(() => {
    const balances: Record<string, number> = {};
    accounts.forEach((account) => { balances[account.id] = Number(account.initial_balance) || 0; });
    personalMovements.forEach((movement) => {
      if (movement.voided_at || !movement.account_id || balances[movement.account_id] === undefined) return;
      balances[movement.account_id] += (movement.type === "income" ? 1 : -1) * Number(movement.amount);
    });
    transfers.forEach((transfer) => {
      if (balances[transfer.from_account_id] !== undefined) balances[transfer.from_account_id] -= Number(transfer.amount) + Number(transfer.fee_amount ?? 0);
      if (balances[transfer.to_account_id] !== undefined) balances[transfer.to_account_id] += Number(transfer.to_amount ?? transfer.amount);
    });
    return balances;
  }, [accounts, personalMovements, transfers]);

  const activeAccounts = useMemo(() => accounts.filter((account) => !account.is_archived).map((account) => ({
    id: account.id,
    name: account.name,
    currency: account.currency,
    is_featured: account.is_featured,
    balance: accountBalances[account.id] ?? (Number(account.initial_balance) || 0)
  })), [accounts, accountBalances]);

  const selectedMovements = personalMovements;

  if (loading) return <FinanceTrackLoader message="Preparando tu panorama financiero" />;
  if (error) return <section className="card"><p>{error}</p><button className="text-button" onClick={() => { setLoading(true); void loadData(); }}>Reintentar</button></section>;

  if (isBusiness && activeWorkspace) return <BusinessDashboardCards workspaceId={activeWorkspace.id} workspaceName={activeWorkspace.name} currency={currency} workspaceSelector={workspaceSelector} />;
  return <DashboardHomeCards currency={currency} movements={selectedMovements} accounts={activeAccounts} workspaceSelector={workspaceSelector} />;
}
