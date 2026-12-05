import { NextResponse } from "next/server";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getFinancePlanAccess } from "@/lib/server/gold-access";
import { checkVeraAiEligibility } from "@/lib/server/vera-ai-eligibility";
import { interpretVeraAgentIntent, type VeraIntentInterpretation } from "@/lib/server/vera-intent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type MovementCreate = { action: "movement.create"; description: string; type: "income" | "expense"; amount: number; currency: string; category: string; date: string; accountId: string | null };
type MovementBatchCreate = { action: "movement.batch.create"; movements: MovementCreate[] };
type AgentBatchCreate = { action: "agent.batch.create"; items: Array<MovementCreate | GoalCreateWithContribution | OrganizerTaskCreate | OrganizerTaskUpdate> };
type GoalCreate = { action: "goal.create"; title: string; targetAmount: number; currency: string; targetDate: string | null };
type GoalContribution = { action: "goal.contribution"; goalId: string; goalTitle: string; amount: number; currency: string; date: string; note: string };
type GoalCreateWithContribution = { action: "goal.create_with_contribution"; title: string; targetAmount: number; currency: string; targetDate: string | null; contributionAmount: number; contributionCurrency: string; contributionDate: string };
type OrganizerEvent = { action: "organizer.event.create"; title: string; eventType: "income" | "expense"; amount: number; currency: string; category: string; date: string; notes: string };
type OrganizerTaskCreate = { action: "organizer.task.create"; workspaceId: string; title: string; description: string | null; dueDate: string | null; priority: "low" | "normal" | "high" };
type OrganizerTaskUpdate = { action: "organizer.task.update"; workspaceId: string; taskId: string; taskTitle: string; status?: "pending" | "in_progress" | "completed" | "cancelled"; dueDate?: string | null; title?: string; description?: string | null; priority?: "low" | "normal" | "high" };
type OrganizerEventUpdate = { action: "organizer.event.update"; workspaceId: string; eventId: string; eventTitle: string; previousDate: string; dueDate?: string; status?: "cancelled" };
type DocumentRow = { date: string; description: string; amount: number; currency: string; type: "income" | "expense"; category: string };
type DocumentBatch = { action: "document.movements.import"; transactions: DocumentRow[] };
type PlanListAdd = { action:"plan.list.add"; item:{id:number;name:string;quantity:number;unit:string;checked:boolean} };
type PlanListRemove = { action:"plan.list.remove"; itemId:number; itemName:string };
type PlanListUpdate = { action:"plan.list.update"; itemId:number; itemName:string; quantity?:number; referencePrice?:number };
type PlanBasketCreate = { action:"plan.basket.create"; name:string; currency:string; items:Array<{id:number;name:string;quantity:number;unit:string;ean?:string;store:string;unitPrice:number;sourceUrl:string;lineTotal:number}>; total:number };
type PlanBasketUpdate = { action:"plan.basket.update"; id:string; name:string; currency:string; changeSummary:string; items:Array<{id:number;name:string;quantity:number;unit:string;ean?:string;store:string;unitPrice:number;sourceUrl:string;lineTotal:number}>; total:number };
type Proposal = MovementCreate | MovementBatchCreate | AgentBatchCreate | GoalCreate | GoalContribution | GoalCreateWithContribution | OrganizerEvent | OrganizerTaskCreate | OrganizerTaskUpdate | OrganizerEventUpdate | DocumentBatch | PlanListAdd | PlanListRemove | PlanListUpdate | PlanBasketCreate | PlanBasketUpdate;

