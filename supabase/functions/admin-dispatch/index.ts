import {createClient} from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://sudharshan040701-ship-it.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const uuid=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(!["GET","POST"].includes(req.method))return json({error:"METHOD_NOT_ALLOWED"},405);
 try{
  const h=req.headers.get("Authorization")??"",token=h.startsWith("Bearer ")?h.slice(7):"";
  if(!token)return json({error:"SIGN_IN_REQUIRED"},401);
  const url=Deno.env.get("SUPABASE_URL"),raw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!raw||!secret)return json({error:"SERVER_CONFIGURATION_INCOMPLETE"},500);
  const key=JSON.parse(raw).default,auth=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:userError}=await auth.auth.getUser(token);
  if(userError||!userData.user)return json({error:"INVALID_SESSION"},401);
  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile}=await admin.from("profiles").select("role").eq("id",userData.user.id).maybeSingle();
  if(profile?.role!=="admin")return json({error:"ADMIN_ACCESS_REQUIRED"},403);
  if(req.method==="GET"){
   const [trips,orders,parcels]=await Promise.all([
    admin.from("trips").select("id,rider_id,scheduled_at,status,origin_area,destination_area").eq("status","assigned").order("scheduled_at"),
    admin.from("orders").select("id,order_type,status,pickup_area,delivery_area,delivery_address,customer_phone,total_paise,created_at,notes").eq("order_type","grocery").is("trip_id",null).in("status",["accepted","packed"]).order("created_at"),
    admin.from("parcel_requests").select("id,pickup_area,delivery_area,parcel_stage,parcel_description,pickup_address,delivery_address,recipient_name,recipient_phone,sender_phone,waiting_minutes,quoted_fee_paise,status,created_at").is("trip_id",null).eq("status","accepted").order("created_at")
   ]);
   if(trips.error||orders.error||parcels.error)return json({error:"DISPATCH_QUEUE_LOOKUP_FAILED"},500);
   const riderIds=[...new Set((trips.data??[]).map(t=>t.rider_id))];
   const {data:riders,error}=riderIds.length?await admin.from("profiles").select("id,full_name,phone").in("id",riderIds):{data:[],error:null};
   if(error)return json({error:"RIDER_LOOKUP_FAILED"},500);
   const map=new Map((riders??[]).map(r=>[r.id,{name:r.full_name??"Rider",phone:r.phone??""}]));
   return json({success:true,trips:(trips.data??[]).map(t=>({...t,rider:map.get(t.rider_id)??{name:"Rider",phone:""}})),orders:orders.data??[],parcels:parcels.data??[]});
  }
  const body=await req.json();
  if(!uuid(body.trip_id))return json({error:"INVALID_TRIP_ID"},400);
  if(body.action==="assign_order"&&uuid(body.order_id)){
   const {data,error}=await admin.rpc("admin_dispatch_assign_order",{p_order_id:body.order_id,p_trip_id:body.trip_id});
   if(error)return json({error:error.message.includes("ORDER_NOT_FOUND")?"ORDER_NOT_FOUND":error.message.includes("ORDER_NOT_READY")?"ORDER_NOT_READY_OR_ALREADY_ASSIGNED":error.message.includes("TRIP_NOT_AVAILABLE")?"TRIP_NOT_AVAILABLE":"ORDER_ASSIGNMENT_FAILED"},400);
   return json(data);
  }
  if(body.action==="assign_parcel"&&uuid(body.parcel_id)){
   const {data,error}=await admin.rpc("admin_dispatch_assign_parcel",{p_parcel_id:body.parcel_id,p_trip_id:body.trip_id});
   if(error)return json({error:error.message.includes("PARCEL_NOT_FOUND")?"PARCEL_NOT_FOUND":error.message.includes("PARCEL_NOT_ACCEPTED")?"PARCEL_NOT_ACCEPTED_OR_ALREADY_ASSIGNED":error.message.includes("TRIP_NOT_AVAILABLE")?"TRIP_NOT_AVAILABLE":"PARCEL_ASSIGNMENT_FAILED"},400);
   return json(data);
  }
  return json({error:"INVALID_DISPATCH_ACTION"},400);
 }catch(_){return json({error:"INVALID_REQUEST"},400);}
});