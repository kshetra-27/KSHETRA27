import {createClient} from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://sudharshan040701-ship-it.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(!["GET","POST"].includes(req.method))return json({error:"METHOD_NOT_ALLOWED"},405);
 try{
  const h=req.headers.get("Authorization")??"";const token=h.startsWith("Bearer ")?h.slice(7):"";
  if(!token)return json({error:"SIGN_IN_REQUIRED"},401);
  const url=Deno.env.get("SUPABASE_URL"),raw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!raw||!secret)return json({error:"SERVER_CONFIGURATION_INCOMPLETE"},500);
  const key=JSON.parse(raw).default;const auth=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:userError}=await auth.auth.getUser(token);
  if(userError||!userData.user)return json({error:"INVALID_SESSION"},401);
  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile}=await admin.from("profiles").select("role").eq("id",userData.user.id).maybeSingle();
  if(profile?.role!=="admin")return json({error:"ADMIN_ACCESS_REQUIRED"},403);
  if(req.method==="GET"){
   const {data,error}=await admin.rpc("admin_list_rider_applications");
   if(error)return json({error:"APPLICATION_LOOKUP_FAILED"},500);
   const {data:riders,error:riderError}=await admin.rpc("admin_list_approved_riders");
   if(riderError)return json({error:"RIDER_LOOKUP_FAILED"},500);
   return json({success:true,applications:data,approved_riders:riders});
  }
  const b=await req.json();
  if(b.action==="review"){
   const id=String(b.application_id??"");if(!/^[0-9a-f-]{36}$/i.test(id)||typeof b.approve!=="boolean")return json({error:"INVALID_REVIEW"},400);
   const {data,error}=await admin.rpc("admin_review_rider_application",{p_application_id:id,p_approve:b.approve,p_admin_note:typeof b.admin_note==="string"?b.admin_note.slice(0,500):null});
   if(error)return json({error:"REVIEW_FAILED"},400);return json(data);
  }
  if(b.action==="create_trip"){
   const rider=String(b.rider_id??"");const scheduled=String(b.scheduled_at??"");
   if(!/^[0-9a-f-]{36}$/i.test(rider)||!scheduled||!Number.isFinite(Date.parse(scheduled)))return json({error:"INVALID_TRIP_DETAILS"},400);
   const {data:riderProfile}=await admin.from("profiles").select("role").eq("id",rider).maybeSingle();
   if(riderProfile?.role!=="rider")return json({error:"APPROVED_RIDER_REQUIRED"},400);
   const {data:trip,error}=await admin.from("trips").insert({rider_id:rider,origin_area:"Allagadda",destination_area:"Ahobilam",scheduled_at:scheduled,status:"assigned",rider_payout_paise:20000}).select("id,rider_id,origin_area,destination_area,scheduled_at,status,rider_payout_paise").single();
   if(error)return json({error:"TRIP_CREATE_FAILED"},400);
   return json({success:true,trip});
  }
  return json({error:"UNKNOWN_ACTION"},400);
 }catch(_e){return json({error:"INVALID_REQUEST"},400);}
});