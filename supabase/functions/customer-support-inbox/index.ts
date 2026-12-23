import {createClient} from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://sudharshan040701-ship-it.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const validId=(v:unknown)=>typeof v==="string"&&/^[0-9a-f-]{36}$/i.test(v);
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="GET"&&req.method!=="POST")return json({success:false,error:"METHOD_NOT_ALLOWED"},405);
 try{
  const authHeader=req.headers.get("Authorization")??"",token=authHeader.startsWith("Bearer ")?authHeader.slice(7):"";
  if(!token)return json({success:false,error:"SIGN_IN_REQUIRED"},401);
  const url=Deno.env.get("SUPABASE_URL"),raw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!raw||!secret)return json({success:false,error:"SERVER_CONFIGURATION_INCOMPLETE"},500);
  const publishable=JSON.parse(raw).default;
  const auth=createClient(url,publishable,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:userError}=await auth.auth.getUser(token);
  if(userError||!userData.user)return json({success:false,error:"INVALID_SESSION"},401);
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const userId=userData.user.id;
  const {data:profile,error:profileError}=await db.from("profiles").select("role").eq("id",userId).maybeSingle();
  if(profileError)return json({success:false,error:"PROFILE_LOOKUP_FAILED"},500);
  const role=profile?.role;
  if(!["customer","admin"].includes(role))return json({success:false,error:"SUPPORT_ACCESS_REQUIRED"},403);

  if(req.method==="POST"){
   const body=await req.json().catch(()=>null);
   if(!body||typeof body.action!=="string")return json({success:false,error:"INVALID_REQUEST"},400);
   if(body.action==="create_ticket"){
    if(role!=="customer")return json({success:false,error:"CUSTOMER_ACCESS_REQUIRED"},403);
    const subject=typeof body.subject==="string"?body.subject.trim():"";
    const message=typeof body.message==="string"?body.message.trim():"";
    const category=body.category;
    if(subject.length<4||subject.length>140||message.length<1||message.length>2000||
      !["order","parcel","payment","account","other"].includes(category))
      return json({success:false,error:"INVALID_TICKET_DETAILS"},400);
    const {data:ticket,error:ticketError}=await db.from("support_tickets").insert({
      customer_id:userId,subject,category
    }).select("id,customer_id,subject,category,status,priority,created_at,updated_at,last_message_at").single();
    if(ticketError)return json({success:false,error:"TICKET_CREATE_FAILED"},500);
    const {data:msg,error:msgError}=await db.from("support_messages").insert({
      ticket_id:ticket.id,sender_id:userId,sender_role:"customer",message
    }).select("id,ticket_id,sender_id,sender_role,message,created_at").single();
    if(msgError){await db.from("support_tickets").delete().eq("id",ticket.id);return json({success:false,error:"MESSAGE_CREATE_FAILED"},500);}
    return json({success:true,ticket:{...ticket,messages:[msg]}},201);
   }
   if(body.action==="reply"){
    const ticketId=body.ticket_id,message=typeof body.message==="string"?body.message.trim():"";
    if(!validId(ticketId)||message.length<1||message.length>2000)return json({success:false,error:"INVALID_MESSAGE"},400);
    const {data:ticket,error:ticketError}=await db.from("support_tickets").select("id,customer_id,status").eq("id",ticketId).maybeSingle();
    if(ticketError)return json({success:false,error:"TICKET_LOOKUP_FAILED"},500);
    if(!ticket||(role==="customer"&&ticket.customer_id!==userId))return json({success:false,error:"TICKET_NOT_FOUND"},404);
    if(role==="customer"&&["resolved","closed"].includes(ticket.status))return json({success:false,error:"TICKET_CLOSED"},409);
    const {data:msg,error:msgError}=await db.from("support_messages").insert({
      ticket_id:ticketId,sender_id:userId,sender_role:role,message
    }).select("id,ticket_id,sender_id,sender_role,message,created_at").single();
    if(msgError)return json({success:false,error:"MESSAGE_SEND_FAILED"},500);
    await db.from("support_tickets").update({updated_at:new Date().toISOString(),last_message_at:new Date().toISOString(),...(role==="customer"?{status:"open"}:{})}).eq("id",ticketId);
    return json({success:true,message:msg});
   }
   if(body.action==="admin_update"){
    if(role!=="admin")return json({success:false,error:"ADMIN_ACCESS_REQUIRED"},403);
    const ticketId=body.ticket_id,status=body.status;
    const reply=typeof body.message==="string"?body.message.trim():"";
    if(!validId(ticketId)||!["open","in_progress","resolved","closed"].includes(status)||reply.length>2000)
      return json({success:false,error:"INVALID_TICKET_UPDATE"},400);
    const {data:ticket,error:ticketError}=await db.from("support_tickets").select("id").eq("id",ticketId).maybeSingle();
    if(ticketError)return json({success:false,error:"TICKET_LOOKUP_FAILED"},500);
    if(!ticket)return json({success:false,error:"TICKET_NOT_FOUND"},404);
    const now=new Date().toISOString();
    const {error:updateError}=await db.from("support_tickets").update({status,updated_at:now,last_message_at:reply?now:undefined}).eq("id",ticketId);
    if(updateError)return json({success:false,error:"TICKET_UPDATE_FAILED"},500);
    let savedMessage=null;
    if(reply){
     const {data:msg,error:msgError}=await db.from("support_messages").insert({
      ticket_id:ticketId,sender_id:userId,sender_role:"admin",message:reply
     }).select("id,ticket_id,sender_id,sender_role,message,created_at").single();
     if(msgError)return json({success:false,error:"ADMIN_REPLY_FAILED"},500);
     savedMessage=msg;
    }
    return json({success:true,status,message:savedMessage});
   }
   return json({success:false,error:"UNKNOWN_ACTION"},400);
  }

  let query=db.from("support_tickets").select("id,customer_id,subject,category,status,priority,created_at,updated_at,last_message_at");
  if(role==="customer")query=query.eq("customer_id",userId);
  const {data:tickets,error:ticketError}=await query.order("last_message_at",{ascending:false}).limit(role==="admin"?100:50);
  if(ticketError)return json({success:false,error:"TICKET_LIST_FAILED"},500);
  const ids=(tickets??[]).map(t=>t.id);
  const {data:messages,error:messagesError}=ids.length
   ?await db.from("support_messages").select("id,ticket_id,sender_id,sender_role,message,created_at").in("ticket_id",ids).order("created_at",{ascending:true})
   :{data:[],error:null};
  if(messagesError)return json({success:false,error:"MESSAGE_LIST_FAILED"},500);
  const senderIds=[...new Set((messages??[]).map(m=>m.sender_id))];
  const {data:senders,error:sendersError}=senderIds.length
   ?await db.from("profiles").select("id,full_name").in("id",senderIds)
   :{data:[],error:null};
  if(sendersError)return json({success:false,error:"SENDER_LOOKUP_FAILED"},500);
  const names=new Map((senders??[]).map(p=>[p.id,p.full_name??"User"]));
  const grouped=new Map<string,unknown[]>();
  for(const m of messages??[]){
   const list=grouped.get(m.ticket_id)??[];
   list.push({...m,sender_name:names.get(m.sender_id)??(m.sender_role==="admin"?"KSHETRA27 Support":"Customer")});
   grouped.set(m.ticket_id,list);
  }
  let customerNames=new Map<string,string>();
  if(role==="admin"){
   const customerIds=[...new Set((tickets??[]).map(t=>t.customer_id))];
   const {data:customers}=customerIds.length?await db.from("profiles").select("id,full_name").in("id",customerIds):{data:[]};
   customerNames=new Map((customers??[]).map(p=>[p.id,p.full_name??"Customer"]));
  }
  return json({success:true,role,tickets:(tickets??[]).map(t=>({...t,customer_name:customerNames.get(t.customer_id)??null,messages:grouped.get(t.id)??[]})),generated_at:new Date().toISOString()});
 }catch(_){return json({success:false,error:"INVALID_REQUEST"},400);}
});
