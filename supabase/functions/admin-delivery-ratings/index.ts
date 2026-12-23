import {createClient} from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://sudharshan040701-ship-it.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="GET"&&req.method!=="POST")return json({success:false,error:"METHOD_NOT_ALLOWED"},405);
 try{
  const header=req.headers.get("Authorization")??"",token=header.startsWith("Bearer ")?header.slice(7):"";
  if(!token)return json({success:false,error:"SIGN_IN_REQUIRED"},401);
  const url=Deno.env.get("SUPABASE_URL"),raw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!raw||!secret)return json({success:false,error:"SERVER_CONFIGURATION_INCOMPLETE"},500);
  const key=JSON.parse(raw).default;
  const auth=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:userError}=await auth.auth.getUser(token);
  if(userError||!userData.user)return json({success:false,error:"INVALID_SESSION"},401);
  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile,error:profileError}=await admin.from("profiles").select("role").eq("id",userData.user.id).maybeSingle();
  if(profileError)return json({success:false,error:"PROFILE_LOOKUP_FAILED"},500);
  if(profile?.role!=="admin")return json({success:false,error:"ADMIN_ACCESS_REQUIRED"},403);
  if(req.method==="POST"){
   const body=await req.json().catch(()=>null);
   const ratingId=typeof body?.rating_id==="string"?body.rating_id:"";
   const status=body?.status;
   const response=typeof body?.admin_response==="string"?body.admin_response.trim():"";
   const resolution=typeof body?.resolution_note==="string"?body.resolution_note.trim():"";
   if(!/^[0-9a-f-]{36}$/i.test(ratingId)||!["open","in_progress","resolved","dismissed"].includes(status)||
      response.length>1000||resolution.length>2000)
    return json({success:false,error:"INVALID_REVIEW_DETAILS"},400);
   const {data:rating,error:ratingError}=await admin.from("delivery_ratings").select("id").eq("id",ratingId).maybeSingle();
   if(ratingError)return json({success:false,error:"RATING_LOOKUP_FAILED"},500);
   if(!rating)return json({success:false,error:"RATING_NOT_FOUND"},404);
   const {data:review,error:reviewError}=await admin.from("delivery_rating_reviews").upsert({
    rating_id:ratingId,status,admin_response:response||null,resolution_note:resolution||null,
    admin_id:userData.user.id,updated_at:new Date().toISOString()
   },{onConflict:"rating_id"}).select("id,rating_id,status,admin_response,resolution_note,admin_id,created_at,updated_at").single();
   if(reviewError)return json({success:false,error:"REVIEW_SAVE_FAILED"},500);
   return json({success:true,review});
  }

  const all=[];
  const pageSize=500;
  for(let offset=0;offset<10000;offset+=pageSize){
   const {data,error}=await admin.from("delivery_ratings")
    .select("id,order_id,parcel_id,rider_id,trip_id,rider_rating,service_rating,feedback,created_at")
    .order("created_at",{ascending:false}).range(offset,offset+pageSize-1);
   if(error)return json({success:false,error:"RATINGS_LOOKUP_FAILED"},500);
   all.push(...(data??[]));
   if(!data||data.length<pageSize)break;
  }
  const riderIds=[...new Set(all.map(r=>r.rider_id).filter(Boolean))];
  const {data:riders,error:riderError}=riderIds.length
   ?await admin.from("profiles").select("id,full_name").in("id",riderIds)
   :{data:[],error:null};
  if(riderError)return json({success:false,error:"RIDER_LOOKUP_FAILED"},500);
  const names=new Map((riders??[]).map(r=>[r.id,r.full_name??"Rider"]));
  const average=(rows,key)=>rows.length?Number((rows.reduce((sum,r)=>sum+Number(r[key]||0),0)/rows.length).toFixed(2)):null;
  const byRider=new Map();
  for(const row of all){
   if(!byRider.has(row.rider_id))byRider.set(row.rider_id,[]);
   byRider.get(row.rider_id).push(row);
  }
  const riderSummaries=[...byRider.entries()].map(([riderId,rows])=>({
   rider_id:riderId,rider_name:names.get(riderId)??"Rider",rating_count:rows.length,
   average_rider_rating:average(rows,"rider_rating"),average_service_rating:average(rows,"service_rating")
  })).sort((a,b)=>a.average_rider_rating-b.average_rider_rating);
  const present=row=>({
   id:row.id,booking_type:row.order_id?"Grocery order":"Parcel",
   booking_reference:(row.order_id??row.parcel_id).slice(0,8).toUpperCase(),
   rider_name:names.get(row.rider_id)??"Rider",
   rider_rating:row.rider_rating,service_rating:row.service_rating,
   feedback:row.feedback??"",created_at:row.created_at
  });
  const ratingIds=all.map(r=>r.id);
  const {data:reviewRows,error:reviewError}=ratingIds.length
   ?await admin.from("delivery_rating_reviews").select("id,rating_id,status,admin_response,resolution_note,admin_id,created_at,updated_at").in("rating_id",ratingIds)
   :{data:[],error:null};
  if(reviewError)return json({success:false,error:"REVIEW_LOOKUP_FAILED"},500);
  const reviews=new Map((reviewRows??[]).map(r=>[r.rating_id,r]));
  const recent=all.slice(0,30).map(r=>({...present(r),review:reviews.get(r.id)??null}));
  const lowRated=all.filter(r=>Number(r.rider_rating)<=2||Number(r.service_rating)<=2).slice(0,30).map(r=>({...present(r),review:reviews.get(r.id)??null}));
  return json({success:true,summary:{
   total_ratings:all.length,average_rider_rating:average(all,"rider_rating"),
   average_service_rating:average(all,"service_rating"),
   low_rated_count:all.filter(r=>Number(r.rider_rating)<=2||Number(r.service_rating)<=2).length
  },riders:riderSummaries,recent,low_rated:lowRated,generated_at:new Date().toISOString()});
 }catch(_){return json({success:false,error:"INVALID_REQUEST"},400);}
});