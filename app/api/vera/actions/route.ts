import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getFinancePlanAccess } from "@/lib/server/gold-access";
import { checkVeraAiEligibility } from "@/lib/server/vera-ai-eligibility";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type MovementProposal = {
  action: "movement.create";
  description: string;
  type: "income" | "expense";
  amount: number;
  currency: string;
  category: string;
  movementDate: string;
};

function todayInArgentina() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function parseAmount(raw: string) {
  const normalized = raw.replace(/\s/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(normalized)) {
    return Number(normalized.replace(/\./g, "").replace(",", "."));
  }
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(normalized)) {
    return Number(normalized.replace(/,/g, ""));
  }
  return Number(normalized.replace(",", "."));
}

function inferCategory(description: string) {
  const value = description.toLocaleLowerCase("es");
  if (/chupet[ií]n|comida|almuerzo|cena|desayuno|super|kiosco|pan|caf[eé]/.test(value)) return "Alimentación";
  if (/taxi|uber|colectivo|tren|subte|nafta|combustible/.test(value)) return "Transporte";
  if (/luz|gas|agua|internet|tel[eé]fono/.test(value)) return "Servicios";
  if (/farmacia|m[eé]dico|salud/.test(value)) return "Salud";
  if (/alquiler|expensas/.test(value)) return "Vivienda";
  return "Otros";
}

function parseMovement(text: string): MovementProposal | null {
  const normalized = text.trim();
  if (!/\b(agreg[aá]|carg[aá]|registr[aá]|anot[aá]|sum[aá]|guard[aá]|cre[aá])\b/i.test(normalized) &&
      !/\b(gast[eé]|pagu[eé]|compr[eé]|cobr[eé]|recib[ií]|ingres[eé])\b/i.test(normalized)) return null;
  const match = normalized.match(/(?:\$\s*|usd\s*|ars\s*)?(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+)(?:\s*(?:ars|usd|eur|pesos?|d[oó]lares?))?/i);
  if (!match?.[1]) return null;
  const amount = parseAmount(match[1]);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999999) return null;

  const lower = normalized.toLocaleLowerCase("es");
  const type: "income" | "expense" = /\b(cobr[eé]|recib[ií]|ingres[eé]|me pagaron|sueldo|ingreso)\b/i.test(lower) ? "income" : "expense";
  const currencyMatch = normalized.match(/\b(usd|us\$|d[oó]lares?|eur|ars|pesos?)\b/i);
  const currency = currencyMatch
    ? (/usd|us\$|d[oó]lares?/i.test(currencyMatch[1]) ? "USD" : /eur/i.test(currencyMatch[1]) ? "EUR" : "ARS")
    : "ARS";
  const amountEnd = (match.index ?? 0) + match[0].length;
  const afterAmount = normalized.slice(amountEnd);
  const conceptMatch = afterAmount.match(/\b(?:en|por|de)\s+(?:un|una|el|la)?\s*([a-záéíóúñ][a-záéíóúñ0-9 -]{1,55}?)(?=[.,;!?]|\s+(?:y|con|para|a)\b|$)/i);
  const beforeAmount = normalized.slice(0, match.index ?? 0)
    .replace(/\b(acabo de|recién|hoy|ayer|gast[eé]|pagu[eé]|compr[eé]|cobr[eé]|recib[ií]|ingres[eé]|agreg[aá]lo|agreg[aá]|carg[aá]|registr[aá]|anot[aá]|guard[aá])\b/gi, " ");
  const description = (conceptMatch?.[1] || beforeAmount)
    .replace(/\b(un|una|el|la|a|movimientos?|movimiento)\b/gi, " ")
    .replace(/[.,;:!?]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!description) return null;
  return {
    action: "movement.create",
    description: description.charAt(0).toLocaleUpperCase("es") + description.slice(1),
    type, amount, currency, category: inferCategory(description), movementDate: todayInArgentina(),
  };
}

function signingSecret() {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_JWT_SECRET || process.env.GEMINI_API_KEY || "";
}

function sign(value: string) {
  return createHmac("sha256", signingSecret()).update(value).digest("base64url");
}

function issueToken(proposal: MovementProposal, userId: string) {
  const payload = Buffer.from(JSON.stringify({ ...proposal, userId, expiresAt: Date.now() + 15 * 60 * 1000, nonce: crypto.randomUUID() })).toString("base64url");
  return payload + "." + sign(payload);
}

