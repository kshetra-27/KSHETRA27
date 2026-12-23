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
  const [orders,parcels,trips,expenses,payouts]=await Promise.all([
   allRows(db,"orders","id,created_at,status,total_paise,subtotal_paise,delivery_fee_paise,payment_status"),
   allRows(db,"parcel_requests","id,created_at,status,quoted_fee_paise"),
   allRows(db,"trips","id,scheduled_at,status,rider_payout_paise,origin_area,destination_area"),
   allRows(db,"operating_expenses","id,expense_date,category,amount_paise,note,created_at"),
   allRows(db,"rider_payouts","id,trip_id,rider_id,amount_paise,status,paid_at,payment_reference,admin_note,created_at")
  ]);
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata"}).format(new Date());
  const month=today.slice(0,7);
  const requestedMonth=new URL(req.url).searchParams.get("month");
  if(requestedMonth!==null&&!/^(20\\d{2})-(0[1-9]|1[0-2])$/.test(requestedMonth))return json({success:false,error:"INVALID_MONTH"},400);
  const reportMonth=requestedMonth??month;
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
  const mOrders=deliveredOrders.filter(x=>String(x.created_at).slice(0,7)===reportMonth);
  const mParcels=deliveredParcels.filter(x=>String(x.created_at).slice(0,7)===reportMonth);
  const mTrips=completedTrips.filter(x=>String(x.scheduled_at).slice(0,7)===reportMonth);
  const mExpenses=expenses.filter(x=>String(x.expense_date).slice(0,7)===reportMonth);
  const mDelivery=mOrders.reduce((s:number,x:any)=>s+paise(x.delivery_fee_paise),0)+mParcels.reduce((s:number,x:any)=>s+paise(x.quoted_fee_paise),0);
  const mPayout=mTrips.reduce((s:number,x:any)=>s+paise(x.rider_payout_paise),0);
  const mExpenseTotal=mExpenses.reduce((s:number,x:any)=>s+paise(x.amount_paise),0);
  const tripById=new Map(trips.map((x:any)=>[x.id,x]));
  const monthPayouts=payouts.filter((p:any)=>String((tripById.get(p.trip_id) as any)?.scheduled_at??"").slice(0,7)===reportMonth);
  const monthSettlements=payouts.filter((p:any)=>p.status==="paid"&&String(p.paid_at??"").slice(0,7)===reportMonth);
  const mPaidGrocery=mOrders.filter((x:any)=>String(x.payment_status??"").toLowerCase()==="paid");
  const mFuel=mExpenses.filter((x:any)=>x.category==="fuel").reduce((s:number,x:any)=>s+paise(x.amount_paise),0);
  const mMaintenance=mExpenses.filter((x:any)=>x.category==="maintenance").reduce((s:number,x:any)=>s+paise(x.amount_paise),0);
  const mOther=mExpenses.filter((x:any)=>x.category==="other").reduce((s:number,x:any)=>s+paise(x.amount_paise),0);
  const mPayoutSettled=monthSettlements.reduce((s:number,x:any)=>s+paise(x.amount_paise),0);
  const mPayoutPending=monthPayouts.filter((x:any)=>x.status==="pending").reduce((s:number,x:any)=>s+paise(x.amount_paise),0);
  const monthReport={
   month:reportMonth,
   delivered_grocery_orders:mOrders.length,delivered_parcels:mParcels.length,completed_trips:mTrips.length,
   delivery_revenue_paise:mDelivery,
   paid_grocery_delivery_charges_paise:mPaidGrocery.reduce((s:number,x:any)=>s+paise(x.delivery_fee_paise),0),
   grocery_product_value_paise:mOrders.reduce((s:number,x:any)=>s+paise(x.subtotal_paise),0),
   rider_payout_accrued_paise:mPayout,
   rider_payout_settled_cash_paise:mPayoutSettled,
   rider_payout_pending_paise:mPayoutPending,
   expenses_paise:mExpenseTotal,fuel_paise:mFuel,maintenance_paise:mMaintenance,other_expenses_paise:mOther,
   estimated_operating_surplus_paise:mDelivery-mPayout-mExpenseTotal,
   details:{
    grocery_orders:mOrders.map((x:any)=>({id:x.id,booking_date:x.created_at,delivery_fee_paise:paise(x.delivery_fee_paise),product_value_paise:paise(x.subtotal_paise),payment_status:x.payment_status})),
    parcels:mParcels.map((x:any)=>({id:x.id,booking_date:x.created_at,parcel_fee_paise:paise(x.quoted_fee_paise),collection_status:"not separately tracked"})),
    trips:mTrips.map((x:any)=>({id:x.id,trip_date:x.scheduled_at,rider_payout_paise:paise(x.rider_payout_paise)})),
    expenses:mExpenses.map((x:any)=>({id:x.id,expense_date:x.expense_date,category:x.category,amount_paise:paise(x.amount_paise),note:x.note})),
    settlements:monthSettlements.map((x:any)=>({trip_id:x.trip_id,settlement_date:x.paid_at,amount_paise:paise(x.amount_paise),payment_reference:x.payment_reference}))
   },
   basis:{booking_revenue:"Delivered bookings are grouped by booking created_at month because delivered_at is not stored.",trips:"Completed trips and accrued rider payouts are grouped by scheduled_at month because completed_at is not stored.",expenses:"Operating expenses are grouped by expense_date.",settlements:"Paid rider settlements are grouped by paid_at month. This cash settlement total can differ from the month's accrued payout cost.",parcel_collection:"Parcel payment collection is not separately tracked; parcel fees are included in delivery revenue but not in confirmed cash collected."}
  };
  return json({success:true,as_of:today,month,selected_month:reportMonth,month_report:monthReport,all_time:{delivered_grocery_orders:deliveredOrders.length,delivered_parcels:deliveredParcels.length,completed_trips:completedTrips.length,delivery_revenue_paise:deliveryRevenue,paid_delivery_revenue_paise:paidDeliveryRevenue,grocery_product_value_paise:groceryValue,rider_payout_paise:riderPayout,expenses_paise:expensesTotal,fuel_paise:fuel,maintenance_paise:maintenance,other_expenses_paise:other,estimated_operating_surplus_paise:deliveryRevenue-riderPayout-expensesTotal},current_month:{delivered_grocery_orders:deliveredOrders.filter(x=>String(x.created_at).slice(0,7)===month).length,delivered_parcels:deliveredParcels.filter(x=>String(x.created_at).slice(0,7)===month).length,completed_trips:completedTrips.filter(x=>String(x.scheduled_at).slice(0,7)===month).length,delivery_revenue_paise:deliveredOrders.filter(x=>String(x.created_at).slice(0,7)===month).reduce((s:number,x:any)=>s+paise(x.delivery_fee_paise),0)+deliveredParcels.filter(x=>String(x.created_at).slice(0,7)===month).reduce((s:number,x:any)=>s+paise(x.quoted_fee_paise),0),rider_payout_paise:completedTrips.filter(x=>String(x.scheduled_at).slice(0,7)===month).reduce((s:number,x:any)=>s+paise(x.rider_payout_paise),0),expenses_paise:expenses.filter(x=>String(x.expense_date).slice(0,7)===month).reduce((s:number,x:any)=>s+paise(x.amount_paise),0),estimated_operating_surplus_paise:deliveredOrders.filter(x=>String(x.created_at).slice(0,7)===month).reduce((s:number,x:any)=>s+paise(x.delivery_fee_paise),0)+deliveredParcels.filter(x=>String(x.created_at).slice(0,7)===month).reduce((s:number,x:any)=>s+paise(x.quoted_fee_paise),0)-completedTrips.filter(x=>String(x.scheduled_at).slice(0,7)===month).reduce((s:number,x:any)=>s+paise(x.rider_payout_paise),0)-expenses.filter(x=>String(x.expense_date).slice(0,7)===month).reduce((s:number,x:any)=>s+paise(x.amount_paise),0)},recent_expenses:expenses.sort((a:any,b:any)=>String(b.expense_date).localeCompare(String(a.expense_date))).slice(0,30),notes:{delivery_revenue:"Delivered booking delivery charges and parcel fees; not grocery product value.",paid_delivery_revenue:"Only delivered grocery orders whose payment_status is exactly paid; parcel collection status is not separately recorded.",operating_surplus:"Delivery revenue minus completed-trip rider payouts and entered operating expenses; excludes taxes, shop settlements, refunds and other overhead."}});
 }catch(e){return json({success:false,error:"FINANCIAL_DATA_UNAVAILABLE",detail:String((e as Error)?.message??"")},500);}
});
