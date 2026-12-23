import {createClient} from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://sudharshan040701-ship-it.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const validId=(v:unknown)=>typeof v==="string"&&/^[0-9a-f-]{36}$/i.test(v);
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="GET"&&req.method!=="POST")return json({success:false,error:"METHOD_NOT_ALLOWED"},405);
 try{
  const h=req.headers.get("Authorization")??"",token=h.startsWith("Bearer ")?h.slice(7):"";
  if(!token)return json({success:false,error:"SIGN_IN_REQUIRED"},401);
  const url=Deno.env.get("SUPABASE_URL"),raw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!raw||!secret)return json({success:false,error:"SERVER_CONFIGURATION_INCOMPLETE"},500);
  const auth=createClient(url,JSON.parse(raw).default,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:ud,error:ue}=await auth.auth.getUser(token);
  if(ue||!ud.user)return json({success:false,error:"INVALID_SESSION"},401);
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const actor=ud.user.id;
  const {data:profile,error:pe}=await db.from("profiles").select("role").eq("id",actor).maybeSingle();
  if(pe)return json({success:false,error:"PROFILE_LOOKUP_FAILED"},500);
  if(profile?.role!=="admin")return json({success:false,error:"ADMIN_ACCESS_REQUIRED"},403);

  if(req.method==="POST"){
   const body=await req.json().catch(()=>null);
   if(!body||!validId(body.user_id)||!["ban","unban"].includes(body.action))return json({success:false,error:"INVALID_REQUEST"},400);
   const target=body.user_id as string;
   if(target===actor)return json({success:false,error:"CANNOT_CHANGE_OWN_ACCOUNT"},400);
   const {data:targetProfile,error:tp}=await db.from("profiles").select("role").eq("id",target).maybeSingle();
   if(tp)return json({success:false,error:"TARGET_LOOKUP_FAILED"},500);
   if(!targetProfile)return json({success:false,error:"USER_NOT_FOUND"},404);
   if(targetProfile.role==="admin")return json({success:false,error:"ADMIN_ACCOUNT_PROTECTED"},403);
   const duration=body.duration;
   if(body.action==="ban"&&!["24h","168h","720h","876000h"].includes(duration))return json({success:false,error:"INVALID_BAN_DURATION"},400);
   const {data:changed,error:changeError}=await db.auth.admin.updateUserById(target,
    body.action==="ban"?{ban_duration:duration}:{ban_duration:"none"});
   if(changeError)return json({success:false,error:"ACCOUNT_UPDATE_FAILED",detail:changeError.message},400);
   return json({success:true,action:body.action,user_id:target,banned_until:changed.user?.banned_until??null});
  }

  const [{data:profiles,error:profileErr},{data:orders,error:orderErr},{data:parcels,error:parcelErr},{data:tickets,error:ticketErr}]=await Promise.all([
   db.from("profiles").select("id,full_name,phone,role,created_at").order("created_at",{ascending:false}).limit(500),
   db.from("orders").select("customer_id"),
   db.from("parcel_requests").select("customer_id"),
   db.from("support_tickets").select("customer_id")
  ]);
  if(profileErr||orderErr||parcelErr||ticketErr)return json({success:false,error:"ACTIVITY_LOOKUP_FAILED"},500);
  const orderCounts=new Map<string,number>(),parcelCounts=new Map<string,number>(),ticketCounts=new Map<string,number>();
  for(const x of orders??[])orderCounts.set(x.customer_id,(orderCounts.get(x.customer_id)??0)+1);
  for(const x of parcels??[])parcelCounts.set(x.customer_id,(parcelCounts.get(x.customer_id)??0)+1);
  for(const x of tickets??[])ticketCounts.set(x.customer_id,(ticketCounts.get(x.customer_id)??0)+1);
  const users=[];
  for(let page=1;page<=5;page++){
   const {data,error}=await db.auth.admin.listUsers({page,perPage:100});
   if(error)return json({success:false,error:"AUTH_USER_LIST_FAILED"},500);
   users.push(...data.users);
   if(data.users.length<100)break;
  }
  const authMap=new Map(users.map(u=>[u.id,u]));
  return json({success:true,users:(profiles??[]).map(p=>{
   const u=authMap.get(p.id);
   return {id:p.id,full_name:p.full_name,phone:p.phone,role:p.role,created_at:p.created_at,
    email:u?.email??null,last_sign_in_at:u?.last_sign_in_at??null,banned_until:u?.banned_until??null,
    grocery_orders:orderCounts.get(p.id)??0,parcels:parcelCounts.get(p.id)??0,support_tickets:ticketCounts.get(p.id)??0};
  }),generated_at:new Date().toISOString(),limit:500});
 }catch(_){return json({success:false,error:"INVALID_REQUEST"},400);}
});