function verifyToken(token: string, userId: string): MovementProposal | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !signingSecret()) return null;
  const expected = Buffer.from(sign(payload));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as MovementProposal & { userId: string; expiresAt: number };
    if (decoded.userId !== userId || decoded.expiresAt < Date.now() || decoded.action !== "movement.create" ||
        !Number.isFinite(decoded.amount) || decoded.amount <= 0 ||
        !["ARS", "USD", "EUR"].includes(decoded.currency) ||
        !["income", "expense"].includes(decoded.type) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(decoded.movementDate) ||
        !decoded.description || decoded.description.length > 120) return null;
    return {
      action: decoded.action, description: decoded.description, type: decoded.type,
      amount: decoded.amount, currency: decoded.currency, category: decoded.category,
      movementDate: decoded.movementDate,
    };
  } catch {
    return null;
  }
}

async function authenticate(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return { response: NextResponse.json({ error: "Tu sesión no está disponible." }, { status: 401 }) };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return { response: NextResponse.json({ error: "El servicio financiero no está configurado." }, { status: 503 }) };
  const supabase = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return { response: NextResponse.json({ error: "Tu sesión venció. Volvé a iniciar sesión." }, { status: 401 }) };
  const eligibility = await checkVeraAiEligibility(supabase, data.user.id);
  if (!eligibility.allowed) return { response: NextResponse.json({ error: eligibility.error }, { status: eligibility.status }) };
  const access = await getFinancePlanAccess(supabase, data.user.id);
  if (!access.isPlus) return { response: NextResponse.json({ error: "Agent forma parte de FINANCE PLUS." }, { status: 403 }) };
  return { supabase, userId: data.user.id };
}

export async function POST(request: Request) {
  try {
    const auth = await authenticate(request);
    if ("response" in auth) return auth.response;
    const { supabase, userId } = auth;
    const body = await request.json() as { intent?: unknown; text?: unknown; proposalToken?: unknown };
    if (body.intent === "propose") {
      if (typeof body.text !== "string" || body.text.trim().length < 4 || body.text.length > 2000) {
        return NextResponse.json({ error: "La instrucción no es válida." }, { status: 400 });
      }
      const proposal = parseMovement(body.text);
      if (!proposal) return NextResponse.json({ handled: false });
      if (!signingSecret()) return NextResponse.json({ error: "No está configurada la firma segura de acciones de Agent." }, { status: 503 });
      return NextResponse.json({
        handled: true,
        proposal: {
          ...proposal,
          currencyWasInferred: !/\b(usd|us\$|d[oó]lares?|eur|ars|pesos?)\b/i.test(body.text),
        },
        proposalToken: issueToken(proposal, userId),
      });
    }
    if (body.intent === "execute") {
      if (typeof body.proposalToken !== "string") return NextResponse.json({ error: "La aprobación no es válida." }, { status: 400 });
      const proposal = verifyToken(body.proposalToken, userId);
      if (!proposal) return NextResponse.json({ error: "La propuesta venció o ya no es válida. Volvé a prepararla." }, { status: 409 });

      let { data: workspace, error: workspaceError } = await supabase
        .from("finance_organizer_workspaces").select("id")
        .eq("user_id", userId).eq("workspace_type", "personal").maybeSingle();
      if (workspaceError) throw workspaceError;
      if (!workspace) {
        const created = await supabase.from("finance_organizer_workspaces")
          .insert({ user_id: userId, name: "Personal", workspace_type: "personal", is_default: true })
          .select("id").single();
        if (created.error) throw created.error;
        workspace = created.data;
      }

      const duplicateWindow = new Date(Date.now() - 15 * 60_000).toISOString();
      const { data: duplicate, error: duplicateError } = await supabase.from("movements")
        .select("id").eq("user_id", userId).eq("workspace_id", workspace.id)
        .eq("description", proposal.description).eq("type", proposal.type)
        .eq("amount", proposal.amount).eq("currency", proposal.currency)
        .eq("movement_date", proposal.movementDate).gte("created_at", duplicateWindow).limit(1).maybeSingle();
      if (duplicateError) throw duplicateError;
      if (duplicate) return NextResponse.json({ error: "Parece que este movimiento ya se registró. Revisá Movimientos antes de volver a intentarlo." }, { status: 409 });

      const { data: movement, error } = await supabase.from("movements").insert({
        user_id: userId, workspace_id: workspace.id,
        description: proposal.description, type: proposal.type, amount: proposal.amount,
        currency: proposal.currency, category: proposal.category, movement_date: proposal.movementDate,
        account_id: null, is_automatic: false,
      }).select("id, description, type, amount, currency, category, movement_date").single();
      if (error) throw error;
      return NextResponse.json({ success: true, movement }, { status: 201 });
    }
    return NextResponse.json({ error: "La operación solicitada no está disponible." }, { status: 400 });
  } catch (error) {
    const detail = error as { code?: string; message?: string };
    console.error("[VERA_AGENT_ACTION]", { code: detail.code ?? null, message: detail.message ?? "Unknown error" });
    return NextResponse.json({ error: "No pude completar la operación. No se confirmó ningún cambio." }, { status: 500 });
  }
}
