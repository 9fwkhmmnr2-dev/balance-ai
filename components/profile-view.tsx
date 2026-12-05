
"use client";

import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import AccountSetupReminder from "./account-setup-reminder";
import LogoutButton from "./logout-button";
import LegalConsentSettings from "./legal-consent-settings";
import FinanceAlgorithmPanel from "./finance-algorithm-panel";
import NotificationPreferences from "./notification-preferences";

type Profile = {
  pay_frequency: string;
  typical_income: number | null;
  currency: string;
  country_code?: string | null;
  nationality_code?: string | null;
  default_currency?: string | null;
  favorite_currencies?: string[] | null;
  next_pay_date: string | null;
  income_sources: string[];
  expense_categories: string[];
  protected_reserve_amount: number | null;
  protected_reserve_currency: string | null;
};

type Movement = {
  type: "income" | "expense";
  amount: number;
  currency: string;
  movement_date: string;
};

type Commitment = {
  id: string;
  name: string;
  category: string;
  amount: number;
  currency: string;
  frequency: "weekly" | "monthly" | "yearly";
  due_date: string | null;
};

const frequencies: Record<string, string> = {
  monthly: "Mensualmente",
  biweekly: "Quincenalmente",
  weekly: "Semanalmente",
  daily: "Por día o trabajo",
  variable: "Variable",
  none: "Sin ingresos actualmente",
  not_set: "No configurada"
};


function categoryLabel(value: string) {
  const labels: Record<string, string> = {
    housing: "Vivienda", food: "Alimentación", education: "Educación",
    transport: "Transporte", services: "Servicios", health: "Salud",
    installment: "Cuotas", subscription: "Suscripciones",
    other_essential: "Otros gastos esenciales", other_commitment: "Otro compromiso",
    entertainment: "Entretenimiento", groceries: "Alimentación",
    rent: "Alquiler", utilities: "Servicios",
  };
  return labels[value.trim().toLocaleLowerCase("en")] ?? value.trim();
}

function incomeSourceLabel(value: string) {
  const labels: Record<string, string> = {
    salary: "Sueldo", employment: "Sueldo", freelance: "Trabajo independiente",
    self_employed: "Trabajo independiente", business: "Negocio propio",
    business_income: "Negocio propio", pension: "Jubilación o pensión",
    rental: "Alquileres", investments: "Inversiones",
    family_support: "Ayuda familiar", scholarship: "Beca",
    other: "Otros ingresos", variable: "Ingresos variables",
  };
  return labels[value.trim().toLocaleLowerCase("en")] ?? value.trim();
}

function uniqueLabels(values: string[] | null | undefined, labeler: (value: string) => string) {
  return Array.from(new Set((values ?? []).map(labeler).filter(Boolean)));
}