function argentinaToday() {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const v = Object.fromEntries(p.map(x => [x.type, x.value]));
  return `${v.year}-${v.month}-${v.day}`;
}
function parseAmount(raw: string) {
  const n = raw.replace(/\s/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(n)) return Number(n.replace(/\./g, "").replace(",", "."));
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(n)) return Number(n.replace(/,/g, ""));
  return Number(n.replace(",", "."));
}
function extractAmount(text: string) {
  const m = text.match(/(?:\$\s*|usd\s*|ars\s*)?(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+)(?:\s*(?:ars|usd|eur|pesos?|d[oó]lares?))?/i);
  if (!m) return null;
  const amount = parseAmount(m[1]);
  return Number.isFinite(amount) && amount > 0 && amount <= 999999999999 ? amount : null;
}
function currencyOf(text: string) {
  const m = text.match(/\b(usd|us\$|d[oó]lares?|eur|ars|pesos?)\b/i);
  if (!m) return "ARS";
  return /usd|us\$|d[oó]lares?/i.test(m[1]) ? "USD" : /eur/i.test(m[1]) ? "EUR" : "ARS";
}
function categoryOf(text: string) {
  const s = text.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/comida|almuerzo|cena|super|supermercado|kiosco|pan|cafe|almacen/.test(s)) return "Alimentación";
  if (/taxi|uber|colectivo|tren|subte|nafta|transporte/.test(s)) return "Transporte";
  if (/luz|gas|agua|internet|telefono/.test(s)) return "Servicios";
  if (/farmacia|medic|salud/.test(s)) return "Salud";
  if (/alquiler|expensas/.test(s)) return "Vivienda";
  return "Otros";
}
function parseDate(text: string) {
  const iso = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) return validDate(iso[1]) ? iso[1] : null;
  const written = text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").match(/\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+(?:de\s+)?(20\d{2})\b/i);
  if (written) {
    const months:Record<string,string>={enero:"01",febrero:"02",marzo:"03",abril:"04",mayo:"05",junio:"06",julio:"07",agosto:"08",septiembre:"09",setiembre:"09",octubre:"10",noviembre:"11",diciembre:"12"};
    const date=written[3]+"-"+months[written[2].toLowerCase()]+"-"+written[1].padStart(2,"0");
    return validDate(date) ? date : null;
  }
  const short = text.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (short) {
    const year = short[3] ? (short[3].length === 2 ? "20" + short[3] : short[3]) : argentinaToday().slice(0,4);
    const date=`${year}-${short[2].padStart(2,"0")}-${short[1].padStart(2,"0")}`;
    return validDate(date) ? date : null;
  }
  return null;
}
function parseRelativeGoalDate(text: string) {
  const match=text.match(/\b(?:dentro de|en)\s+(un|una|1|dos|2|tres|3|cuatro|4|cinco|5|seis|6|siete|7|ocho|8|nueve|9|diez|10|once|11|doce|12)\s+mes(?:es)?\b/i);
  if(!match) return null;
  const monthWords: Record<string,number>={un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10,once:11,doce:12};
  const months=Number(match[1])||monthWords[match[1].toLocaleLowerCase("es")];
  if(!months) return null;
  const [year,month,day]=argentinaToday().split("-").map(Number);
  const targetMonth=month-1+months;
  const targetYear=year+Math.floor(targetMonth/12);
  const normalizedMonth=targetMonth%12;
  const lastDay=new Date(Date.UTC(targetYear,normalizedMonth+1,0)).getUTCDate();
  return String(targetYear)+"-"+String(normalizedMonth+1).padStart(2,"0")+"-"+String(Math.min(day,lastDay)).padStart(2,"0");
}
function validDate(s: string | null): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === s;
}
function parseMovement(text: string): MovementCreate | null {
  const canonical=text.match(/^registrar\s+(gasto|ingreso)\s+de\s+([0-9.,]+)\s+(ARS|USD|EUR)\s+(?:en|por)\s+(.+?)(?:\s+(20\d{2}-\d{2}-\d{2}))?$/i);
  if(canonical) {
    const description=canonical[4].trim().replace(/[.,;!?]+$/,"").slice(0,120);
    const amount=parseAmount(canonical[2]);
    if(description && Number.isFinite(amount) && amount>0) return {action:"movement.create",description:description.charAt(0).toLocaleUpperCase("es")+description.slice(1),type:canonical[1].toLocaleLowerCase("es")==="ingreso"?"income":"expense",amount,currency:canonical[3].toUpperCase(),category:categoryOf(description),date:canonical[5]||argentinaToday(),accountId:null};
  }
  if (!/\b(agreg(?:ar|a|á)|carg(?:ar|a|á)|registr(?:ar|a|á)|anot(?:ar|a|á)|sum(?:ar|a|á)|guard(?:ar|a|á)|cre(?:ar|a|á)|gast(?:ar|é|e)|pag(?:ar|ué|ue)|compr(?:ar|é|e)|cobr(?:ar|é|e)|recib(?:ir|í|i)|ingres(?:ar|é|e))\b/i.test(text)) return null;
  const amount = extractAmount(text);
  if (!amount) return null;
  const type = /\b(cobr[eé]|recib[ií]|ingres[eé]|me pagaron|sueldo|ingreso)\b/i.test(text) ? "income" : "expense";
  const after = text.replace(/\b(quiero|quisiera|agreg(?:ar|a|á)|carg(?:ar|a|á)|registr(?:ar|a|á)|anot(?:ar|a|á)|gast(?:ar|é|e)|pag(?:ar|ué|ue)|compr(?:ar|é|e)|cobr(?:ar|é|e)|recib(?:ir|í|i)|ingres(?:ar|é|e)|gasto|hoy|ayer|acabo de|reci[eé]n)\b/gi, " ");
  const amountMatch = after.match(/(?:\$\s*|usd\s*|ars\s*)?(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+)(?:\s*(?:ars|usd|eur|pesos?|d[oó]lares?))?/i);
  const before = amountMatch ? after.slice(0, amountMatch.index) : after;
  const afterAmount = amountMatch ? after.slice((amountMatch.index ?? 0) + amountMatch[0].length) : "";
  const desc = (afterAmount.match(/\b(?:en|por|de)\s+(?:un|una|el|la)?\s*([a-záéíóúñ][a-záéíóúñ0-9 -]{1,55}?)(?=[.,;!?]|\s+(?:y|con|para)\b|$)/i)?.[1] || before)
    .replace(/\b(un|una|el|la|movimiento|movimientos)\b/gi," ").replace(/[.,;:!?]/g," ").replace(/\s+/g," ").trim().slice(0,120);
  if (!desc) return null;
  return { action:"movement.create", description:desc.charAt(0).toLocaleUpperCase("es")+desc.slice(1), type, amount, currency:currencyOf(text), category:categoryOf(desc), date:parseDate(text) || argentinaToday(), accountId:null };
}
function canonicalMoney(value:string): {amount:number;currency:string}|null {
  const normalized=value.replace(/\s+/g," ").trim();
  const match=normalized.match(/\b(USD|US\$|ARS|EUR)\s*\$?\s*([0-9][0-9.,]*)\b/i)
    || normalized.match(/\$?\s*([0-9][0-9.,]*)\s*(USD|US\$|ARS|EUR)\b/i);
  if(!match) return null;
  const currency=(match[1].match(/^(USD|US\$|ARS|EUR)$/i)?match[1]:match[2]).toUpperCase().replace("US$","USD");
  const rawAmount=match[1].match(/^[0-9]/)?match[1]:match[2];
  const amount=parseAmount(rawAmount);
  return Number.isFinite(amount)&&amount>0?{amount,currency}:null;
}
function parseCanonicalGoalCreate(value:string): {title:string;targetAmount:number;currency:string;targetDate:string|null}|null {
  const normalized=value.trim().replace(/[.!?]+$/,"");
  if(!/^crear\s+(?:un\s+)?objetivo\b/i.test(normalized)) return null;
  const money=canonicalMoney(normalized);
  if(!money) return null;
  const dateMatch=normalized.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const targetDate=dateMatch?.[1]||null;
  if(targetDate&&!validDate(targetDate)) return null;
  const moneyIndex=normalized.search(/\b(?:USD|US\$|ARS|EUR)\s*\$?\s*[0-9]|\$?\s*[0-9][0-9.,]*\s*(?:USD|US\$|ARS|EUR)\b/i);
  if(moneyIndex<0) return null;
  let title=normalized.slice(normalized.toLocaleLowerCase("es").indexOf("objetivo")+8,moneyIndex);
  title=title.replace(/\b(?:por|de|para|con\s+fecha|fecha\s+objetivo|hasta|antes\s+de\s+junio)\b/gi," ").replace(/\b20\d{2}-\d{2}-\d{2}\b/g," ").replace(/[,:;]+/g," ").replace(/\s+/g," ").trim();
  title=title.replace(/^(?:para\s+)?(?:una?|el|la)\s+/i,"").replace(/^[“"]|[”"]$/g,"").trim().slice(0,80);
  if(!title) return null;
  return {title,targetAmount:money.amount,currency:money.currency,targetDate};
}
function parseCanonicalGoalContribution(value:string, fallbackTitle:string): {amount:number;currency:string}|null {
  const normalized=value.trim().replace(/[.!?]+$/,"");
  if(!/^registrar\s+(?:un\s+)?aporte\b/i.test(normalized)) return null;
  const money=canonicalMoney(normalized);
  if(!money) return null;
  const lower=normalized.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  const refersToNewGoal=/\b(?:ese|el mismo|dicho|reci[eé]n creado|nuevo)\s+objetivo\b|\bobjetivo\s+(?:reci[eé]n creado|nuevo)\b|\bal\s+objetivo\s+ese objetivo\b/i.test(lower);
  const explicitTitle=lower.match(/\bal\s+objetivo\s+(.+)$/i)?.[1]?.trim();
  const normalize=(v:string)=>v.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
  if(!refersToNewGoal && (!explicitTitle || normalize(explicitTitle)!==normalize(fallbackTitle))) return null;
  return money;
}
function parseDirectGoalAndContribution(text:string): VeraIntentInterpretation | null {
  // Fallback determinístico solo para la combinación objetivo + aporte.
  // Si hay otra clase de acción, se conserva la lista completa del intérprete.
  if(/\b(gast[eé]|pagu[eé]|compr[eé]|cobr[eé]|me entr[oó]|me pagaron|ingreso|movimiento|tarea|recordatorio|evento|lista de compras|plan ahorro|canasta)\b/i.test(text)) return null;
  if(!/\bcre(?:a|á|ar)\s+(?:un\s+)?objetivo\b/i.test(text) ||
     !/\b(?:aporte|aportar|hac(?:e|é)r?\s+un\s+aporte)\b/i.test(text)) return null;
  const goalMatch=text.match(/\bobjetivo(?:\s+de)?\s+(.+?)(?=,\s*(?:antes|para|con\s+fecha)|\s+y\s+(?:hac(?:e|é)|registr(?:a|á)|agreg(?:a|á)|sum(?:a|á))\s+(?:un\s+)?aporte|$)/i);
  if(!goalMatch?.[1]) return null;
  const goalPart=goalMatch[1].trim();
  const goalMoney=canonicalMoney(goalPart);
  const titleMatch=goalPart.match(/\bpara\s+(?:un|una|el|la)?\s*(.+)$/i);
  if(!goalMoney || !titleMatch?.[1]) return null;
  const title=titleMatch[1].replace(/[,.!?]+$/,"").trim().slice(0,80);
  if(!title) return null;
  const contributionPart=text.match(/\baporte(?:\s+inicial)?\s+(?:de\s+)?(.+?)(?:\s+a\s+ese\s+objetivo\b|\s+al\s+objetivo\b|$)/i)?.[1];
  if(!contributionPart) return null;
  const contributionMoney=canonicalMoney(contributionPart);
  if(!contributionMoney) return null;
  if(goalMoney.currency!==contributionMoney.currency) return null;
  const today=argentinaToday();
  const month=Number(today.slice(5,7));
  const year=Number(today.slice(0,4));
  const explicitDate=parseDate(text);
  const targetDate=explicitDate || (/\bantes\s+de\s+junio\b/i.test(text) ? `${year+(month>=6?1:0)}-05-31` : null);
  if(targetDate && !validDate(targetDate)) return null;
  const contributionSource=text.match(/\b(?:y\s+)?(?:hac(?:e|é)|registr(?:a|á)|agreg(?:a|á))\s+(?:un\s+)?aporte[\s\S]*$/i)?.[0] || text;
  return {
    intent:"action",
    actions:[
      {sourceText:goalMatch[0],canonicalInstruction:`Crear objetivo ${title} por ${goalMoney.amount} ${goalMoney.currency}${targetDate ? " "+targetDate : ""}`,category:null},
      {sourceText:contributionSource,canonicalInstruction:`Registrar aporte de ${contributionMoney.amount} ${contributionMoney.currency} al objetivo ese objetivo`,category:null}
    ],
    clarification:null
  };
}
function parseCanonicalOrganizerTaskUpdate(value:string): {title:string;status?:"pending"|"in_progress"|"completed"|"cancelled";dueDate?:string|null;priority?:"low"|"normal"|"high"}|null {
  const normalized=value.trim().replace(/[.!?]+$/,"");
  if(!/^actualizar\s+tarea\s+/i.test(normalized)) return null;
  let rest=normalized.replace(/^actualizar\s+tarea\s+/i,"").trim();
  const result:{title:string;status?:"pending"|"in_progress"|"completed"|"cancelled";dueDate?:string|null;priority?:"low"|"normal"|"high"}={title:""};
  const date=rest.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if(date){if(!validDate(date[1])) return null;result.dueDate=date[1];rest=rest.replace(date[0]," ");}
  const status=rest.match(/\b(?:estado\s+)?(pendiente|en curso|completada?|terminada?|finalizada?|cancelada?)\b/i);
  if(status){const v=status[1].toLocaleLowerCase("es");result.status=v==="pendiente"?"pending":v==="en curso"?"in_progress":/cancel/.test(v)?"cancelled":"completed";rest=rest.replace(status[0]," ");}
  const priority=rest.match(/\bprioridad\s+(alta|normal|media|baja)\b/i);
  if(priority){const v=priority[1].toLocaleLowerCase("es");result.priority=v==="alta"?"high":v==="baja"?"low":"normal";rest=rest.replace(priority[0]," ");}
  result.title=rest.replace(/\bfecha\b/gi," ").replace(/\s+/g," ").replace(/^[,;: -]+|[,;: -]+$/g,"").trim();
  return result.title.length>0 && (result.status!==undefined||result.dueDate!==undefined||result.priority!==undefined)?result:null;
}
function parseCanonicalOrganizerTaskCreate(value:string): {title:string;dueDate:string|null;priority:"low"|"normal"|"high"}|null {
  const normalized=value.trim().replace(/[.!?]+$/,"");
  if(!/^crear\s+tarea\s+para\s+/i.test(normalized)) return null;
  let rest=normalized.replace(/^crear\s+tarea\s+para\s+/i,"").trim();
  let dueDate:string|null=null;
  const date=rest.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if(date){if(!validDate(date[1])) return null; dueDate=date[1]; rest=rest.replace(date[0]," ");}
  let priority:"low"|"normal"|"high"="normal";
  if(/\bprioridad\s+alta\b/i.test(rest)){priority="high";rest=rest.replace(/\bprioridad\s+alta\b/i," ");}
  else if(/\bprioridad\s+baja\b/i.test(rest)){priority="low";rest=rest.replace(/\bprioridad\s+baja\b/i," ");}
  else rest=rest.replace(/\bprioridad\s+normal\b/i," ");
  const title=rest.replace(/\s+/g," ").trim().slice(0,140);
  return title?{title,dueDate,priority}:null;
}
function parseCanonicalOrganizerEventUpdate(value:string): {title:string;dueDate:string}|{title:string;cancelled:true}|null {
  const normalized=value.trim().replace(/[.!?]+$/,"");
  const cancel=normalized.match(/^cancelar\s+(?:el\s+)?evento\s+(.+)$/i);
  if(cancel) {
    const title=cancel[1].trim().replace(/^["“]|["”]$/g,"").trim();
    return title.length>0&&title.length<=120?{title,cancelled:true}:null;
  }
  const reschedule=normalized.match(/^reprogramar\s+(?:el\s+)?evento\s+(.+?)\s+para\s+(20\d{2}-\d{2}-\d{2})$/i);
  if(reschedule) {
    const title=reschedule[1].trim().replace(/^["“]|["”]$/g,"").trim();
    if(!title||title.length>120||!validDate(reschedule[2])) return null;
    return {title,dueDate:reschedule[2]};
  }
  return null;
}
function signingSecret() { return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_JWT_SECRET || process.env.GEMINI_API_KEY || ""; }
function sign(v: string) { return createHmac("sha256", signingSecret()).update(v).digest("base64url"); }
function issueToken(proposal: Proposal, userId: string) {
  const payload = Buffer.from(JSON.stringify({ proposal, userId, expiresAt:Date.now()+15*60_000, nonce:crypto.randomUUID() })).toString("base64url");
  return payload+"."+sign(payload);
}
function verifyToken(token: string, userId: string): Proposal | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !signingSecret()) return null;
  const expected=Buffer.from(sign(payload)), received=Buffer.from(signature);
  if(expected.length!==received.length || !timingSafeEqual(expected,received)) return null;
  try {
    const data=JSON.parse(Buffer.from(payload,"base64url").toString("utf8")) as {proposal:Proposal;userId:string;expiresAt:number};
    if(data.userId!==userId || data.expiresAt<Date.now() || !data.proposal || typeof data.proposal!=="object") return null;
    const p=data.proposal;
     if(p.action==="agent.batch.create") return Array.isArray(p.items) && p.items.length>=2 && p.items.length<=20 && p.items.every(item=>{
       if(item?.action==="movement.create") return typeof item.description==="string" && item.description.length>0 && item.description.length<=120 && ["income","expense"].includes(item.type) && Number.isFinite(item.amount) && item.amount>0 && ["ARS","USD","EUR"].includes(item.currency) && validDate(item.date) && typeof item.category==="string" && item.category.length>0 && item.accountId===null;
       if(item?.action==="goal.create_with_contribution") return typeof item.title==="string" && item.title.trim().length>0 && item.title.length<=80 && Number.isFinite(item.targetAmount) && item.targetAmount>0 && Number.isFinite(item.contributionAmount) && item.contributionAmount>0 && ["ARS","USD","EUR"].includes(item.currency) && item.currency===item.contributionCurrency && (item.targetDate===null || validDate(item.targetDate)) && validDate(item.contributionDate);
       if(item?.action==="organizer.task.create") return /^[0-9a-f-]{36}$/i.test(item.workspaceId) && typeof item.title==="string" && item.title.trim().length>0 && item.title.length<=140 && (item.description===null || (typeof item.description==="string" && item.description.length<=1000)) && (item.dueDate===null || validDate(item.dueDate)) && ["low","normal","high"].includes(item.priority);
       if(item?.action==="organizer.task.update") return /^[0-9a-f-]{36}$/i.test(item.workspaceId) && /^[0-9a-f-]{36}$/i.test(item.taskId) && typeof item.taskTitle==="string" && item.taskTitle.length>0 && (item.status===undefined || ["pending","in_progress","completed","cancelled"].includes(item.status)) && (item.dueDate===undefined || item.dueDate===null || validDate(item.dueDate)) && (item.priority===undefined || ["low","normal","high"].includes(item.priority)) && (item.status!==undefined || item.dueDate!==undefined || item.priority!==undefined);
       return false;
     }) ? p : null;
     if(p.action==="movement.batch.create") return Array.isArray(p.movements) && p.movements.length>=2 && p.movements.length<=20 && p.movements.every(m=>m && m.action==="movement.create" && m.amount>0 && ["ARS","USD","EUR"].includes(m.currency) && validDate(m.date) && !!m.description && m.description.length<=120 && ["income","expense"].includes(m.type) && !!m.category && m.accountId===null) ? p : null;
     if(p.action==="movement.create") return p.amount>0 && ["ARS","USD","EUR"].includes(p.currency) && validDate(p.date) && !!p.description && (p.accountId===null || /^[0-9a-f-]{36}$/i.test(p.accountId)) ? p : null;
    if(p.action==="goal.create_with_contribution") return p.targetAmount>0 && p.contributionAmount>0 && ["ARS","USD","EUR"].includes(p.currency) && p.currency===p.contributionCurrency && p.title.trim().length>0 && (p.targetDate===null || validDate(p.targetDate)) && validDate(p.contributionDate) ? p : null;
    if(p.action==="goal.create") return p.targetAmount>0 && ["ARS","USD","EUR"].includes(p.currency) && p.title.trim().length>0 && (p.targetDate===null || validDate(p.targetDate)) ? p : null;
    if(p.action==="goal.contribution") return /^[0-9a-f-]{36}$/i.test(p.goalId) && p.amount>0 && ["ARS","USD","EUR"].includes(p.currency) && validDate(p.date) ? p : null;
    if(p.action==="organizer.event.create") return p.title.trim().length>0 && p.title.length<=120 && p.amount>0 && ["ARS","USD","EUR"].includes(p.currency) && validDate(p.date) ? p : null;
    if(p.action==="organizer.event.update") return /^[0-9a-f-]{36}$/i.test(p.workspaceId) && /^[0-9a-f-]{36}$/i.test(p.eventId) && typeof p.eventTitle==="string" && p.eventTitle.trim().length>0 && p.eventTitle.length<=120 && validDate(p.previousDate) && ((p.dueDate!==undefined && validDate(p.dueDate) && p.status===undefined) || (p.status==="cancelled" && p.dueDate===undefined)) ? p : null;
    if(p.action==="organizer.task.create") return /^[0-9a-f-]{36}$/i.test(p.workspaceId) && p.title.trim().length>0 && p.title.length<=140 && (p.description===null || (typeof p.description==="string" && p.description.length<=1000)) && (p.dueDate===null || validDate(p.dueDate)) && ["low","normal","high"].includes(p.priority) ? p : null;
    if(p.action==="organizer.task.update") return /^[0-9a-f-]{36}$/i.test(p.workspaceId) && /^[0-9a-f-]{36}$/i.test(p.taskId) && !!p.taskTitle && (p.status===undefined || ["pending","in_progress","completed","cancelled"].includes(p.status)) && (p.dueDate===undefined || p.dueDate===null || validDate(p.dueDate)) && (p.title===undefined || (p.title.trim().length>0 && p.title.length<=140)) && (p.description===undefined || p.description===null || p.description.length<=1000) && (p.priority===undefined || ["low","normal","high"].includes(p.priority)) && (p.status!==undefined || p.dueDate!==undefined || p.title!==undefined || p.description!==undefined || p.priority!==undefined) ? p : null;
    if(p.action==="document.movements.import") return Array.isArray(p.transactions) && p.transactions.length>0 && p.transactions.length<=20 && p.transactions.every(r=>validDate(r.date) && !!r.description && r.description.length<=180 && Number.isFinite(r.amount) && r.amount>0 && /^[A-Z]{3}$/.test(r.currency) && ["income","expense"].includes(r.type) && !!r.category) ? p : null;
    if(p.action==="plan.list.add") return Number.isSafeInteger(p.item.id) && p.item.id>0 && p.item.name.trim().length>0 && p.item.name.length<=100 && Number.isInteger(p.item.quantity) && p.item.quantity>0 && p.item.quantity<=999 ? p : null;
    if(p.action==="plan.list.remove") return Number.isSafeInteger(p.itemId) && p.itemId>0 && !!p.itemName ? p : null;
    if(p.action==="plan.list.update") return Number.isSafeInteger(p.itemId) && p.itemId>0 && !!p.itemName && (p.quantity===undefined || (Number.isInteger(p.quantity)&&p.quantity>0&&p.quantity<=999)) && (p.referencePrice===undefined || (Number.isFinite(p.referencePrice)&&p.referencePrice>=0)) ? p : null;
    if(p.action==="plan.basket.create"||p.action==="plan.basket.update") return (p.action!=="plan.basket.update"||(/^[0-9a-f-]{36}$/i.test(p.id)&&!!p.changeSummary&&p.changeSummary.length<=180)) && !!p.name && p.name.length<=80 && /^[A-Z]{3}$/.test(p.currency) && p.items.length>0 && p.items.length<=100 && p.items.every(i=>Number.isInteger(i.quantity)&&i.quantity>0&&Number.isFinite(i.unitPrice)&&i.unitPrice>=0&&!!i.name&&!!i.store) && Number.isFinite(p.total)&&p.total>=0 ? p : null;
    return null;
  } catch { return null; }
}
async function authenticate(request: Request) {
  const authorization=request.headers.get("authorization")||"", token=authorization.startsWith("Bearer ")?authorization.slice(7):"";
  if(!token) return {response:NextResponse.json({error:"Tu sesión no está disponible."},{status:401})};
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!url||!key) return {response:NextResponse.json({error:"El servicio financiero no está configurado."},{status:503})};
  const supabase=createClient(url,key,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const {data,error}=await supabase.auth.getUser(token);
  if(error||!data.user) return {response:NextResponse.json({error:"Tu sesión venció. Volvé a iniciar sesión."},{status:401})};
  const eligibility=await checkVeraAiEligibility(supabase,data.user.id);
  if(!eligibility.allowed) return {response:NextResponse.json({error:eligibility.error},{status:eligibility.status})};
  const access=await getFinancePlanAccess(supabase,data.user.id);
  if(!access.isPlus) return {response:NextResponse.json({error:"Agent forma parte de FINANCE PLUS."},{status:403})};
  return {supabase,userId:data.user.id};
}
async function activeOrganizerWorkspace(supabase:any,userId:string) {
  const {data:preferences,error:preferenceError}=await supabase.from("finance_organizer_preferences").select("active_workspace_id").eq("user_id",userId).maybeSingle();
  if(preferenceError) throw preferenceError;
  if(preferences?.active_workspace_id) {
    const {data:workspace,error}=await supabase.from("finance_organizer_workspaces").select("id").eq("id",preferences.active_workspace_id).eq("user_id",userId).maybeSingle();
    if(error) throw error;
    if(workspace) return workspace.id as string;
  }
  return personalWorkspace(supabase,userId);
}
async function personalWorkspace(supabase:any,userId:string) {
  const {data,error}=await supabase.from("finance_organizer_workspaces").select("id").eq("user_id",userId).eq("workspace_type","personal").maybeSingle();
  if(error) throw error;
  if(data) return data.id as string;
  const created=await supabase.from("finance_organizer_workspaces").insert({user_id:userId,name:"Personal",workspace_type:"personal",is_default:true}).select("id").single();
  if(created.error) throw created.error;
  return created.data.id as string;
}

