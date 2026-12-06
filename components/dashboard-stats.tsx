"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import MobileMenu from "./mobile-menu";
import FinancePlusContextPromo from "./finance-plus-context-promo";
import VeraIsotype from "./vera-isotype";
import FinanceTrackLoader from "./finance-track-loader";
import DashboardWorkspaceSummary from "./dashboard-workspace-summary";
import SmartHomeWidgets from "./smart-home-widgets";

type Movement = {
  id: string;
  account_id: string | null;
  type: "income" | "expense";
  amount: number;
  currency: string;
  movement_date: string;
  description: string;
  category: string;
};
type Account = {
  id: string;
  name: string;
  currency: string;
  initial_balance: number;
  is_archived: boolean;
};
type Transfer = { from_account_id: string; to_account_id: string; amount: number };
type Period = "daily" | "weekly" | "monthly" | "yearly";

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function money(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString("es-AR")}`;
  }
}
function shortDate(value: string) {
  if (!value) return "";
  const date = new Date(value + "T12:00:00");
  return date.toLocaleDateString("es-AR", { day: "2-digit", month: "short" }).replace(".", "");
}

export default function DashboardStats() {
  const [movements, setMovements] = useState<Movement[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [currency, setCurrency] = useState("");
  const [currencies, setCurrencies] = useState(["ARS"]);
  const [period, setPeriod] = useState<Period>("monthly");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isPlus, setIsGold] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setError("");
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error("No pudimos verificar tu sesión.");
      const { data: profile, error: profileError } = await supabase.from("financial_profiles").select("currency").eq("user_id", userData.user.id).maybeSingle();
      if (profileError) throw profileError;
      const preferred = profile?.currency || "ARS";
      const [
        { data: movementRows, error: movementError },
        { data: accountRows, error: accountError },
        { data: transferRows, error: transferError }
      ] = await Promise.all([
        supabase.from("movements").select("id, account_id, type, amount, currency, movement_date, description, category").eq("user_id", userData.user.id).order("movement_date", { ascending: false }).order("created_at", { ascending: false }),
        supabase.from("financial_accounts").select("id, name, currency, initial_balance, is_archived").eq("user_id", userData.user.id).order("created_at", { ascending: true }),
        supabase.from("account_transfers").select("from_account_id, to_account_id, amount").eq("user_id", userData.user.id)
      ]);
      if (movementError) throw movementError;
      if (accountError) throw accountError;
      if (transferError) throw transferError;
      const rows = (movementRows ?? []) as Movement[];
      setMovements(rows);
      setAccounts((accountRows ?? []) as Account[]);
      setTransfers((transferRows ?? []) as Transfer[]);
      setCurrencies(Array.from(new Set([preferred, ...(accountRows ?? []).map((row) => row.currency), ...rows.map((row) => row.currency)])));
      setCurrency((current) => current || preferred);
    } catch {
      setError("No pudimos cargar tus datos financieros. Intentá recargar.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      try {
        const response = await fetch("/api/vera/entitlement", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        if (!response.ok) return;
        const entitlement = await response.json() as { isPlus?: boolean };
        if (active) setIsGold(Boolean(entitlement.isPlus));
      } catch { /* La identidad Free es el valor seguro por defecto. */ }
    })();
    return () => { active = false; };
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

  const selected = useMemo(() => movements.filter((item) => item.currency === currency), [movements, currency]);
  const accountBalances = useMemo(() => {
    const balances: Record<string, number> = {};
    accounts.forEach((account) => { balances[account.id] = Number(account.initial_balance); });
    movements.forEach((movement) => {
      if (!movement.account_id || balances[movement.account_id] === undefined) return;
      balances[movement.account_id] += (movement.type === "income" ? 1 : -1) * Number(movement.amount);
    });
    transfers.forEach((transfer) => {
      if (balances[transfer.from_account_id] !== undefined) balances[transfer.from_account_id] -= Number(transfer.amount);
      if (balances[transfer.to_account_id] !== undefined) balances[transfer.to_account_id] += Number(transfer.amount);
    });
    return balances;
  }, [accounts, movements, transfers]);

  const activeAccounts = useMemo(
    () => accounts.filter((account) => !account.is_archived && account.currency === currency),
    [accounts, currency]
  );
  const activeAccountIds = useMemo(() => new Set(activeAccounts.map((account) => account.id)), [activeAccounts]);
  const accountTotal = activeAccounts.reduce((sum, account) => sum + (accountBalances[account.id] ?? Number(account.initial_balance)), 0);
  const allActiveAccounts = accounts.filter((account) => !account.is_archived);
  
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = dateKey(today);
  const rangeStart = new Date(today);
  if (period === "weekly") rangeStart.setDate(rangeStart.getDate() - 6);
  if (period === "monthly") rangeStart.setDate(1);
  if (period === "yearly") rangeStart.setMonth(0, 1);
  const startKey = dateKey(rangeStart);
  const periodMovements = selected.filter((item) => item.movement_date?.slice(0, 10) >= startKey && item.movement_date?.slice(0, 10) <= todayKey);
  const income = periodMovements.filter((item) => item.type === "income").reduce((sum, item) => sum + Number(item.amount), 0);
  const expenses = periodMovements.filter((item) => item.type === "expense").reduce((sum, item) => sum + Number(item.amount), 0);
  const periodNet = income - expenses;
  const allTimeNet = selected.reduce((sum, item) => sum + (item.type === "income" ? 1 : -1) * Number(item.amount), 0);
  const totals = (items: Movement[]) => ({
    income: items.filter((item) => item.type === "income").reduce((sum, item) => sum + Number(item.amount), 0),
    expenses: items.filter((item) => item.type === "expense").reduce((sum, item) => sum + Number(item.amount), 0)
  });
  const chartData = period === "daily"
    ? [{ key: todayKey, label: "Hoy", ...totals(periodMovements) }]
    : period === "weekly"
      ? Array.from({ length: 7 }, (_, index) => {
          const date = new Date(rangeStart); date.setDate(date.getDate() + index);
          const key = dateKey(date);
          return { key, label: date.toLocaleDateString("es-AR", { weekday: "short" }).replace(".", ""), ...totals(periodMovements.filter((item) => item.movement_date?.slice(0, 10) === key)) };
        })
      : period === "monthly"
        ? Array.from({ length: Math.ceil(now.getDate() / 7) }, (_, index) => ({
            key: "week-" + (index + 1), label: "Sem " + (index + 1),
            ...totals(periodMovements.filter((item) => Math.floor((Number(item.movement_date.slice(8, 10)) - 1) / 7) === index))
          }))
        : Array.from({ length: now.getMonth() + 1 }, (_, index) => ({
            key: "month-" + (index + 1),
            label: new Date(now.getFullYear(), index, 1).toLocaleDateString("es-AR", { month: "short" }).replace(".", ""),
            ...totals(periodMovements.filter((item) => Number(item.movement_date.slice(5, 7)) === index + 1))
          }));
  const maxBucket = Math.max(1, ...chartData.flatMap((bucket) => [bucket.income, bucket.expenses]));
  const recent = selected.slice(0, 5);
  const sevenDayTrend = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(today); day.setDate(today.getDate() - (6 - index));
    const key = dateKey(day);
    return selected.filter((item) => item.movement_date?.slice(0, 10) === key).reduce((sum, item) => sum + (item.type === "income" ? 1 : -1) * Number(item.amount), 0);
  });
  const periodLabel = ({ daily: "hoy", weekly: "esta semana", monthly: "este mes", yearly: "este año" } as const)[period];

  const categoryData = useMemo(() => {
    const totalsByCategory = new Map<string, number>();
    periodMovements.filter((item) => item.type === "expense").forEach((item) => {
      const category = item.category?.trim() || "Sin categoría";
      totalsByCategory.set(category, (totalsByCategory.get(category) ?? 0) + Number(item.amount));
    });
    return Array.from(totalsByCategory, ([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount).slice(0, 6);
  }, [periodMovements]);
  const maxCategory = Math.max(1, ...categoryData.map((item) => item.amount));
  const accountPositiveTotal = activeAccounts.reduce((sum, account) => sum + Math.max(0, accountBalances[account.id] ?? 0), 0);

  // Diagnóstico orientativo de los últimos tres meses, siempre en una sola moneda.
  const healthStart = new Date(now.getFullYear(), now.getMonth() - 2, 1);
  const healthStartKey = dateKey(healthStart);
  const healthMovements = selected.filter((item) => item.movement_date?.slice(0, 10) >= healthStartKey && item.movement_date?.slice(0, 10) <= todayKey);
  const healthIncome = healthMovements.filter((item) => item.type === "income").reduce((sum, item) => sum + Number(item.amount), 0);
  const healthExpenses = healthMovements.filter((item) => item.type === "expense").reduce((sum, item) => sum + Number(item.amount), 0);
  const healthNet = healthIncome - healthExpenses;
  const healthMargin = healthIncome > 0 ? healthNet / healthIncome * 100 : null;
  const healthExpenseRatio = healthIncome > 0 ? healthExpenses / healthIncome * 100 : null;
  const healthMonths = new Set(healthMovements.map((item) => item.movement_date.slice(0, 7))).size;
  const averageMonthlyExpenses = healthExpenses / 3;
  const liquidityMonths = averageMonthlyExpenses > 0 ? accountTotal / averageMonthlyExpenses : null;
  const healthHasEnoughData = healthMonths >= 2 && healthIncome > 0 && healthExpenses > 0 && activeAccounts.length > 0;
  const marginScore = healthMargin === null ? 0 : healthMargin >= 20 ? 40 : healthMargin >= 10 ? 35 : healthMargin > 0 ? 30 : healthMargin === 0 ? 24 : healthMargin >= -10 ? 15 : healthMargin >= -20 ? 8 : 0;
  const expenseScore = healthExpenseRatio === null ? 0 : healthExpenseRatio <= 70 ? 25 : healthExpenseRatio <= 85 ? 20 : healthExpenseRatio <= 100 ? 14 : healthExpenseRatio <= 115 ? 7 : 0;
  const liquidityScore = liquidityMonths === null ? 0 : liquidityMonths >= 3 ? 25 : liquidityMonths >= 2 ? 21 : liquidityMonths >= 1 ? 16 : liquidityMonths >= .5 ? 10 : liquidityMonths >= 0 ? 4 : 0;
  const consistencyScore = healthMovements.length >= 12 ? 10 : healthMovements.length >= 6 ? 7 : 4;
  const healthScore = Math.round(marginScore + expenseScore + liquidityScore + consistencyScore);
  const healthGrade = !healthHasEnoughData ? "Datos insuficientes" : healthScore >= 90 ? "Excelente" : healthScore >= 75 ? "Saludable" : healthScore >= 60 ? "Estable" : healthScore >= 40 ? "Ajustada" : "Crítica";
  const growthLabel = healthMargin === null ? "Sin datos" : healthMargin > 20 ? "Crecimiento alto" : healthMargin >= 10 ? "Crecimiento medio" : healthMargin > 0 ? "Crecimiento ligero" : healthMargin === 0 ? "Estabilidad" : healthMargin >= -10 ? "Decrecimiento ligero" : healthMargin >= -20 ? "Decrecimiento medio" : "Decrecimiento alto";

  const openingBalanceAtRange = activeAccounts.reduce((sum, account) => sum + Number(account.initial_balance), 0)
    + selected.filter((item) => item.account_id && activeAccountIds.has(item.account_id) && item.movement_date?.slice(0, 10) < startKey)
      .reduce((sum, item) => sum + (item.type === "income" ? 1 : -1) * Number(item.amount), 0);
  const evolutionValues = [openingBalanceAtRange];
  let runningBalance = openingBalanceAtRange;
  chartData.forEach((bucket) => {
    const bucketMovements = periodMovements.filter((item) => {
      if (!item.account_id || !activeAccountIds.has(item.account_id)) return false;
      if (period === "daily") return item.movement_date?.slice(0, 10) === todayKey;
      if (period === "weekly") return item.movement_date?.slice(0, 10) === bucket.key;
      if (period === "monthly") return Math.floor((Number(item.movement_date.slice(8, 10)) - 1) / 7) === Number(bucket.key.slice(5)) - 1;
      return Number(item.movement_date.slice(5, 7)) === Number(bucket.key.slice(6));
    });
    runningBalance += bucketMovements.reduce((sum, item) => sum + (item.type === "income" ? 1 : -1) * Number(item.amount), 0);
    evolutionValues.push(runningBalance);
  });
  const evolutionMin = Math.min(...evolutionValues, 0);
  const evolutionMax = Math.max(...evolutionValues, 1);
  const evolutionRange = Math.max(1, evolutionMax - evolutionMin);
  const evolutionPoints = evolutionValues.map((value, index) => {
    const x = 8 + (index / Math.max(1, evolutionValues.length - 1)) * 284;
    const y = 88 - ((value - evolutionMin) / evolutionRange) * 72;
    return `${x},${y}`;
  }).join(" ");
  const comparisonMax = Math.max(1, income, expenses);

  if (loading) return <FinanceTrackLoader message="Preparando tu panorama financiero" />;
  if (error) return <section className="card"><p>{error}</p><button className="text-button" onClick={() => { setLoading(true); void loadData(); }}>Reintentar</button></section>;

  return (
    <SmartHomeWidgets
      currency={currency}
      period={period}
      periodLabel={periodLabel}
      periodNet={periodNet}
      income={income}
      expenses={expenses}
      accountTotal={accountTotal}
      accounts={allActiveAccounts.map((account) => ({ id: account.id, name: account.name, currency: account.currency, balance: accountBalances[account.id] ?? Number(account.initial_balance) }))}
      recent={recent.map((item) => ({ id: item.id, description: item.description || item.category || "Movimiento", category: item.category || "Sin categoría", date: shortDate(item.movement_date), type: item.type, amount: Number(item.amount) }))}
      trend={sevenDayTrend}
      onPeriodChange={setPeriod}
      veraTitle={periodMovements.length === 0 ? "Todavía no hay datos para este período." : periodNet > 0 ? "Tu balance está en positivo." : periodNet < 0 ? "Tus gastos superan tus ingresos." : "Tu balance está equilibrado."}
      veraDescription={periodMovements.length === 0 ? "Cuando registres ingresos y gastos, vas a tener una lectura basada en tus movimientos." : periodNet > 0 ? "En " + periodLabel + " registraste " + money(periodNet, currency) + " más en ingresos que en gastos." : periodNet < 0 ? "La diferencia entre ingresos y gastos " + periodLabel + " es de " + money(Math.abs(periodNet), currency) + "." : "Tus ingresos y gastos registrados " + periodLabel + " tienen el mismo total."}
      onRefresh={() => { setLoading(true); void loadData(); }}
    />
  );
}
