import {createClient} from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://sudharshan040701-ship-it.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin"};
const json=(b:unknown,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(!["GET","POST"].includes(req.method))return json({error:"METHOD_NOT_ALLOWED"},405);
 try{
  const h=req.headers.get("Authorization")??"",token=h.startsWith("Bearer ")?h.slice(7):"";
  if(!token)return json({error:"SIGN_IN_REQUIRED"},401);
  const url=Deno.env.get("SUPABASE_URL"),raw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!raw||!secret)return json({error:"SERVER_CONFIGURATION_INCOMPLETE"},500);
  const auth=createClient(url,JSON.parse(raw).default,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:u,error:ue}=await auth.auth.getUser(token);if(ue||!u.user)return json({error:"INVALID_SESSION"},401);
  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile}=await admin.from("profiles").select("role").eq("id",u.user.id).maybeSingle();
  if(profile?.role!=="admin")return json({error:"ADMIN_ACCESS_REQUIRED"},403);
  if(req.method==="GET"){const {data,error}=await admin.rpc("admin_list_parcel_requests");if(error)return json({error:"PARCEL_LIST_FAILED"},500);return json({success:true,requests:data});}
  const b=await req.json();
  if(b.action!=="update")return json({error:"UNKNOWN_ACTION"},400);
  const id=String(b.id??"");if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"INVALID_ID"},400);
  const fee=b.fee_rupees==null?null:Math.round(Number(b.fee_rupees)*100);
  if(fee!==null&&(!Number.isSafeInteger(fee)||fee<0||fee>500000))return json({error:"INVALID_FEE"},400);
  const trip=b.trip_id==null?null:String(b.trip_id);
  if(trip!==null&&!/^[0-9a-f-]{36}$/i.test(trip))return json({error:"INVALID_TRIP_ID"},400);
  const {data,error}=await admin.rpc("admin_update_parcel_request",{p_id:id,p_status:String(b.status??""),p_fee_paise:fee,p_trip_id:trip,p_note:typeof b.note==="string"?b.note.slice(0,500):null});
  if(error)return json({error:"PARCEL_UPDATE_FAILED"},400);return json(data);
 }catch(_e){return json({error:"INVALID_REQUEST"},400);}
});