function describeProposal(proposal: Proposal): { label: string; fields: Array<{ label: string; value: string }> } {
  if(proposal.action==="agent.batch.create") {
    const fields=proposal.items.flatMap((item,index)=>{
      const detail=describeProposal(item as Proposal);
      return [{label:`Acción ${index+1}`,value:detail.label},...detail.fields];
    });
    return {label:proposal.items.every(item=>item.action==="organizer.task.update")?`Actualizar ${proposal.items.length} tareas del Organizador`:`Preparar ${proposal.items.length} acciones coordinadas`,fields};
  }
  const label=proposal.action==="movement.batch.create"?`Registrar ${proposal.movements.length} movimientos`:proposal.action==="organizer.task.create"?"Crear tarea en Organizador":proposal.action==="organizer.task.update"?"Actualizar tarea en Organizador":proposal.action==="movement.create"?(proposal.type==="income"?"Registrar ingreso":"Registrar gasto"):proposal.action==="goal.create_with_contribution"?"Crear objetivo y registrar aporte inicial":proposal.action==="goal.create"?"Crear objetivo":proposal.action==="goal.contribution"?"Registrar aporte a objetivo":proposal.action==="document.movements.import"?"Importar movimientos del documento":proposal.action==="plan.list.add"?"Agregar producto a Plan ahorro":proposal.action==="plan.list.remove"?"Quitar producto de Plan ahorro":proposal.action==="plan.list.update"?"Actualizar producto de Plan ahorro":proposal.action==="plan.basket.create"?"Guardar simulación de canasta":proposal.action==="plan.basket.update"?"Actualizar canasta guardada":proposal.action==="organizer.event.update"?(proposal.status==="cancelled"?"Cancelar evento del Organizador":"Reprogramar evento del Organizador"):"Crear evento en Organizador";
  let fields: Array<{label:string;value:string}>;
  switch(proposal.action) {
    case "movement.batch.create":
      fields=proposal.movements.flatMap((movement,index)=>[{label:`Movimiento ${index+1}`,value:movement.type==="income"?"Ingreso":"Gasto"},{label:"Concepto",value:movement.description},{label:"Importe",value:`${movement.amount} ${movement.currency}`},{label:"Categoría",value:movement.category},{label:"Fecha",value:movement.date}]);
      break;
    case "organizer.task.create":
      fields=[{label:"Tarea",value:proposal.title},{label:"Fecha límite",value:proposal.dueDate||"Sin fecha"},{label:"Prioridad",value:proposal.priority==="high"?"Alta":proposal.priority==="low"?"Baja":"Normal"},{label:"Espacio",value:"Organizador"}];
      break;
    case "organizer.task.update":
      fields=[{label:"Tarea",value:proposal.taskTitle},...(proposal.status!==undefined?[{label:"Estado",value:proposal.status==="completed"?"Completada":proposal.status==="in_progress"?"En curso":proposal.status==="pending"?"Pendiente":"Cancelada"}]:[]),...(proposal.dueDate!==undefined?[{label:"Fecha límite",value:proposal.dueDate||"Sin fecha"}]:[]),...(proposal.priority!==undefined?[{label:"Prioridad",value:proposal.priority==="high"?"Alta":proposal.priority==="low"?"Baja":"Normal"}]:[])];
      break;
    case "movement.create":
      fields=[{label:"Concepto",value:proposal.description},{label:"Tipo",value:proposal.type==="income"?"Ingreso":"Gasto"},{label:"Importe",value:`${proposal.amount} ${proposal.currency}`},{label:"Categoría",value:proposal.category},{label:"Cuenta",value:proposal.accountId?"Efectivo":"Sin cuenta asignada"},{label:"Fecha",value:proposal.date}];
      break;
    case "goal.create":
      fields=[{label:"Objetivo",value:proposal.title},{label:"Meta",value:`${proposal.targetAmount} ${proposal.currency}`},{label:"Fecha objetivo",value:proposal.targetDate||"Sin fecha"}];
      break;
    case "goal.create_with_contribution":
      fields=[{label:"Objetivo",value:proposal.title},{label:"Meta",value:String(proposal.targetAmount)+" "+proposal.currency},{label:"Fecha objetivo",value:proposal.targetDate||"Sin fecha"},{label:"Aporte inicial",value:String(proposal.contributionAmount)+" "+proposal.contributionCurrency},{label:"Fecha del aporte",value:proposal.contributionDate}];
      break;
    case "goal.contribution":
      fields=[{label:"Objetivo",value:proposal.goalTitle},{label:"Aporte",value:`${proposal.amount} ${proposal.currency}`},{label:"Fecha",value:proposal.date}];
      break;
    case "document.movements.import":
      fields=[{label:"Documento",value:"Movimientos detectados"},{label:"Cantidad",value:String(proposal.transactions.length)},{label:"Detalle",value:proposal.transactions.slice(0,5).map(r=>`${r.description}: ${r.amount} ${r.currency}`).join(" · ")+(proposal.transactions.length>5?" · …":"")}];
      break;
    case "plan.list.add":
      fields=[{label:"Producto",value:proposal.item.name},{label:"Cantidad",value:`${proposal.item.quantity} ${proposal.item.unit}`},{label:"Lista",value:"Plan ahorro"}];
      break;
    case "plan.list.remove":
      fields=[{label:"Quitar producto",value:proposal.itemName},{label:"Lista",value:"Plan ahorro"}];
      break;
    case "plan.list.update":
      fields=[{label:"Producto",value:proposal.itemName},{label:"Nueva cantidad",value:proposal.quantity===undefined?"Sin cambios":String(proposal.quantity)},{label:"Nuevo precio",value:proposal.referencePrice===undefined?"Sin cambios":String(proposal.referencePrice)}];
      break;
    case "plan.basket.create":
    case "plan.basket.update":
      fields=[{label:"Canasta",value:proposal.name},{label:"Cambios",value:proposal.action==="plan.basket.update"?proposal.changeSummary:"Crear una nueva simulación"},{label:"Productos",value:String(proposal.items.length)},{label:"Total estimado",value:`${proposal.total.toFixed(2)} ${proposal.currency}`}];
      break;
    case "organizer.event.create":
      fields=[{label:"Evento",value:proposal.title},{label:"Tipo",value:proposal.eventType==="income"?"Ingreso":"Gasto"},{label:"Importe",value:`${proposal.amount} ${proposal.currency}`},{label:"Fecha",value:proposal.date}];
      break;
    case "organizer.event.update":
      fields=[{label:"Evento",value:proposal.eventTitle},{label:"Fecha actual",value:proposal.previousDate},{label:proposal.status==="cancelled"?"Nuevo estado":"Nueva fecha",value:proposal.status==="cancelled"?"Cancelado":proposal.dueDate||""}];
      break;
  }
  return {label,fields};
}