export default function ProfileView() {
  const [email, setEmail] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [currency, setCurrency] = useState("ARS");
  const [currencies, setCurrencies] = useState<string[]>(["ARS"]);
  const [countryNames, setCountryNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadProfile() {
      try {
        const { data: userData, error: userError } =
          await supabase.auth.getUser();

        if (userError || !userData.user) {
          throw new Error("No pudimos verificar tu sesión.");
        }

        setEmail(userData.user.email ?? "");

        const { data: profileData, error: profileError } =
          await supabase
            .from("financial_profiles")
            .select("*")
            .eq("user_id", userData.user.id)
            .maybeSingle();

        if (profileError) throw profileError;

        setProfile(profileData);
        const { data: commitmentData } = await supabase
          .from("financial_commitments")
          .select("id, name, category, amount, currency, frequency, due_date")
          .eq("user_id", userData.user.id)
          .eq("is_active", true)
          .order("due_date", { ascending: true, nullsFirst: false });
        setCommitments((commitmentData ?? []) as Commitment[]);
        const countryResponse = await fetch("/api/countries");
        if (countryResponse.ok) {
          const countryPayload = await countryResponse.json();
          if (Array.isArray(countryPayload.countries)) {
            setCountryNames(Object.fromEntries(countryPayload.countries.map((item: { code: string; name: string }) => [item.code, item.name])));
          }
        }

        const preferredCurrency = profileData?.default_currency || profileData?.currency || "ARS";
        setCurrency(preferredCurrency);

        const { data, error: movementsError } = await supabase
          .from("movements")
          .select("type, amount, currency, movement_date")
          .eq("user_id", userData.user.id)
          .order("movement_date", { ascending: false });

        if (movementsError) throw movementsError;

        const records = (data ?? []) as Movement[];
        setMovements(records);

        setCurrencies(
          Array.from(
            new Set([
              preferredCurrency,
              ...records.map((item) => item.currency)
            ])
          )
        );
      } catch {
        setError("No pudimos cargar tu perfil. Intentá nuevamente.");
      } finally {
        setLoading(false);
      }
    }

    loadProfile();
  }, []);

  if (loading) {
    return <section className="card">Cargando tu perfil...</section>;
  }

  if (error) {
    return <section className="card">{error}</section>;
  }

  const records = movements.filter(
    (item) => item.currency === currency
  );

  const now = new Date();
  const month = `${now.getFullYear()}-${String(
    now.getMonth() + 1
  ).padStart(2, "0")}`;

  const monthly = records.filter(
    (item) => item.movement_date.slice(0, 7) === month
  );

  const income = monthly
    .filter((item) => item.type === "income")
    .reduce((sum, item) => sum + Number(item.amount), 0);

  const expenses = monthly
    .filter((item) => item.type === "expense")
    .reduce((sum, item) => sum + Number(item.amount), 0);

  const balance = records.reduce(
    (sum, item) =>
      sum + (item.type === "income" ? 1 : -1) * Number(item.amount),
    0
  );

  const format = (amount: number) =>
    new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency,
      maximumFractionDigits: 2
    }).format(amount);

  const veraSummary =
    records.length === 0
      ? "Todavía no tengo movimientos registrados para analizar. Cuando registres tus primeros ingresos y gastos, voy a poder preparar un resumen de tu actividad financiera."
      : income === 0 && expenses === 0
      ? "Tenés movimientos registrados, pero todavía no hay actividad durante este mes. Podés seguir registrando operaciones para mantener actualizado tu panorama."
      : income === 0
      ? `Este mes registraste ${format(expenses)} en gastos y ningún ingreso en ${currency}. Conviene revisar si faltan ingresos por registrar antes de sacar conclusiones sobre tu situación.`
      : expenses > income
      ? `Este mes tus gastos superan tus ingresos registrados por ${format(expenses - income)}. Revisá las categorías de gasto y comprobá que todos los movimientos estén cargados.`
      : `Este mes registraste ${format(income)} en ingresos y ${format(expenses)} en gastos. La diferencia es de ${format(income - expenses)}. Seguí registrando tus movimientos para mantener este análisis actualizado.`;

  return (
    <div>
      <header className="topbar">
        <div>
          <h1 className="page-title">Perfil y configuración</h1>
          <p className="page-subtitle">
            Tu información, preferencias y cuenta de FINANCE.TRACK.
          </p>
          <a className="profile-edit-action" href="/perfil/editar">
            Editar perfil financiero
          </a>
        </div>
      </header>

      <section className="card" style={{ marginBottom: 20 }}>
        <h2 className="section-title">Información de la cuenta</h2>
        <p className="card-label">País de residencia</p>
        <p style={{ fontWeight: 600, marginTop: 7 }}>{countryNames[profile?.country_code ?? ""] || profile?.country_code || "No informado"}</p>
        <p className="card-label" style={{ marginTop: 20 }}>País de origen</p>
        <p style={{ fontWeight: 600, marginTop: 7 }}>{countryNames[profile?.nationality_code ?? ""] || profile?.nationality_code || "No informada"}</p>
        <p className="card-label" style={{ marginTop: 20 }}>Moneda predeterminada</p>
        <p style={{ fontWeight: 600, marginTop: 7 }}>{profile?.default_currency || profile?.currency || "ARS"}</p>
        <p className="card-label">Correo electrónico</p>
        <p style={{ fontWeight: 600, marginTop: 7 }}>{email}</p>
        <p className="card-label" style={{ marginTop: 20 }}>
          Frecuencia de ingresos
        </p>
        <p style={{ fontWeight: 600, marginTop: 7 }}>
          {frequencies[profile?.pay_frequency ?? "not_set"]}
        </p>
        <p className="card-label" style={{ marginTop: 20 }}>
          Ingreso habitual declarado
        </p>
        <p style={{ fontWeight: 600, marginTop: 7 }}>
          {profile?.typical_income
            ? format(Number(profile.typical_income))
            : "No informado"}
        </p>
        <p className="card-label" style={{ marginTop: 20 }}>
          Próximo ingreso esperado
        </p>
        <p style={{ fontWeight: 600, marginTop: 7 }}>
          {profile?.next_pay_date || "No informado"}
        </p>
      </section>

      <section className="card" style={{ marginBottom: 20 }}>
        <h2 className="section-title">Tu estado financiero</h2>

        <label htmlFor="profile-currency">Moneda de visualización</label>
        <select
          id="profile-currency"
          value={currency}
          onChange={(event) => setCurrency(event.target.value)}
          style={{ display: "block", padding: 10, marginTop: 8 }}
        >
          {currencies.map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>

        <div className="stats-grid" style={{ marginTop: 20 }}>
          <article>
            <p className="card-label">Balance neto registrado</p>
            <h2 className="card-value">{format(balance)}</h2>
          </article>
          <article>
            <p className="card-label">Ingresos del mes</p>
            <h2 className="card-value">{format(income)}</h2>
          </article>
          <article>
            <p className="card-label">Gastos del mes</p>
            <h2 className="card-value">{format(expenses)}</h2>
          </article>
        </div>

        <p className="card-note">
          Basado únicamente en los movimientos registrados. No incluye
          saldos iniciales ni cuentas externas.
        </p>
      </section>

      <section className="card" style={{ marginBottom: 20 }}>
        <h2 className="section-title">Hábitos y preferencias</h2>

        <p className="card-label">Fuentes de ingresos</p>
        <p style={{ marginTop: 8, fontSize: 14 }}>
          {uniqueLabels(profile?.income_sources, incomeSourceLabel).join(", ") || "Sin información"}
        </p>

        <p className="card-label" style={{ marginTop: 20 }}>
          Categorías de gastos habituales
        </p>
        <p style={{ marginTop: 8, fontSize: 14 }}>
          {uniqueLabels(profile?.expense_categories, categoryLabel).join(", ") || "Sin información"}
        </p>
      </section>

      <section className="card" style={{ marginBottom: 20 }}>
        <h2 className="section-title">Gastos frecuentes y cuotas</h2>
        {commitments.length === 0 ? (
          <p className="card-note">Todavía no configuraste gastos frecuentes ni cuotas.</p>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            {commitments.map((item) => (
              <div key={item.id} style={{ display: "flex", justifyContent: "space-between", gap: 14, paddingBottom: 10, borderBottom: "1px solid rgba(148,163,184,.16)" }}>
                <div>
                  <strong style={{ fontSize: 14 }}>{item.name}</strong>
                  <p className="card-note" style={{ marginTop: 4 }}>{categoryLabel(item.category)} · {item.frequency === "weekly" ? "Semanal" : item.frequency === "monthly" ? "Mensual" : "Anual"}{item.due_date ? " · Próximo vencimiento: " + item.due_date : ""}</p>
                </div>
                <strong style={{ whiteSpace: "nowrap", fontSize: 14 }}>{new Intl.NumberFormat("es-AR", { style: "currency", currency: item.currency, maximumFractionDigits: 2 }).format(Number(item.amount))}</strong>
              </div>
            ))}
          </div>
        )}
        <p className="card-note" style={{ marginTop: 12 }}>Estos compromisos quedan guardados en tu perfil como referencia para organizar tus próximos gastos.</p>
      </section>

      <section className="card" style={{ marginBottom: 20 }}>
        <h2 className="section-title">Reserva protegida</h2>
        <p className="card-label">
          Importe que querés mantener reservado
        </p>
        <h2 className="card-value" style={{ marginTop: 8 }}>
          {profile?.protected_reserve_amount !== null &&
          profile?.protected_reserve_amount !== undefined
            ? new Intl.NumberFormat("es-AR", {
                style: "currency",
                currency: profile.protected_reserve_currency || profile.currency || "ARS",
                maximumFractionDigits: 2
              }).format(Number(profile.protected_reserve_amount))
            : "Sin configurar"}
        </h2>
        <p className="card-note" style={{ marginTop: 10 }}>
          VERA tendrá en cuenta esta reserva al ayudarte a organizar objetivos y planes de ahorro.
        </p>
      </section>

      <section className="card" id="configuracion" style={{ marginBottom: 20 }}>
        <h2 className="section-title">Configuración</h2>
        <p className="card-note">Administrá tu cuenta, preferencias y condiciones de uso desde un solo lugar.</p>
      </section>
      <AccountSetupReminder />
      <section className="card" style={{ marginBottom: 20 }}>
        <h2 className="section-title" style={{ color: "#F5F3EF" }}>Cuenta y sesión</h2>
        <p className="card-note" style={{ marginBottom: 14 }}>Cerrá tu sesión de FINANCE.TRACK desde acá.</p>
        <LogoutButton />
      </section>
      <section className="card" style={{ marginBottom: 20 }}>
        <h2 className="section-title" style={{ color: "#F5F3EF" }}>FINANCE: ALGORITHM</h2>
        <p className="card-note" style={{ marginBottom: 14 }}>Sistema transversal de señales y coordinación de experiencias de FINANCE.TRACK.</p>
        <FinanceAlgorithmPanel />
      </section>
      <section className="card" style={{ marginBottom: 20 }}>
        <h2 className="section-title" style={{ color: "#F5F3EF" }}>Notificaciones y comunicación</h2>
        <p className="card-note" style={{ marginBottom: 14 }}>Elegí qué avisos querés recibir y cómo comunicarte con FINANCE.TRACK.</p>
        <NotificationPreferences />
      </section>
      <LegalConsentSettings />
    </div>
  );
}
