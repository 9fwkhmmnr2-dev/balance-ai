import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getFinancePlanAccess } from "@/lib/server/gold-access";

export const dynamic = "force-dynamic";
async function authenticate(request:Request) {
  const h=request.headers.get("authorization")||"",token=h.startsWith("Bearer ")?h.slice(7):"";
  if(!token) return {response:NextResponse.json({error:"Tu sesión no está disponible."},{status:401})};
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!url||!key) return {response:NextResponse.json({error:"Servicio no configurado."},{status:503})};
  const supabase=createClient(url,key,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const {data,error}=await supabase.auth.getUser(token);
  if(error||!data.user) return {response:NextResponse.json({error:"Tu sesión venció."},{status:401})};
  return {supabase,userId:data.user.id};
}
export async function POST(request:Request) {
  try {
    const auth=await authenticate(request);if("response" in auth)return auth.response;
    const body=await request.json();
    const name=typeof body.name==="string"?body.name.trim():"";
    const currency=typeof body.currency==="string"?body.currency:"";
    const items=body.items;
    if(!name||name.length>80||!/^[A-Z]{3}$/.test(currency)||!Array.isArray(items)||!items.length||items.length>100) return NextResponse.json({error:"Revisá el nombre, moneda y productos de la canasta."},{status:400});
    let total=0;
    const safeItems=[];
    for(const item of items) {
      if(!item||typeof item.name!=="string"||!item.name.trim()||item.name.length>100||typeof item.store!=="string"||!item.store.trim()||item.store.length>100) return NextResponse.json({error:"Cada producto necesita nombre y comercio."},{status:400});
      const qty=Number(item.quantity),price=Number(item.unitPrice);
      if(!Number.isInteger(qty)||qty<1||qty>999||!Number.isFinite(price)||price<0||price>999999999999) return NextResponse.json({error:"Hay cantidades o precios inválidos."},{status:400});
      const lineTotal=Number((qty*price).toFixed(2)); total+=lineTotal;
      safeItems.push({id:Number.isSafeInteger(Number(item.id))?Number(item.id):safeItems.length+1,name:item.name.trim(),quantity:qty,unit:typeof item.unit==="string"?item.unit.slice(0,20):"unidad",ean:typeof item.ean==="string"?item.ean.slice(0,14):undefined,store:item.store.trim(),unitPrice:price,sourceUrl:typeof item.sourceUrl==="string"&&/^https?:\\/\\//i.test(item.sourceUrl)?item.sourceUrl.slice(0,500):"",lineTotal});
    }
    const access=await getFinancePlanAccess(auth.supabase,auth.userId);
    if(!access.isPlus) {
      const {count,error}=await auth.supabase.from("plan_ahorro_baskets").select("id",{count:"exact",head:true}).eq("user_id",auth.userId);
      if(error) throw error;
      if((count??0)>=2) return NextResponse.json({error:"El plan Free permite guardar hasta 2 canastas."},{status:403});
    }
    const {data,error}=await auth.supabase.from("plan_ahorro_baskets").insert({user_id:auth.userId,name,currency,items:safeItems,total:Number(total.toFixed(2))}).select("id,name,currency,items,total,captured_at,created_at").single();
    if(error) throw error;
    return NextResponse.json({success:true,basket:data},{status:201});
  } catch(error) {
    console.error("[PLAN_AHORRO_BASKET_POST]",error);
    return NextResponse.json({error:"No pude guardar la canasta."},{status:500});
  }
}
export async function DELETE(request:Request) {
  try {
    const auth=await authenticate(request);if("response" in auth)return auth.response;
    const id=new URL(request.url).searchParams.get("id")||"";
    if(!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({error:"Canasta no válida."},{status:400});
    const {data,error}=await auth.supabase.from("plan_ahorro_baskets").delete().eq("id",id).eq("user_id",auth.userId).select("id").maybeSingle();
    if(error) throw error;
    if(!data) return NextResponse.json({error:"No encontré esa canasta."},{status:404});
    return NextResponse.json({success:true,id:data.id});
  } catch(error) {
    console.error("[PLAN_AHORRO_BASKET_DELETE]",error);
    return NextResponse.json({error:"No pude eliminar la canasta."},{status:500});
  }
}
