import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getFinancePlanAccess } from "@/lib/server/gold-access";

export const dynamic = "force-dynamic";

async function authenticate(request: Request) {
  const header=request.headers.get("authorization")||"";
  const token=header.startsWith("Bearer ")?header.slice(7):"";
  if(!token) return {response:NextResponse.json({error:"Tu sesión no está disponible."},{status:401})};
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!url||!key) return {response:NextResponse.json({error:"Servicio no configurado."},{status:503})};
  const supabase=createClient(url,key,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const {data,error}=await supabase.auth.getUser(token);
  if(error||!data.user) return {response:NextResponse.json({error:"Tu sesión venció."},{status:401})};
  return {supabase,userId:data.user.id};
}
function validObject(value: unknown): value is Record<string,unknown> { return !!value && typeof value==="object" && !Array.isArray(value); }
function cleanList(value: unknown) {
  if(!Array.isArray(value)||value.length>300) return null;
  const result=[];
  for(const raw of value) {
    if(!validObject(raw)||typeof raw.name!=="string"||!raw.name.trim()||raw.name.length>100) return null;
    const quantity=Number(raw.quantity);
    if(!Number.isInteger(quantity)||quantity<1||quantity>999) return null;
    result.push({...raw,name:raw.name.trim(),quantity});
  }
  return result;
}
export async function GET(request:Request) {
  try {
    const auth=await authenticate(request); if("response" in auth) return auth.response;
    const {data,error}=await auth.supabase.from("plan_ahorro_workspaces").select("*").eq("user_id",auth.userId).maybeSingle();
    if(error) throw error;
    const {data:baskets,basketError}=await auth.supabase.from("plan_ahorro_baskets").select("id,name,currency,items,total,captured_at,created_at").eq("user_id",auth.userId).order("created_at",{ascending:false}).limit(100);
    if(basketError) throw basketError;
    return NextResponse.json({workspace:data??null,baskets:baskets??[]});
  } catch(error) {
    console.error("[PLAN_AHORRO_GET]",error);
    return NextResponse.json({error:"No pude recuperar Plan ahorro."},{status:500});
  }
}
export async function PUT(request:Request) {
  try {
    const auth=await authenticate(request); if("response" in auth) return auth.response;
    const body=await request.json();
    const shoppingList=cleanList(body.shopping_list);
    if(!shoppingList||!validObject(body.household)||!validObject(body.preferences)) return NextResponse.json({error:"La configuración o lista no es válida."},{status:400});
    const currency=typeof body.budget_currency==="string"?body.budget_currency:null;
    if(currency&&!/^[A-Z]{3}$/.test(currency)) return NextResponse.json({error:"Moneda no válida."},{status:400});
    const budget=body.budget_amount===null||body.budget_amount===""?null:Number(body.budget_amount);
    if(budget!==null&&(!Number.isFinite(budget)||budget<0||budget>999999999999)) return NextResponse.json({error:"Presupuesto no válido."},{status:400});
    const row={user_id:auth.userId,household:body.household,preferences:body.preferences,shopping_list:shoppingList,budget_amount:budget,budget_currency:currency,purchase_frequency:typeof body.purchase_frequency==="string"?body.purchase_frequency.slice(0,30):"Semanal",country_code:typeof body.country_code==="string"?body.country_code.slice(0,2):null,region:typeof body.region==="string"?body.region.slice(0,80):null,city:typeof body.city==="string"?body.city.slice(0,100):null,postal_code:typeof body.postal_code==="string"?body.postal_code.slice(0,20):null,updated_at:new Date().toISOString()};
    const {data,error}=await auth.supabase.from("plan_ahorro_workspaces").upsert(row,{onConflict:"user_id"}).select("user_id,updated_at").single();
    if(error) throw error;
    return NextResponse.json({success:true,workspace:data});
  } catch(error) {
    console.error("[PLAN_AHORRO_PUT]",error);
    return NextResponse.json({error:"No pude guardar la configuración de Plan ahorro."},{status:500});
  }
}