export async function POST(request:Request) {
  try {
    const auth=await authenticate(request);
    if("response" in auth) return auth.response;
    const {supabase,userId}=auth;
    const body=await request.json() as {intent?:unknown;text?:unknown;proposalToken?:unknown;transactions?:unknown};
    if(body.intent==="propose") {
      if(typeof body.text!=="string" || body.text.trim().length<4 || body.text.length>2000) return NextResponse.json({error:"La instrucción no es válida."},{status:400});
      let text=body.text.trim();
      let interpretation=body.transactions===undefined ? await interpretVeraAgentIntent(text,argentinaToday()) : null;
      const directGoalContribution=parseDirectGoalAndContribution(text);
      if(directGoalContribution) interpretation=directGoalContribution;
      if(interpretation?.intent==="query") return NextResponse.json({handled:false,intent:"query"});
      if(interpretation?.intent==="unclear") return NextResponse.json({handled:false,needsClarification:true,message:interpretation.clarification||"Quiero asegurarme de entenderte. ¿Qué acción querés que prepare? No modifiqué ningún dato."});
      let interpretedMovementBatch: MovementCreate[] | null = null;
      let interpretedMovementCategory: string | null = null;
      let proposal:Proposal|null=null;
      if(interpretation?.intent==="action") {
        if(interpretation.actions.length>1) {
          const items:Array<MovementCreate | GoalCreateWithContribution | OrganizerTaskCreate | OrganizerTaskUpdate>=[];
          for(let i=0;i<interpretation.actions.length;i++) {
            const action=interpretation.actions[i];
            const goal=parseCanonicalGoalCreate(action.canonicalInstruction);
            if(goal) {
              const next=interpretation.actions[i+1];
              const contribution=next?parseCanonicalGoalContribution(next.canonicalInstruction,goal.title):null;
              if(!contribution) return NextResponse.json({handled:false,needsClarification:true,message:"Entendí la creación del objetivo, pero no pude vincular con seguridad el aporte. Indicame a qué objetivo corresponde. No preparé ni guardé nada."});
              const source=next.sourceText.toLocaleLowerCase("es");
              if(!/\b(ese objetivo|el mismo objetivo|el objetivo|dicho objetivo|al objetivo|objetivo reci[eé]n creado|objetivo nuevo|nuevo objetivo)\b/i.test(source)) return NextResponse.json({handled:false,needsClarification:true,message:"No pude confirmar que el aporte corresponda al objetivo recién creado. No preparé nada."});
              if(goal.currency!==contribution.currency) return NextResponse.json({handled:false,needsClarification:true,message:"La moneda del aporte debe coincidir con la moneda del objetivo. No preparé ninguna acción."});
              const today=argentinaToday(), month=Number(today.slice(5,7)), year=Number(today.slice(0,4));
              const targetDate=goal.targetDate||(/\bantes de junio\b/i.test(text)?`${year+(month>=6?1:0)}-05-31`:null);
              items.push({action:"goal.create_with_contribution",...goal,targetDate,contributionAmount:contribution.amount,contributionCurrency:contribution.currency,contributionDate:today});
              i++;
              continue;
            }
            const normalized=action.canonicalInstruction;
            const taskUpdate=parseCanonicalOrganizerTaskUpdate(normalized);
            if(taskUpdate) {
              const workspaceId=await activeOrganizerWorkspace(supabase,userId);
              const {data:availableTasks,error:taskLookupError}=await supabase.from("finance_organizer_tasks").select("id,title").eq("workspace_id",workspaceId).eq("user_id",userId).limit(100);
              if(taskLookupError) throw taskLookupError;
              const normalizeTitle=(value:string)=>value.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\b(de|del|la|las|el|los|una|un|para)\b/g," ").replace(/[^a-z0-9]+/g," ").replace(/\s+/g," ").trim();
              const target=normalizeTitle(taskUpdate.title);
              const matches=(availableTasks??[]).filter(task=>normalizeTitle(task.title)===target);
              if(matches.length!==1) return NextResponse.json({handled:false,needsClarification:true,message:matches.length?"Encontré más de una tarea con ese nombre. Indicame el título completo. No preparé nada.":"No encontré la tarea «"+taskUpdate.title+"» en el espacio activo. No preparé nada."});
              items.push({action:"organizer.task.update",workspaceId,taskId:matches[0].id,taskTitle:matches[0].title,...(taskUpdate.status!==undefined?{status:taskUpdate.status}:{}),...(taskUpdate.dueDate!==undefined?{dueDate:taskUpdate.dueDate}:{}),...(taskUpdate.priority!==undefined?{priority:taskUpdate.priority}:{})});
              continue;
            }
            const task=parseCanonicalOrganizerTaskCreate(normalized);
            if(task) {
              const workspaceId=await activeOrganizerWorkspace(supabase,userId);
              items.push({action:"organizer.task.create",workspaceId,title:task.title,description:null,dueDate:task.dueDate,priority:task.priority});
              continue;
            }
            if(!/^registrar\s+(?:un\s+)?(?:gasto|ingreso)\b/i.test(normalized)) return NextResponse.json({handled:false,needsClarification:true,message:"Entendí varias acciones, pero una todavía no puede prepararse dentro de un conjunto seguro. No se modificó ningún dato."});
            const movement=parseMovement(normalized);
            if(!movement) return NextResponse.json({handled:false,needsClarification:true,message:"No pude confirmar todos los datos de uno de los movimientos. Indicame importe, moneda y concepto. No preparé nada."});
            const source=action.sourceText.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
            const sourceIncome=/\b(me entro|me entraron|me ingresaron|cobre|recibi|me pagaron|ingreso|ingresaron|cobro)\b/i.test(source);
            const sourceExpense=/\b(gaste|pague|compre|abone|consumi|pago|gasto)\b/i.test(source);
            if((sourceIncome&&movement.type!=="income")||(sourceExpense&&movement.type!=="expense")||(!sourceIncome&&!sourceExpense)) return NextResponse.json({handled:false,needsClarification:true,message:"Necesito confirmar si cada movimiento es ingreso o gasto para no invertirlos. No guardé nada."});
            items.push({...movement,category:action.category||movement.category,accountId:null});
          }
          const modules=new Set(items.map(item=>item.action==="movement.create"?"movements":item.action==="goal.create_with_contribution"?"planning":(item.action==="organizer.task.create"||item.action==="organizer.task.update")?"organizer":"unsupported"));
          if(modules.size>1) return NextResponse.json({handled:false,needsClarification:true,message:"Por ahora puedo preparar varias acciones juntas cuando pertenecen al mismo módulo. Separá esta solicitud en instrucciones distintas; no preparé ni guardé nada."});
          if(items.length<2) proposal=items[0]||null;
          else proposal={action:"agent.batch.create",items};
        } else {
          const action=interpretation.actions[0];
          const normalized=action?.canonicalInstruction || text;
          interpretedMovementCategory=action?.category||null;
          if(/^registrar\s+(?:un\s+)?(?:gasto|ingreso)\b/i.test(normalized)) {
            const source=action.sourceText.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
            const sourceIncome=/\b(me entro|me entraron|me ingresaron|cobre|recibi|me pagaron|ingreso|ingresaron|cobro)\b/i.test(source);
            const sourceExpense=/\b(gaste|pague|compre|abone|consumi|pago|gasto)\b/i.test(source);
            const normalizedIncome=/^registrar\s+(?:un\s+)?ingreso\b/i.test(normalized);
            if((sourceIncome && !normalizedIncome) || (sourceExpense && normalizedIncome) || (!sourceIncome && !sourceExpense)) {
              return NextResponse.json({handled:false,needsClarification:true,message:"Quiero confirmar si esta operación es un ingreso o un gasto para conservar exactamente lo que dijiste. No preparé ni guardé nada."});
            }
          }
          text=normalized;
        }
      }
      if(interpretedMovementBatch) proposal={action:"movement.batch.create",movements:interpretedMovementBatch};
      if(body.transactions!==undefined) {
        if(!Array.isArray(body.transactions) || body.transactions.length<1 || body.transactions.length>20) return NextResponse.json({error:"Seleccioná entre 1 y 20 movimientos del documento."},{status:400});
        const transactions:DocumentRow[]=[];
        for(const raw of body.transactions) {
          if(!raw || typeof raw!=="object") return NextResponse.json({error:"El documento contiene datos inválidos."},{status:400});
          const row=raw as Record<string,unknown>;
          if(typeof row.date!=="string" || !validDate(row.date) || typeof row.description!=="string" || !row.description.trim() || row.description.length>180 || typeof row.amount!=="number" || !Number.isFinite(row.amount) || row.amount<=0 || typeof row.currency!=="string" || !/^[A-Z]{3}$/.test(row.currency) || (row.type!=="income" && row.type!=="expense") || typeof row.category!=="string" || !row.category.trim()) return NextResponse.json({error:"Revisá los datos extraídos del documento."},{status:400});
          transactions.push({date:row.date,description:row.description.trim(),amount:Math.round(row.amount*100)/100,currency:row.currency,type:row.type,category:row.category.trim().slice(0,60)});
        }
        proposal={action:"document.movements.import",transactions};
      }
      const lower=text.toLocaleLowerCase("es");
      if(/plan ahorro|lista de compras|canasta/i.test(lower) && /compar[aá]|comparaci[oó]n|cu[aá]l.*(?:conviene|barata|barato|econ[oó]mica|menor)|menor precio|m[aá]s barata/i.test(lower)) {
        const {data:baskets,error:basketError}=await supabase.from("plan_ahorro_baskets").select("name,currency,items,total,created_at").eq("user_id",userId).order("created_at",{ascending:false}).limit(20);
        if(basketError) throw basketError;
        if(!baskets?.length) return NextResponse.json({handled:false,message:"Todavía no hay canastas guardadas para comparar. Primero guardá al menos una simulación en Plan ahorro."});
        const groups=new Map<string,Array<{name:string;currency:string;items:any;total:any;created_at:string}>>();
        for(const basket of baskets) {
          const rows=Array.isArray(basket.items)?basket.items as Array<Record<string,unknown>>:[];
          const key=String(basket.currency)+"|"+rows.map(item=>String(item.name).toLocaleLowerCase("es")+"|"+String(item.quantity)).sort().join(";");
          groups.set(key,[...(groups.get(key)||[]),basket]);
        }
        const comparable=[...groups.values()].filter(group=>group.length>1);
        for(const group of comparable) group.sort((a,b)=>Number(a.total)-Number(b.total));
        comparable.sort((a,b)=>Number(a[0].total)-Number(b[0].total));
        const all=[...baskets].sort((a,b)=>Number(a.total)-Number(b.total));
        const chosen=comparable[0]||null;
        const reply=chosen
          ? "Comparé "+chosen.length+" canastas con los mismos productos, cantidades y moneda. La de menor total es «"+chosen[0].name+"»: "+Number(chosen[0].total).toLocaleString("es-AR")+" "+chosen[0].currency+". La siguiente cuesta "+Number(chosen[1].total).toLocaleString("es-AR")+" "+chosen[1].currency+". Diferencia: "+(Number(chosen[1].total)-Number(chosen[0].total)).toLocaleString("es-AR")+" "+chosen[0].currency+"."
          : "Hay "+baskets.length+" canastas guardadas, pero no encontré dos con exactamente los mismos productos, cantidades y moneda para una comparación justa. La de menor total es «"+all[0].name+"»: "+Number(all[0].total).toLocaleString("es-AR")+" "+all[0].currency+".";
        return NextResponse.json({handled:true,reply});
      }
      if(/plan ahorro|lista de compras|canasta/i.test(lower)) {
        const {data:workspace,error:workspaceError}=await supabase.from("plan_ahorro_workspaces").select("shopping_list,budget_currency").eq("user_id",userId).maybeSingle();
        if(workspaceError) throw workspaceError;
        if(!workspace) return NextResponse.json({handled:false,needsClarification:true,message:"Primero configurá Plan ahorro y guardá tu lista de compras. Después puedo administrarla desde acá."});
        const list=Array.isArray(workspace.shopping_list)?workspace.shopping_list as Array<Record<string,unknown>>:[];
        if(/\bcanasta\b/i.test(lower) && (/\b(quita|quit[aá]|saca|sac[aá]|elimina|borr[aá]|agreg[aá]|sum[aá]|incorpor[aá])\b/i.test(lower) || (/\b(cambia|cambi[aá]|modifica|actualiza|ajusta)\b/i.test(lower) && /\b(cantidad|precio)\b/i.test(lower)))) {
          const {data:savedBaskets,error:basketError}=await supabase.from("plan_ahorro_baskets").select("id,name,currency,items").eq("user_id",userId).order("created_at",{ascending:false}).limit(30);
          if(basketError) throw basketError;
          const matched=(savedBaskets||[]).filter(b=>lower.includes(String(b.name).toLocaleLowerCase("es")));
          const target=matched.length===1?matched[0]:(savedBaskets?.length===1?savedBaskets[0]:null);
          if(!target) return NextResponse.json({handled:false,needsClarification:true,message:"Indicame el nombre exacto de la canasta que querés modificar. No cambié nada."});
          const basketItems=Array.isArray(target.items)?target.items as Array<Record<string,unknown>>:[];
          const item=basketItems.find(row=>typeof row.name==="string"&&lower.includes(String(row.name).toLocaleLowerCase("es")));
          const addingToBasket=/\b(agreg[aá]|sum[aá]|incorpor[aá])\b/i.test(lower);
          if(!item&&!addingToBasket) return NextResponse.json({handled:false,needsClarification:true,message:"No pude identificar el producto dentro de esa canasta. Indicame su nombre exacto."});
          let nextItems=[...basketItems];
          let changeSummary="";
          if(/\b(quita|quit[aá]|saca|sac[aá]|elimina|borr[aá])\b/i.test(lower)) { nextItems=nextItems.filter(row=>row!==item); changeSummary="Quitar "+String(item?.name||"producto")+" de la canasta"; }
          else if(/\b(agreg[aá]|sum[aá]|incorpor[aá])\b/i.test(lower)) {
            const listItem=list.find(row=>typeof row.name==="string"&&lower.includes(String(row.name).toLocaleLowerCase("es")));
            if(!listItem) return NextResponse.json({handled:false,needsClarification:true,message:"Primero agregá ese producto a tu lista de Plan ahorro para incorporarlo a la canasta."});
            const price=Number(listItem.referencePrice);
            if(!Number.isFinite(price)||price<=0) return NextResponse.json({handled:false,needsClarification:true,message:"Ese producto todavía no tiene precio de referencia. Cargá un precio antes de sumarlo a la canasta."});
            if(basketItems.some(row=>String(row.name).toLocaleLowerCase("es")===String(listItem.name).toLocaleLowerCase("es"))) return NextResponse.json({handled:false,needsClarification:true,message:"Ese producto ya está en la canasta. Podés cambiar su cantidad o precio."});
            const quantity=Number(listItem.quantity)||1;
            nextItems.push({id:Number(listItem.id),name:String(listItem.name),quantity,unit:String(listItem.unit||"unidad"),ean:typeof listItem.ean==="string"?listItem.ean:undefined,store:String(listItem.estimateSource||"Precio de referencia"),unitPrice:price,sourceUrl:"",lineTotal:price*quantity}); changeSummary="Agregar "+String(listItem.name)+" a la canasta";
          } else {
            const selectedItem=item;
            if(!selectedItem) return NextResponse.json({handled:false,needsClarification:true,message:"No pude identificar el producto que querés modificar. Indicame su nombre exacto."});
            const quantity=text.match(/\b(?:a|por)\s+(\d{1,3})\b/i);
            const price=extractAmount(text);
            const index=nextItems.indexOf(selectedItem);
            if(index<0) return NextResponse.json({handled:false,needsClarification:true,message:"No pude localizar ese producto dentro de la canasta. No cambié nada."});
            if(/cantidad/i.test(lower)&&quantity) { nextItems[index]={...selectedItem,quantity:Number(quantity[1]),lineTotal:Number(quantity[1])*Number(selectedItem.unitPrice)}; changeSummary="Cambiar cantidad de "+String(selectedItem.name)+" a "+quantity[1]; }
            else if(/precio/i.test(lower)&&price!==null) { nextItems[index]={...selectedItem,unitPrice:price,lineTotal:Number(selectedItem.quantity)*price}; changeSummary="Cambiar precio de "+String(selectedItem.name)+" a "+price; }
            else return NextResponse.json({handled:false,needsClarification:true,message:"Decime si querés agregar o quitar el producto, o cambiar su cantidad o precio."});
          }
          if(!nextItems.length) return NextResponse.json({handled:false,needsClarification:true,message:"La canasta quedaría vacía. Eliminá la canasta completa desde Plan ahorro si eso es lo que buscás."});
          const total=nextItems.reduce((sum,row)=>sum+Number(row.lineTotal||0),0);
          proposal={action:"plan.basket.update",id:target.id,name:target.name,currency:target.currency,changeSummary,items:nextItems as PlanBasketUpdate["items"],total};
        } else if(/\b(quita|quit[aá]|saca|sac[aá]|elimina|borr[aá])\b/i.test(lower)) {
          const itemText=text.replace(/.*?\b(?:quita|quit[aá]|saca|sac[aá]|elimina|borr[aá])\b/i,"").replace(/\b(?:de|del|de la)\s+(?:mi\s+)?(?:lista|plan ahorro|canasta).*$/i,"").trim().replace(/[.!?]+$/,"");
          const matches=list.filter(item=>typeof item.name==="string" && itemText.toLocaleLowerCase("es").includes(String(item.name).toLocaleLowerCase("es")));
          if(matches.length===1) proposal={action:"plan.list.remove",itemId:Number(matches[0].id),itemName:String(matches[0].name)};
        } else if(/\b(cambia|cambi[aá]|modifica|actualiza|ajusta)\b/i.test(lower) && /\b(cantidad|precio)\b/i.test(lower)) {
          const item=list.find(item=>typeof item.name==="string"&&lower.includes(String(item.name).toLocaleLowerCase("es")));
          const quantity=text.match(/\b(?:a|por)\s+(\d{1,3})\b/i);
          const price=extractAmount(text);
          if(item && /precio/i.test(lower) && price!==null) proposal={action:"plan.list.update",itemId:Number(item.id),itemName:String(item.name),referencePrice:price};
          else if(item && /cantidad/i.test(lower) && quantity) proposal={action:"plan.list.update",itemId:Number(item.id),itemName:String(item.name),quantity:Number(quantity[1])};
        } else if(/\b(canasta)\b/i.test(lower) && /\b(actualiza|actualiz[aá]|modifica|renueva)\b/i.test(lower)) {
          const {data:savedBaskets,error:basketError}=await supabase.from("plan_ahorro_baskets").select("id,name,currency").eq("user_id",userId).order("created_at",{ascending:false}).limit(30);
          if(basketError) throw basketError;
          const matched=(savedBaskets||[]).filter(b=>lower.includes(String(b.name).toLocaleLowerCase("es")));
          const target=matched.length===1?matched[0]:(savedBaskets?.length===1?savedBaskets[0]:null);
          const priced=list.filter(item=>(typeof item.referencePrice==="string"||typeof item.referencePrice==="number")&&Number(item.referencePrice)>0);
          if(!target) return NextResponse.json({handled:false,needsClarification:true,message:"Indicame el nombre exacto de la canasta que querés actualizar. No modifiqué ninguna."});
          if(!priced.length||priced.length!==list.length) return NextResponse.json({handled:false,needsClarification:true,message:"Hay productos de tu lista sin precio de referencia. Completá esos precios antes de actualizar la simulación."});
          const currency=typeof workspace.budget_currency==="string"?workspace.budget_currency:"ARS";
          if(target.currency!==currency) return NextResponse.json({handled:false,needsClarification:true,message:"La moneda de esa canasta no coincide con la moneda actual del plan. No voy a convertir importes automáticamente."});
          const items=priced.map((item,index)=>{const price=Number(item.referencePrice);const quantity=Number(item.quantity)||1;return {id:Number(item.id)||index+1,name:String(item.name),quantity,unit:String(item.unit||"unidad"),ean:typeof item.ean==="string"?item.ean:undefined,store:String(item.estimateSource||"Precio de referencia"),unitPrice:price,sourceUrl:"",lineTotal:price*quantity};});
          proposal={action:"plan.basket.update",id:target.id,name:target.name,currency,changeSummary:"Actualizar la canasta con la lista y los precios de referencia actuales",items,total:items.reduce((sum,item)=>sum+item.lineTotal,0)};
        } else if(/\b(canasta|simulaci[oó]n)\b/i.test(lower) && /\b(cre[aá]|arm[aá]|prepar[aá]|guard[aá])\b/i.test(lower)) {
          const priced=list.filter(item=>(typeof item.referencePrice==="string"||typeof item.referencePrice==="number") && Number(item.referencePrice)>0);
          if(priced.length && priced.length===list.length) {
            const items=priced.map((item,index)=>{const price=Number(item.referencePrice);const quantity=Number(item.quantity)||1;return {id:Number(item.id)||index+1,name:String(item.name),quantity,unit:String(item.unit||"unidad"),ean:typeof item.ean==="string"?item.ean:undefined,store:String(item.estimateSource||"Precio de referencia"),unitPrice:price,sourceUrl:"",lineTotal:price*quantity};});
            const total=items.reduce((sum,item)=>sum+item.lineTotal,0);
            proposal={action:"plan.basket.create",name:"Canasta Agent "+argentinaToday(),currency:typeof workspace.budget_currency==="string"?workspace.budget_currency:"ARS",items,total};
          }
        } else if(/\b(agreg[aá]|sum[aá]|incorpor[aá]|añad[ií])\b/i.test(lower)) {
          const quantityMatch=text.match(/\b(\d{1,3})\s*(kg|kilos?|g|gramos?|litros?|l|unidades?|paquetes?|docenas?)\s+de\s+(.+?)(?=\s+(?:a|en)\s+(?:mi\s+)?(?:lista|plan ahorro)|[.!?]|$)/i);
          let name="",quantity=1,unit="unidad";
          if(quantityMatch){quantity=Number(quantityMatch[1]);unit=quantityMatch[2];name=quantityMatch[3];}
          else name=text.replace(/^.*?\b(?:agreg[aá]|sum[aá]|incorpor[aá]|añad[ií])\b/i,"").replace(/\b(?:a|en)\s+(?:mi\s+)?(?:lista de compras|lista|plan ahorro).*$/i,"").trim();
          name=name.replace(/^(?:un|una|el|la)\s+/i,"").replace(/[.!?]+$/,"").trim();
          if(name && name.length<=100 && Number.isInteger(quantity)&&quantity>0&&quantity<=999) {
            const existing=list.find(item=>String(item.name).toLocaleLowerCase("es")===name.toLocaleLowerCase("es"));
            if(existing) proposal={action:"plan.list.update",itemId:Number(existing.id),itemName:String(existing.name),quantity:Number(existing.quantity||1)+quantity};
            else proposal={action:"plan.list.add",item:{id:Date.now(),name,quantity,unit,checked:false}};
          }
        }
      }
      if(!proposal && /\b(objetivo|meta)\b/i.test(lower) && /\b(cre[aá]|abr[ií]|arm[aá]|nuevo|nueva)\b/i.test(lower)) {
        const amount=extractAmount(text);
        const namedTitle=text.match(/\b(?:objetivo|meta)\s+(?:llamado|llamada|denominado|denominada|de nombre)\s+["“]?([^"”,.;]+)["”]?/i);
        const simpleTitle=text.match(/\b(?:objetivo|meta)\s+(?:de\s+)?["“]?([^,.;]+?)["”]?(?=\s+(?:con|por|para)\b|$)/i);
        const title=(namedTitle?.[1]||simpleTitle?.[1]||"").replace(/[.,;!?]+$/,"").trim().slice(0,80);
        if(amount && title) proposal={action:"goal.create",title,targetAmount:amount,currency:currencyOf(text),targetDate:parseDate(text)||parseRelativeGoalDate(text)};
      }
      if(!proposal && /\b(aport[aá]|sum[aá]|agreg[aá]|deposit[aá])\b/i.test(lower) && /\b(objetivo|meta)\b/i.test(lower)) {
        const amount=extractAmount(text);
        const name=text.match(/\b(?:objetivo|meta)\s+(?:de\s+)?["“]?(.+?)["”]?(?=\s+(?:con|por|de)\s+\$?\s*\d|$)/i)?.[1]?.trim();
        if(amount && name) {
          const {data:goal,error}=await supabase.from("financial_goals").select("id,title,currency").eq("user_id",userId).ilike("title",name).limit(2);
          if(error) throw error;
          if(goal?.length===1) proposal={action:"goal.contribution",goalId:goal[0].id,goalTitle:goal[0].title,amount,currency:goal[0].currency,date:parseDate(text)||argentinaToday(),note:"Aporte registrado por VERA Agent"};
          else if(goal?.length>1) return NextResponse.json({handled:false,needsClarification:true,message:"Encontré más de un objetivo con ese nombre. Indicá el nombre completo para elegir el correcto."});
        }
      }
      const taskIntentText=lower.normalize("NFD").replace(/[\u0300-\u036f]/g,"");
      const taskUpdateRequested=/\b(tarea|pendiente)\b/i.test(taskIntentText) &&
        /\b(cambia|cambiar|cambie|actualiza|actualizar|modifica|modificar|completa|completar|termina|finaliza|cancela|reprograma|pospone|inicia|retoma|reanuda|reabre|reactiva|prioridad)\b/i.test(taskIntentText);
      if(!proposal) {
        const taskCreate=parseCanonicalOrganizerTaskCreate(interpretation?.intent==="action" && interpretation.actions.length===1 ? interpretation.actions[0].canonicalInstruction : text);
        if(taskCreate) {
          const workspaceId=await activeOrganizerWorkspace(supabase,userId);
          proposal={action:"organizer.task.create",workspaceId,title:taskCreate.title,description:null,dueDate:taskCreate.dueDate,priority:taskCreate.priority};
        }
      }
      const canonicalTaskInstruction=interpretation?.intent==="action" && interpretation.actions.length===1
        ? interpretation.actions[0].canonicalInstruction
        : text;
      const canonicalTaskUpdate=parseCanonicalOrganizerTaskUpdate(canonicalTaskInstruction);
      if(!proposal && canonicalTaskUpdate) {
        const workspaceId=await activeOrganizerWorkspace(supabase,userId);
        const {data:availableTasks,error:taskLookupError}=await supabase.from("finance_organizer_tasks")
          .select("id,title").eq("workspace_id",workspaceId).eq("user_id",userId).limit(100);
        if(taskLookupError) throw taskLookupError;
        const normalizeTitle=(value:string)=>value.toLocaleLowerCase("es").normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").replace(/\\b(de|del|la|las|el|los|una|un|para)\\b/g," ").replace(/[^a-z0-9]+/g," ").replace(/\\s+/g," ").trim();
        const target=normalizeTitle(canonicalTaskUpdate.title);
        const matches=(availableTasks??[]).filter(task=>normalizeTitle(task.title)===target);
        if(matches.length!==1) return NextResponse.json({handled:false,needsClarification:true,message:matches.length?"Encontré más de una tarea con ese nombre. Indicame el título completo. No preparé nada.":"No encontré la tarea «"+canonicalTaskUpdate.title+"» en el espacio activo. No preparé nada."});
        proposal={action:"organizer.task.update",workspaceId,taskId:matches[0].id,taskTitle:matches[0].title,
          ...(canonicalTaskUpdate.status!==undefined?{status:canonicalTaskUpdate.status}:{}),
          ...(canonicalTaskUpdate.dueDate!==undefined?{dueDate:canonicalTaskUpdate.dueDate}:{}),
          ...(canonicalTaskUpdate.priority!==undefined?{priority:canonicalTaskUpdate.priority}:{})};
      }
      if(!proposal && taskUpdateRequested) {
        const workspaceId=await activeOrganizerWorkspace(supabase,userId);
        const taskMatch=taskIntentText.match(/\b(?:tarea|pendiente)\s+(.+?)(?=\s+(?:para(?:\s+el)?|manana|pasado manana|hoy|con prioridad|prioridad|como)\b|$)/i);
        let taskTitle=(taskMatch?.[1]||"")
          .replace(/^(?:asociada\s+a|relacionada\s+con|llamada|denominada|de nombre|de)\s+/i,"")
          .replace(/\s+de\s+(?:pendiente|en curso|completada?|finalizada?|cancelada?)\s+a\s+(?:pendiente|en curso|completada?|finalizada?|cancelada?)\s*$/i,"")
          .replace(/[.,;!?]+$/,"").trim();
        if(!taskTitle) return NextResponse.json({handled:false,needsClarification:true,message:"Decime cuál es la tarea que querés actualizar. No cambié nada."});
        const {data:availableTasks,error:taskLookupError}=await supabase.from("finance_organizer_tasks")
          .select("id,title,status").eq("workspace_id",workspaceId).eq("user_id",userId).limit(100);
        if(taskLookupError) throw taskLookupError;
        const normalizeTitle=(value:string)=>value.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\b(de|del|la|las|el|los|una|un|para)\b/g," ").replace(/[^a-z0-9]+/g," ").replace(/\s+/g," ").trim();
        const normalizedTarget=normalizeTitle(taskTitle);
        const matches=(availableTasks??[]).filter(task=>{
          const candidate=normalizeTitle(task.title);
          return candidate===normalizedTarget || (normalizedTarget.length>=8 && (candidate.includes(normalizedTarget)||normalizedTarget.includes(candidate)));
        });
        if(!matches.length) return NextResponse.json({handled:false,needsClarification:true,message:"No encontré una tarea que coincida con «"+taskTitle+"» en el espacio activo del Organizador. No cambié nada."});
        if(matches.length>1) return NextResponse.json({handled:false,needsClarification:true,message:"Encontré más de una tarea que coincide con ese nombre. Indicame el título completo para elegir la correcta."});
        const update:OrganizerTaskUpdate={action:"organizer.task.update",workspaceId,taskId:matches[0].id,taskTitle:matches[0].title};
        if(/\b(en curso)\b/i.test(taskIntentText) || /\b(inicia|retoma|reanuda)\b/i.test(taskIntentText)) update.status="in_progress";
        else if(/\b(completada?|terminada?|finalizada?)\b/i.test(taskIntentText) || /\b(completa|completar|termina|finaliza)\b/i.test(taskIntentText)) update.status="completed";
        else if(/\b(pendiente)\b/i.test(taskIntentText) && /\b(a pendiente|como pendiente)\b/i.test(taskIntentText) || /\b(reabre|reactiva)\b/i.test(taskIntentText)) update.status="pending";
        else if(/\b(cancelada?|cancela)\b/i.test(taskIntentText)) update.status="cancelled";
        else if(/\b(reprograma|pospone|cambia la fecha)\b/i.test(taskIntentText)) {
          const dueDate=parseDate(text) || (/\bpasado manana\b/i.test(taskIntentText) ? (()=>{const d=new Date(argentinaToday()+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+2);return d.toISOString().slice(0,10);})() : /\bmanana\b/i.test(taskIntentText) ? (()=>{const d=new Date(argentinaToday()+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);})() : /\bhoy\b/i.test(taskIntentText) ? argentinaToday() : null);
          if(!dueDate) return NextResponse.json({handled:false,needsClarification:true,message:"Indicame la nueva fecha de la tarea. No cambié nada."});
          update.dueDate=dueDate;
        } else if(/\bprioridad\b/i.test(taskIntentText)) {
          if(/\b(alta|urgente)\b/i.test(taskIntentText)) update.priority="high";
          else if(/\b(baja)\b/i.test(taskIntentText)) update.priority="low";
          else if(/\b(normal|media)\b/i.test(taskIntentText)) update.priority="normal";
          else return NextResponse.json({handled:false,needsClarification:true,message:"Indicame si la prioridad debe ser alta, normal o baja. No cambié nada."});
        } else if(/\brenombra\b/i.test(taskIntentText)) {
          const newTitle=text.match(/\bcomo\s+(.+)$/i)?.[1]?.trim().slice(0,140);
          if(!newTitle) return NextResponse.json({handled:false,needsClarification:true,message:"Indicame el nuevo título de la tarea. No cambié nada."});
          update.title=newTitle;
        } else {
          return NextResponse.json({handled:false,needsClarification:true,message:"Entendí que querés actualizar la tarea, pero necesito saber el nuevo estado, fecha o prioridad. No cambié nada."});
        }
        proposal=update;
      }
      if(!proposal) {
        const canonicalEventInstruction=interpretation?.intent==="action" && interpretation.actions.length===1
          ? interpretation.actions[0].canonicalInstruction
          : text;
        const eventUpdate=parseCanonicalOrganizerEventUpdate(canonicalEventInstruction);
        if(eventUpdate) {
          const workspaceId=await activeOrganizerWorkspace(supabase,userId);
          const {data:availableEvents,error:eventLookupError}=await supabase.from("finance_organizer_calendar_events")
            .select("id,title,due_date,status")
            .eq("workspace_id",workspaceId).eq("user_id",userId).eq("status","pending")
            .order("due_date",{ascending:true}).limit(200);
          if(eventLookupError) throw eventLookupError;
          const normalizeTitle=(value:string)=>value.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\b(de|del|la|las|el|los|una|un|para)\b/g," ").replace(/[^a-z0-9]+/g," ").replace(/\s+/g," ").trim();
          const target=normalizeTitle(eventUpdate.title);
          const matches=(availableEvents??[]).filter(event=>{
            const candidate=normalizeTitle(event.title);
            return candidate===target || (target.length>=8 && (candidate.includes(target)||target.includes(candidate)));
          });
          if(!matches.length) return NextResponse.json({handled:false,needsClarification:true,message:"No encontré un evento pendiente que coincida con «"+eventUpdate.title+"» en el espacio activo del Organizador. No cambié nada."});
          if(matches.length>1) return NextResponse.json({handled:false,needsClarification:true,message:"Encontré varios eventos que coinciden con «"+eventUpdate.title+"». Indicame el título completo o la fecha actual para elegir uno. No cambié nada."});
          const event=matches[0];
          if("cancelled" in eventUpdate) {
            proposal={action:"organizer.event.update",workspaceId,eventId:event.id,eventTitle:event.title,previousDate:event.due_date,status:"cancelled"};
          } else {
            if(eventUpdate.dueDate===event.due_date) return NextResponse.json({handled:false,needsClarification:true,message:"Ese evento ya está programado para esa fecha. No hace falta modificarlo."});
            proposal={action:"organizer.event.update",workspaceId,eventId:event.id,eventTitle:event.title,previousDate:event.due_date,dueDate:eventUpdate.dueDate};
          }
        }
      }
      if(!proposal && /\b(record[aá]me|agend[aá]|program[aá]|anot[aá]me|cre[aá] (?:un )?(?:evento|recordatorio))\b/i.test(lower)) {
        const amount=extractAmount(text), date=parseDate(text);
        const title=text.replace(/\b(record[aá]me|agend[aá]|program[aá]|anot[aá]me|cre[aá] (?:un )?(?:evento|recordatorio)|el|para|por|de)\b/gi," ").replace(/\b\d{4}-\d{2}-\d{2}\b/g," ").replace(/\$?\s*\d[\d.,]*/g," ").replace(/\b(ars|usd|eur|pesos?)\b/gi," ").replace(/\s+/g," ").trim().slice(0,120);
        if(amount && date && title) proposal={action:"organizer.event.create",title,eventType:/\b(cobrar|ingreso|recibir|sueldo)\b/i.test(lower)?"income":"expense",amount,currency:currencyOf(text),category:categoryOf(title),date,notes:"Creado por VERA Agent"};
      }
      if(!proposal && /plan ahorro|lista de compras|canasta/i.test(lower)) return NextResponse.json({handled:false,needsClarification:true,message:"No pude identificar con seguridad el producto o la canasta. Indicame el nombre exacto y la cantidad o el precio que querés cambiar. No modifiqué nada."});
      if(!proposal) {
        proposal=parseMovement(text);
        if(proposal?.action==="movement.create" && interpretedMovementCategory) proposal={...proposal,category:interpretedMovementCategory};
      }
      if(proposal?.action==="movement.create" && /\b(efectivo|en efectivo)\b/i.test(lower)) {
        const {data:cashAccounts,error:cashError}=await supabase.from("financial_accounts").select("id,name,type,currency,is_archived").eq("user_id",userId).eq("type","cash").eq("currency",proposal.currency).eq("is_archived",false);
        if(cashError) throw cashError;
        if(!cashAccounts?.length) return NextResponse.json({handled:false,needsClarification:true,message:"No encontré una cuenta de tipo Efectivo activa en "+proposal.currency+". Creá o activá esa cuenta en Mis cuentas y volvé a pedírmelo. No se guardó nada."});
        if(cashAccounts.length>1) return NextResponse.json({handled:false,needsClarification:true,message:"Tenés más de una cuenta de Efectivo en "+proposal.currency+". Indicame cuál querés usar: "+cashAccounts.map((account:any)=>account.name).join(", ")+". No se guardó nada."});
        proposal={...proposal,accountId:cashAccounts[0].id};
      }
      if(!proposal) return NextResponse.json({handled:false});
      if(!signingSecret()) return NextResponse.json({error:"No está configurada la firma segura de acciones de Agent."},{status:503});
      const {label,fields}=describeProposal(proposal);
      return NextResponse.json({handled:true,proposal:{action:proposal.action,label,fields},proposalToken:issueToken(proposal,userId)});
    }
    if(body.intent==="execute") {
      if(typeof body.proposalToken!=="string") return NextResponse.json({error:"La aprobación no es válida."},{status:400});
      const p=verifyToken(body.proposalToken,userId);
      if(!p) return NextResponse.json({error:"La propuesta venció o ya no es válida. Volvé a prepararla."},{status:409});
      if(p.action==="agent.batch.create") {
        const workspaceId=await personalWorkspace(supabase,userId);
        const idempotencyKey=createHash("sha256").update(body.proposalToken as string).digest("hex");
        const {data,error}=await supabase.rpc("vera_agent_execute_batch",{
          p_idempotency_key:idempotencyKey,
          p_workspace_id:workspaceId,
          p_actions:p.items
        });
        if(error) {
          console.error("[VERA_AGENT_BATCH]",{code:error.code??null,message:error.message??"Unknown error"});
          return NextResponse.json({error:"No se pudo completar el conjunto. La base de datos revirtió todas las acciones; podés volver a preparar la solicitud."},{status:409});
        }
        const results=Array.isArray(data)?data:[];
        if(results.length!==p.items.length) return NextResponse.json({error:"La ejecución no devolvió la confirmación completa del conjunto. Revisá los módulos antes de repetirlo."},{status:409});
        return NextResponse.json({success:true,action:p.action,entityId:results[0]?.entityId||"batch",createdCount:results.length,results},{status:201});
      }
      if(p.action==="movement.batch.create") {
        const workspaceId=await personalWorkspace(supabase,userId);
        const rows=p.movements.map(movement=>({user_id:userId,workspace_id:workspaceId,description:movement.description,type:movement.type,amount:movement.amount,currency:movement.currency,category:movement.category,movement_date:movement.date,account_id:movement.accountId,is_automatic:false}));
        for(const movement of p.movements) {
          const {data:duplicate,error:dupError}=await supabase.from("movements").select("id").eq("user_id",userId).eq("workspace_id",workspaceId).eq("description",movement.description).eq("type",movement.type).eq("amount",movement.amount).eq("currency",movement.currency).eq("movement_date",movement.date).gte("created_at",new Date(Date.now()-15*60_000).toISOString()).limit(1).maybeSingle();
          if(dupError) throw dupError;
          if(duplicate) return NextResponse.json({error:`El movimiento «${movement.description}» parece estar registrado. Revisá Movimientos antes de aprobar el conjunto.`},{status:409});
        }
        const {data,error}=await supabase.from("movements").insert(rows).select("id");
        if(error) throw error;
        return NextResponse.json({success:true,action:p.action,entityId:data?.[0]?.id,createdCount:data?.length??0},{status:201});
      }
      if(p.action==="movement.create") {
        const workspaceId=await personalWorkspace(supabase,userId);
        const {data:duplicate,error:dupError}=await supabase.from("movements").select("id").eq("user_id",userId).eq("workspace_id",workspaceId).eq("description",p.description).eq("type",p.type).eq("amount",p.amount).eq("currency",p.currency).eq("movement_date",p.date).gte("created_at",new Date(Date.now()-15*60_000).toISOString()).limit(1).maybeSingle();
        if(dupError) throw dupError;
        if(duplicate) return NextResponse.json({error:"Este movimiento parece haberse registrado hace unos minutos. Revisá Movimientos antes de repetirlo."},{status:409});
        const {data,error}=await supabase.from("movements").insert({user_id:userId,workspace_id:workspaceId,description:p.description,type:p.type,amount:p.amount,currency:p.currency,category:p.category,movement_date:p.date,account_id:p.accountId,is_automatic:false}).select("id").single();
        if(error) throw error;
        return NextResponse.json({success:true,action:p.action,entityId:data.id},{status:201});
      }
      if(p.action==="goal.create_with_contribution") {
        const {data:goal,error:goalError}=await supabase.from("financial_goals").insert({user_id:userId,title:p.title,target_amount:p.targetAmount,currency:p.currency,target_date:p.targetDate,status:"active"}).select("id,title,currency").single();
        if(goalError) throw goalError;
        const now=new Date().toISOString();
        const {data:contribution,error:contributionError}=await supabase.from("financial_goal_movements").insert({goal_id:goal.id,user_id:userId,type:"income",amount:p.contributionAmount,currency:p.contributionCurrency,goal_amount:p.contributionAmount,exchange_rate:1,rate_source:"same_currency",rate_at:now,category:"Aporte",description:"Aporte inicial registrado por VERA Agent",movement_date:p.contributionDate,status:"posted",source:"manual",verification_status:"not_required"}).select("id").single();
        if(contributionError) {
          const {error:rollbackError}=await supabase.from("financial_goals").delete().eq("id",goal.id).eq("user_id",userId);
          if(rollbackError) {
            console.error("[VERA_AGENT_GOAL_ROLLBACK]",{code:rollbackError.code??null,message:rollbackError.message??"Unknown error"});
            return NextResponse.json({error:"El aporte no se pudo registrar y el objetivo quedó creado. Revisá Planificación antes de volver a intentarlo."},{status:500});
          }
          return NextResponse.json({error:"No se pudo registrar el aporte. El objetivo se revirtió y no quedó guardado."},{status:500});
        }
        return NextResponse.json({success:true,action:p.action,entityId:goal.id,contributionId:contribution.id,entity:goal},{status:201});
      }
      if(p.action==="goal.create") {
        const {data,error}=await supabase.from("financial_goals").insert({user_id:userId,title:p.title,target_amount:p.targetAmount,currency:p.currency,target_date:p.targetDate,status:"active"}).select("id,title").single();
        if(error) throw error;
        return NextResponse.json({success:true,action:p.action,entityId:data.id,entity:data},{status:201});
      }
      if(p.action==="goal.contribution") {
        const {data:goal,error:goalError}=await supabase.from("financial_goals").select("id,title,currency").eq("id",p.goalId).eq("user_id",userId).maybeSingle();
        if(goalError) throw goalError;
        if(!goal) return NextResponse.json({error:"El objetivo ya no está disponible."},{status:404});
        if(goal.currency!==p.currency) return NextResponse.json({error:"La moneda del aporte debe coincidir con la del objetivo. No se aplicó ninguna conversión."},{status:409});
        const now=new Date().toISOString();
        const {data,error}=await supabase.from("financial_goal_movements").insert({goal_id:p.goalId,user_id:userId,type:"income",amount:p.amount,currency:p.currency,goal_amount:p.amount,exchange_rate:1,rate_source:"same_currency",rate_at:now,category:"Aporte",description:p.note,movement_date:p.date,status:"posted",source:"manual",verification_status:"not_required"}).select("id").single();
        if(error) throw error;
        return NextResponse.json({success:true,action:p.action,entityId:data.id},{status:201});
      }
      if(p.action==="document.movements.import") {
        const workspaceId=await personalWorkspace(supabase,userId);
        const dates=p.transactions.map(r=>r.date).sort();
        const {data:existing,error:existingError}=await supabase.from("movements").select("movement_date,description,amount,currency,type").eq("user_id",userId).gte("movement_date",dates[0]).lte("movement_date",dates[dates.length-1]).limit(5000);
        if(existingError) throw existingError;
        const duplicates=p.transactions.filter(row=>(existing??[]).some(saved=>saved.movement_date===row.date && saved.description===row.description && saved.currency===row.currency && saved.type===row.type && Math.abs(Number(saved.amount)-row.amount)<0.01));
        const fresh=p.transactions.filter(row=>!duplicates.includes(row));
        if(!fresh.length) return NextResponse.json({error:"Todos los movimientos del documento parecen estar registrados. No se agregó ninguno."},{status:409});
        const {data,error}=await supabase.from("movements").insert(fresh.map(row=>({user_id:userId,workspace_id:workspaceId,description:row.description,type:row.type,amount:row.amount,currency:row.currency,category:row.category,movement_date:row.date,account_id:null,is_automatic:false}))).select("id");
        if(error) throw error;
        return NextResponse.json({success:true,action:p.action,entityId:data?.[0]?.id,imported:data?.length??0,skippedDuplicates:duplicates.length},{status:201});
      }
      if(p.action==="plan.list.add"||p.action==="plan.list.remove"||p.action==="plan.list.update") {
        const {data:workspace,error:workspaceError}=await supabase.from("plan_ahorro_workspaces").select("shopping_list").eq("user_id",userId).maybeSingle();
        if(workspaceError) throw workspaceError;
        if(!workspace) return NextResponse.json({error:"No encontré una lista de Plan ahorro configurada."},{status:404});
        const list=Array.isArray(workspace.shopping_list)?workspace.shopping_list as Array<Record<string,unknown>>:[];
        let next=list;
        if(p.action==="plan.list.add") {
          if(list.some(item=>String(item.name).toLocaleLowerCase("es")===p.item.name.toLocaleLowerCase("es"))) return NextResponse.json({error:"Ese producto ya está en tu lista. Pedime que actualice su cantidad."},{status:409});
          next=[...list,p.item];
        } else {
          const index=list.findIndex(item=>Number(item.id)===p.itemId && String(item.name)===p.itemName);
          if(index<0) return NextResponse.json({error:"El producto ya no está en tu lista."},{status:404});
          next=[...list];
          if(p.action==="plan.list.remove") next.splice(index,1);
          else next[index]={...next[index],...(p.quantity!==undefined?{quantity:p.quantity}:{}),...(p.referencePrice!==undefined?{referencePrice:String(p.referencePrice),estimateStatus:"manual",estimateAttempted:true}:{})};
        }
        const {error}=await supabase.from("plan_ahorro_workspaces").update({shopping_list:next,updated_at:new Date().toISOString()}).eq("user_id",userId);
        if(error) throw error;
        return NextResponse.json({success:true,action:p.action,entityId:String(p.action==="plan.list.add"?p.item.id:p.itemId),updatedCount:next.length},{status:200});
      }
      if(p.action==="plan.basket.create") {
        const calculatedTotal=p.items.reduce((sum,item)=>sum+item.quantity*item.unitPrice,0);
        const {data,error}=await supabase.from("plan_ahorro_baskets").insert({user_id:userId,name:p.name,currency:p.currency,items:p.items,total:Number(calculatedTotal.toFixed(2))}).select("id").single();
        if(error) throw error;
        return NextResponse.json({success:true,action:p.action,entityId:data.id},{status:201});
      }
      if(p.action==="plan.basket.update") {
        const calculatedTotal=p.items.reduce((sum,item)=>sum+item.quantity*item.unitPrice,0);
        const {data,error}=await supabase.from("plan_ahorro_baskets").update({name:p.name,currency:p.currency,items:p.items,total:Number(calculatedTotal.toFixed(2)),captured_at:new Date().toISOString()}).eq("id",p.id).eq("user_id",userId).select("id").maybeSingle();
        if(error) throw error;
        if(!data) return NextResponse.json({error:"La canasta ya no existe o no está disponible."},{status:404});
        return NextResponse.json({success:true,action:p.action,entityId:data.id},{status:200});
      }
      if(p.action==="organizer.task.create") {
        const {data:workspace,error:workspaceError}=await supabase.from("finance_organizer_workspaces").select("id").eq("id",p.workspaceId).eq("user_id",userId).maybeSingle();
        if(workspaceError) throw workspaceError;
        if(!workspace) return NextResponse.json({error:"El espacio del Organizador ya no está disponible."},{status:404});
        const {data,error}=await supabase.from("finance_organizer_tasks").insert({
          user_id:userId,workspace_id:p.workspaceId,title:p.title,description:p.description,status:"pending",priority:p.priority,due_date:p.dueDate
        }).select("id").single();
        if(error) throw error;
        return NextResponse.json({success:true,action:p.action,entityId:data.id},{status:201});
      }
      if(p.action==="organizer.task.update") {
        const {data:workspace,error:workspaceError}=await supabase.from("finance_organizer_workspaces").select("id").eq("id",p.workspaceId).eq("user_id",userId).maybeSingle();
        if(workspaceError) throw workspaceError;
        if(!workspace) return NextResponse.json({error:"El espacio del Organizador ya no está disponible."},{status:404});
        const patch:Record<string,unknown>={updated_at:new Date().toISOString()};
        if(p.status!==undefined){patch.status=p.status;patch.completed_at=p.status==="completed"?new Date().toISOString():null;}
        if(p.dueDate!==undefined) patch.due_date=p.dueDate;
        if(p.title!==undefined) patch.title=p.title;
        if(p.description!==undefined) patch.description=p.description;
        if(p.priority!==undefined) patch.priority=p.priority;
        const {data,error}=await supabase.from("finance_organizer_tasks").update(patch).eq("id",p.taskId).eq("user_id",userId).eq("workspace_id",p.workspaceId).select("id").maybeSingle();
        if(error) throw error;
        if(!data) return NextResponse.json({error:"La tarea ya no existe en el espacio activo."},{status:404});
        return NextResponse.json({success:true,action:p.action,entityId:data.id},{status:200});
      }
      if(p.action==="organizer.event.create") {
        const workspaceId=await personalWorkspace(supabase,userId);
        const {data,error}=await supabase.from("finance_organizer_calendar_events").insert({user_id:userId,workspace_id:workspaceId,title:p.title,event_type:p.eventType,amount:p.amount,currency:p.currency,category:p.category,due_date:p.date,status:"pending",notes:p.notes}).select("id").single();
        if(error) throw error;
        return NextResponse.json({success:true,action:p.action,entityId:data.id},{status:201});
      }
      if(p.action==="organizer.event.update") {
        const {data:workspace,error:workspaceError}=await supabase.from("finance_organizer_workspaces")
          .select("id").eq("id",p.workspaceId).eq("user_id",userId).maybeSingle();
        if(workspaceError) throw workspaceError;
        if(!workspace) return NextResponse.json({error:"El espacio del Organizador ya no está disponible."},{status:404});
        const patch:Record<string,unknown>={updated_at:new Date().toISOString()};
        if(p.status==="cancelled") patch.status="cancelled";
        if(p.dueDate!==undefined) patch.due_date=p.dueDate;
        const {data,error}=await supabase.from("finance_organizer_calendar_events").update(patch)
          .eq("id",p.eventId).eq("user_id",userId).eq("workspace_id",p.workspaceId)
          .eq("status","pending").eq("due_date",p.previousDate).select("id").maybeSingle();
        if(error) throw error;
        if(!data) return NextResponse.json({error:"El evento cambió desde que preparé la propuesta o ya no está pendiente. Volvé a consultarlo antes de intentar otra vez."},{status:409});
        return NextResponse.json({success:true,action:p.action,entityId:data.id},{status:200});
      }

    }
    return NextResponse.json({error:"La operación solicitada no está disponible."},{status:400});
  } catch(error) {
    const detail=error as {code?:string;message?:string};
    console.error("[VERA_AGENT_ACTION]",{code:detail.code??null,message:detail.message??"Unknown error"});
    return NextResponse.json({error:"No pude completar la operación. No se confirmó ningún cambio."},{status:500});
  }
}
