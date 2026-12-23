import {createClient} from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://sudharshan040701-ship-it.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const uuid=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"METHOD_NOT_ALLOWED"},405);
 try{
  const h=req.headers.get("Authorization")??"",token=h.startsWith("Bearer ")?h.slice(7):"";
  if(!token)return json({error:"SIGN_IN_REQUIRED"},401);
  const url=Deno.env.get("SUPABASE_URL"),raw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!raw||!secret)return json({error:"SERVER_CONFIGURATION_INCOMPLETE"},500);
  const auth=createClient(url,JSON.parse(raw).default,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:userError}=await auth.auth.getUser(token);
  if(userError||!userData.user)return json({error:"INVALID_SESSION"},401);
  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile}=await admin.from("profiles").select("role").eq("id",userData.user.id).maybeSingle();
  if(profile?.role!=="rider")return json({error:"RIDER_ACCESS_REQUIRED"},403);
  const body=await req.json();
  if(!["order","parcel"].includes(body.kind)||!uuid(body.booking_id)||typeof body.pin!=="string"||!/^[0-9]{6}$/.test(body.pin)||typeof body.recipient_name!=="string")return json({error:"INVALID_DELIVERY_DETAILS"},400);
  const {data,error}=await admin.rpc("rider_complete_delivery",{p_kind:body.kind,p_booking_id:body.booking_id,p_pin:body.pin,p_recipient_name:body.recipient_name.trim(),p_rider_id:userData.user.id});
  if(error)return json({error:"DELIVERY_CONFIRMATION_FAILED"},500);
  if(!data?.success)return json(data,400);
  return json(data);
 }catch(_){return json({error:"INVALID_REQUEST"},400);}
});