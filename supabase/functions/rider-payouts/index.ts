import {createClient} from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://sudharshan040701-ship-it.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="GET"&&req.method!=="POST")return json({success:false,error:"METHOD_NOT_ALLOWED"},405);
 try{
  const h=req.headers.get("Authorization")??"",token=h.startsWith("Bearer ")?h.slice(7):"";
  if(!token)return json({success:false,error:"SIGN_IN_REQUIRED"},401);
  const url=Deno.env.get("SUPABASE_URL"),raw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!raw||!secret)return json({success:false,error:"SERVER_CONFIGURATION_INCOMPLETE"},500);
  const auth=createClient(url,JSON.parse(raw).default,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:userError}=await auth.auth.getUser(token);
  if(userError||!userData.user)return json({success:false,error:"INVALID_SESSION"},401);
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const actor=userData.user.id;
  const {data:profile,error:profileError}=await db.from("profiles").select("role").eq("id",actor).maybeSingle();
  if(profileError)return json({success:false,error:"PROFILE_LOOKUP_FAILED"},500);
  const role=profile?.role;
  if(role!=="admin"&&role!=="rider")return json({success:false,error:"RIDER_OR_ADMIN_ACCESS_REQUIRED"},403);
  if(req.method==="POST"){
   if(role!=="admin")return json({success:false,error:"ADMIN_ACCESS_REQUIRED"},403);
   const body=await req.json().catch(()=>null);
   const id=typeof body?.payout_id==="string"?body.payout_id:"";
   const date=typeof body?.paid_date==="string"?body.paid_date:"";
   const reference=typeof body?.payment_reference==="string"?body.payment_reference.trim():"";
   const note=typeof body?.admin_note==="string"?body.admin_note.trim():"";
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)||!/^(20\d{2})-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(date)||reference.length>120||note.length>500)
    return json({success:false,error:"INVALID_SETTLEMENT_DETAILS"},400);
   const paidAt=new Date(date+"T12:00:00+05:30").toISOString();
   const {data,error}=await db.from("rider_payouts").update({status:"paid",paid_at:paidAt,payment_reference:reference||null,admin_note:note||null,recorded_by:actor,updated_at:new Date().toISOString()}).eq("id",id).eq("status","pending").select("id,trip_id,rider_id,amount_paise,status,paid_at,payment_reference,admin_note").maybeSingle();
   if(error)return json({success:false,error:"SETTLEMENT_SAVE_FAILED",detail:error.message},400);
   if(!data)return json({success:false,error:"PAYOUT_ALREADY_PAID_OR_NOT_FOUND"},409);
   return json({success:true,payout:data,recorded:true,transfer_note:"This records a payment made outside KSHETRA27; it does not transfer funds."});
  }
  let query=db.from("rider_payouts").select("id,trip_id,rider_id,amount_paise,status,paid_at,payment_reference,admin_note,created_at").order("created_at",{ascending:false}).limit(1000);
  if(role==="rider")query=query.eq("rider_id",actor);
  const {data:payouts,error}=await query;
  if(error)return json({success:false,error:"PAYOUT_HISTORY_UNAVAILABLE"},500);
  const rows=payouts??[];
  const riderIds=[...new Set(rows.map((p:any)=>p.rider_id))];
  const tripIds=[...new Set(rows.map((p:any)=>p.trip_id))];
  const [profilesResult,tripsResult]=await Promise.all([
   role==="admin"&&riderIds.length?db.from("profiles").select("id,full_name,phone").in("id",riderIds):Promise.resolve({data:[],error:null}),
   tripIds.length?db.from("trips").select("id,origin_area,destination_area,scheduled_at,status").in("id",tripIds):Promise.resolve({data:[],error:null})
  ]);
  if(profilesResult.error||tripsResult.error)return json({success:false,error:"PAYOUT_DETAILS_UNAVAILABLE"},500);
  const riders=new Map((profilesResult.data??[]).map((p:any)=>[p.id,p]));
  const trips=new Map((tripsResult.data??[]).map((t:any)=>[t.id,t]));
  const enriched=rows.map((p:any)=>({...p,rider:role==="admin"?(riders.get(p.rider_id)??null):undefined,trip:trips.get(p.trip_id)??null}));
  const total=(items:any[])=>items.reduce((s:number,p:any)=>s+Number(p.amount_paise||0),0);
  if(role==="rider"){
   return json({success:true,role,payouts:enriched,summary:{pending_paise:total(rows.filter((p:any)=>p.status==="pending")),paid_paise:total(rows.filter((p:any)=>p.status==="paid")),total_paise:total(rows)}});
  }
  const byRider=new Map<string,any>();
  for(const p of rows){
   const x=byRider.get(p.rider_id)||{rider_id:p.rider_id,rider:riders.get(p.rider_id)??null,pending_paise:0,paid_paise:0,trip_count:0};
   x.trip_count++;if(p.status==="paid")x.paid_paise+=Number(p.amount_paise);else x.pending_paise+=Number(p.amount_paise);
   byRider.set(p.rider_id,x);
  }
  return json({success:true,role,payouts:enriched,riders:[...byRider.values()],summary:{pending_paise:total(rows.filter((p:any)=>p.status==="pending")),paid_paise:total(rows.filter((p:any)=>p.status==="paid")),total_paise:total(rows),trip_count:rows.length}});
 }catch(e){return json({success:false,error:"PAYOUT_SERVICE_ERROR",detail:String((e as Error)?.message??"")},500);}
});