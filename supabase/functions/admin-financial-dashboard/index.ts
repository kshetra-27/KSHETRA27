import {createClient} from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://sudharshan040701-ship-it.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const paise=(v:number)=>Math.round(Number(v)||0);
const monthKey=(d:string)=>d.slice(0,7);
async function allRows(db:any,table:string,select:string){
 const out:any[]=[];for(let from=0;from<5000;from+=1000){
  const {data,error}=await db.from(table).select(select).range(from,from+999);
  if(error)throw error;out.push(...(data??[]));if(!data||data.length<1000)break;
 }return out;
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="GET"&&req.method!=="POST")return json({success:false,error:"METHOD_NOT_ALLOWED"},405);
 try{
  const authHeader=req.headers.get("Authorization")??"",token=authHeader.startsWith("Bearer ")?authHeader.slice(7):"";
  if(!token)return json({success:false,error:"SIGN_IN_REQUIRED"},401);
  const url=Deno.env.get("SUPABASE_URL"),raw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!raw||!secret)return json({success:false,error:"SERVER_CONFIGURATION_INCOMPLETE"},500);
  const auth=createClient(url,JSON.parse(raw).default,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:ud,error:ue}=await auth.auth.getUser(token);if(ue||!ud.user)return json({success:false,error:"INVALID_SESSION"},401);
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const actor=ud.user.id;
  const {data:profile,error:pe}=await db.from("profiles").select("role").eq("id",actor).maybeSingle();
  if(pe)return json({success:false,error:"PROFILE_LOOKUP_FAILED"},500);
  if(profile?.role!=="admin")return json({success:false,error:"ADMIN_ACCESS_REQUIRED"},403);
  if(req.method==="POST"){
   const body=await req.json().catch(()=>null);
   const amount=Number(body?.amount_rupees),category=body?.category,note=typeof body?.note==="string"?body.note.trim():"";
   const date=body?.expense_date;
   if(!body||!["fuel","maintenance","other"].includes(category)||!Number.isFinite(amount)||amount<=0||amount>10000000||note.length<2||note.length>300||!/^(20\d{2})-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(date??""))
    return json({success:false,error:"INVALID_EXPENSE"},400);
   const {data,error}=await db.from("operating_expenses").insert({expense_date:date,category,amount_paise:Math.round(amount*100),note,created_by:actor}).select("id,expense_date,category,amount_paise,note,created_at").single();
   if(error)return json({success:false,error:"EXPENSE_SAVE_FAILED",detail:error.message},400);
   return json({success:true,expense:data});
  }
  const [orders,parcels,trips,expenses]=await Promise.all([
   allRows(db,"orders","id,created_at,status,total_paise,subtotal_paise,delivery_fee_paise,payment_status"),
   allRows(db,"parcel_requests","id,created_at,status,quoted_fee_paise"),
   allRows(db,"trips","id,scheduled_at,status,rider_payout_paise,origin_area,destination_area"),
   allRows(db,"operating_expenses","id,expense_date,category,amount_paise,note,created_at")
  ]);
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata"}).format(new Date());
  const month=today.slice(0,7);
  const deliveredOrders=orders.filter((x:any)=>x.status==="delivered");
  const deliveredParcels=parcels.filter((x:any)=>x.status==="delivered");
  const completedTrips=trips.filter((x:any)=>x.status==="completed");
  const deliveryRevenue=deliveredOrders.reduce((s:number,x:any)=>s+paise(x.delivery_fee_paise),0)+deliveredParcels.reduce((s:number,x:any)=>s+paise(x.quoted_fee_paise),0);
  const groceryValue=deliveredOrders.reduce((s:number,x:any)=>s+paise(x.subtotal_paise),0);
  const paidOrders=orders.filter((x:any)=>x.status==="delivered"&&String(x.payment_status??"").toLowerCase()==="paid");
  const paidDeliveryRevenue=paidOrders.reduce((s:number,x:any)=>s+paise(x.delivery_fee_paise),0);
  const riderPayout=completedTrips.reduce((s:number,x:any)=>s+paise(x.rider_payout_paise),0);
  const expensesTotal=expenses.reduce((s:number,x:any)=>s+paise(x.amount_paise),0);
  const fuel=expenses.filter((x:any)=>x.category==="fuel").reduce((s:number,x:any)=>s+paise(x.amount_paise),0);
  const maintenance=expenses.filter((x:any)=>x.category==="maintenance").reduce((s:number,x:any)=>s+paise(x.amount_paise),0);
  const other=expenses.filter((x:any)=>x.category==="other").reduce((s:number,x:any)=>s+paise(x.amount_paise),0);
  const thisMonth=(arr:any[],field:string)=>arr.filter(x=>String(x[field]??"").slice(0,7)===month);
  const mOrders=deliveredOrders.filter(x=>String(x.created_at).slice(0,7)===month);
  const mParcels=deliveredParcels.filter(x=>String(x.created_at).slice(0,7)===month);
  const mTrips=completedTrips.filter(x=>String(x.scheduled_at).slice(0,7)===month);
  const mExpenses=thisMonth(expenses,"expense_date");
  const mDelivery=mOrders.reduce((s:number,x:any)=>s+paise(x.delivery_fee_paise),0)+mParcels.reduce((s:number,x:any)=>s+paise(x.quoted_fee_paise),0);
  const mPayout=mTrips.reduce((s:number,x:any)=>s+paise(x.rider_payout_paise),0);
  const mExpenseTotal=mExpenses.reduce((s:number,x:any)=>s+paise(x.amount_paise),0);
  return json({success:true,as_of:today,month,all_time:{delivered_grocery_orders:deliveredOrders.length,delivered_parcels:deliveredParcels.length,completed_trips:completedTrips.length,delivery_revenue_paise:deliveryRevenue,paid_delivery_revenue_paise:paidDeliveryRevenue,grocery_product_value_paise:groceryValue,rider_payout_paise:riderPayout,expenses_paise:expensesTotal,fuel_paise:fuel,maintenance_paise:maintenance,other_expenses_paise:other,estimated_operating_surplus_paise:deliveryRevenue-riderPayout-expensesTotal},current_month:{delivered_grocery_orders:mOrders.length,delivered_parcels:mParcels.length,completed_trips:mTrips.length,delivery_revenue_paise:mDelivery,rider_payout_paise:mPayout,expenses_paise:mExpenseTotal,estimated_operating_surplus_paise:mDelivery-mPayout-mExpenseTotal},recent_expenses:expenses.sort((a:any,b:any)=>String(b.expense_date).localeCompare(String(a.expense_date))).slice(0,30),notes:{delivery_revenue:"Delivered booking delivery charges and parcel fees; not grocery product value.",paid_delivery_revenue:"Only delivered grocery orders whose payment_status is exactly paid; parcel collection status is not separately recorded.",operating_surplus:"Delivery revenue minus completed-trip rider payouts and entered operating expenses; excludes taxes, shop settlements, refunds and other overhead."}});
 }catch(e){return json({success:false,error:"FINANCIAL_DATA_UNAVAILABLE",detail:String((e as Error)?.message??"")},500);}
});
