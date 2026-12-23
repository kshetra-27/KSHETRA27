import { createClient } from "npm:@supabase/supabase-js@2";
const corsHeaders={"Access-Control-Allow-Origin":"https://sudharshan040701-ship-it.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin"};
function json(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
 if(!["GET","POST"].includes(req.method))return json({error:"METHOD_NOT_ALLOWED"},405);
 try{
  const auth=req.headers.get("Authorization")??"";const token=auth.startsWith("Bearer ")?auth.slice(7):"";
  if(!token)return json({error:"SIGN_IN_REQUIRED"},401);
  const url=Deno.env.get("SUPABASE_URL");const keysRaw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!keysRaw||!serviceKey)return json({error:"SERVER_CONFIGURATION_INCOMPLETE"},500);
  const publishableKey=JSON.parse(keysRaw).default;if(!publishableKey)return json({error:"PUBLISHABLE_KEY_NOT_CONFIGURED"},500);
  const authClient=createClient(url,publishableKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await authClient.auth.getUser(token);if(error||!data.user)return json({error:"INVALID_OR_EXPIRED_SESSION"},401);
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile,error:profileError}=await admin.from("profiles").select("role").eq("id",data.user.id).maybeSingle();
  if(profileError)return json({error:"PROFILE_LOOKUP_FAILED"},500);if(!profile||profile.role!=="admin")return json({error:"ADMIN_ACCESS_REQUIRED"},403);
  if(req.method==="GET"){const {data:applications,error:lookupError}=await admin.rpc("admin_list_shop_owner_applications");if(lookupError)return json({error:"APPLICATION_LOOKUP_FAILED"},500);return json({success:true,applications});}
  const body=await req.json();const applicationId=String(body.application_id??"");const approve=body.approve;const note=typeof body.admin_note==="string"?body.admin_note.slice(0,500):null;
  if(!/^[0-9a-f-]{36}$/i.test(applicationId)||typeof approve!=="boolean")return json({error:"INVALID_REVIEW_REQUEST"},400);
  const {data:result,error:reviewError}=await admin.rpc("admin_review_shop_owner_application",{p_application_id:applicationId,p_approve:approve,p_admin_note:note});
  if(reviewError)return json({error:reviewError.message==="APPLICATION_NOT_PENDING"?"APPLICATION_NOT_PENDING":"APPLICATION_REVIEW_FAILED"},400);
  return json(result);
 }catch(_error){return json({error:"INVALID_REQUEST"},400);}
});
