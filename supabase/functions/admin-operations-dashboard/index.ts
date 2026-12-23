import {createClient} from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://sudharshan040701-ship-it.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, OPTIONS","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="GET")return json({error:"METHOD_NOT_ALLOWED"},405);
 try{
  const header=req.headers.get("Authorization")??"",token=header.startsWith("Bearer ")?header.slice(7):"";
  if(!token)return json({error:"SIGN_IN_REQUIRED"},401);
  const url=Deno.env.get("SUPABASE_URL"),raw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!raw||!secret)return json({error:"SERVER_CONFIGURATION_INCOMPLETE"},500);
  const key=JSON.parse(raw).default;
  const auth=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:userError}=await auth.auth.getUser(token);
  if(userError||!userData.user)return json({error:"INVALID_SESSION"},401);
  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile}=await admin.from("profiles").select("role").eq("id",userData.user.id).maybeSingle();
  if(profile?.role!=="admin")return json({error:"ADMIN_ACCESS_REQUIRED"},403);
  const today=new Date();today.setHours(0,0,0,0);
  const [trips,orders,parcels,activeTrips,todaysOrders,openParcels,locations]=await Promise.all([
   admin.from("trips").select("id,rider_id,origin_area,destination_area,scheduled_at,status,rider_payout_paise").order("scheduled_at",{ascending:false}).limit(40),
   admin.from("orders").select("id,status,pickup_area,delivery_area,total_paise,payment_status,created_at").order("created_at",{ascending:false}).limit(30),
   admin.from("parcel_requests").select("id,pickup_area,delivery_area,parcel_stage,status,quoted_fee_paise,created_at,recipient_name").order("created_at",{ascending:false}).limit(30),
   admin.from("trips").select("id",{count:"exact",head:true}).in("status",["assigned","started"]),
   admin.from("orders").select("id",{count:"exact",head:true}).gte("created_at",today.toISOString()),
   admin.from("parcel_requests").select("id",{count:"exact",head:true}).not("status","in",'("delivered","cancelled")'),
   admin.from("trip_locations").select("trip_id,latitude,longitude,accuracy_m,updated_at").gte("updated_at",new Date(Date.now()-120000).toISOString())
  ]);
  for(const [name,result] of [["trips",trips],["orders",orders],["parcels",parcels],["activeTrips",activeTrips],["todaysOrders",todaysOrders],["openParcels",openParcels],["locations",locations]] as const){if(result.error)return json({error:name.toUpperCase()+"_LOOKUP_FAILED"},500);}
  const riderIds=[...new Set((trips.data??[]).map(t=>t.rider_id))];
  const {data:riders,error:riderError}=riderIds.length?await admin.from("profiles").select("id,full_name,phone").in("id",riderIds):{data:[],error:null};
  if(riderError)return json({error:"RIDER_LOOKUP_FAILED"},500);
  const riderMap=new Map((riders??[]).map(r=>[r.id,{name:r.full_name??"Rider",phone:r.phone??""}]));
  const locationMap=new Map((locations.data??[]).map(l=>[l.trip_id,l]));
  const tripRows=(trips.data??[]).map(t=>({...t,rider:riderMap.get(t.rider_id)??{name:"Rider",phone:""},live_location:t.status==="started"?(locationMap.get(t.id)??null):null}));
  return json({success:true,metrics:{active_trips:activeTrips.count??0,todays_orders:todaysOrders.count??0,open_parcels:openParcels.count??0},trips:tripRows,orders:orders.data??[],parcels:parcels.data??[],generated_at:new Date().toISOString()});
 }catch(_){return json({error:"INVALID_REQUEST"},400);}
});