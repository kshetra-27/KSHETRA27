import {createClient} from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://sudharshan040701-ship-it.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, OPTIONS","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="GET")return json({error:"METHOD_NOT_ALLOWED"},405);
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
  const {data:trips,error:tripError}=await admin.from("trips").select("id,origin_area,destination_area,scheduled_at,status,rider_payout_paise").eq("rider_id",userData.user.id).in("status",["assigned","started"]).order("scheduled_at");
  if(tripError)return json({error:"TRIP_LOOKUP_FAILED"},500);
  const ids=(trips??[]).map(t=>t.id);
  if(!ids.length)return json({success:true,trips:[],manifests:{}});
  const [assignments,orders,parcels]=await Promise.all([
   admin.from("trip_assignments").select("trip_id,order_id").in("trip_id",ids),
   admin.from("orders").select("id,trip_id,status,pickup_area,delivery_area,delivery_address,customer_phone,total_paise,notes,created_at").in("trip_id",ids),
   admin.from("parcel_requests").select("id,trip_id,status,pickup_area,delivery_area,parcel_stage,parcel_description,pickup_address,delivery_address,recipient_name,recipient_phone,sender_phone,waiting_minutes,quoted_fee_paise,customer_note").in("trip_id",ids)
  ]);
  if(assignments.error||orders.error||parcels.error)return json({error:"MANIFEST_LOOKUP_FAILED"},500);
  const orderIds=[...new Set([...(assignments.data??[]).map(a=>a.order_id),...(orders.data??[]).map(o=>o.id)])];
  const {data:items,error:itemError}=orderIds.length?await admin.from("order_items").select("order_id,item_name,unit,quantity").in("order_id",orderIds):{data:[],error:null};
  if(itemError)return json({error:"ORDER_ITEMS_LOOKUP_FAILED"},500);
  const manifests:Record<string,unknown>={};
  for(const trip of trips??[]){
   const tripOrderIds=new Set([...(assignments.data??[]).filter(a=>a.trip_id===trip.id).map(a=>a.order_id),...(orders.data??[]).filter(o=>o.trip_id===trip.id).map(o=>o.id)]);
   manifests[trip.id]={orders:(orders.data??[]).filter(o=>tripOrderIds.has(o.id)).map(o=>({...o,items:(items??[]).filter(i=>i.order_id===o.id)})),parcels:(parcels.data??[]).filter(p=>p.trip_id===trip.id)};
  }
  return json({success:true,trips:trips??[],manifests});
 }catch(_){return json({error:"INVALID_REQUEST"},400);}
});