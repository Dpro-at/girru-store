import {createMarketingBridge,marketingTools,marketingOrigins} from './marketing.js';
export async function registerMarketing(api){
 if(!api.marketingCredentials){api.log('warn','Marketing account connection requires an updated Girru host. Existing local SEO data is preserved.');return;}
 const origins=marketingOrigins();
 const bridge=createMarketingBridge({credentials:api.marketingCredentials,origins});
 api.registerRoutes(async scope=>{
  await bridge.routes(scope);
  scope.get('/ui',async(req,reply)=>{
   if(!req.authUserId)return reply.code(401).send({error:'authentication_required'});
   return reply.type('text/html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Marketing</title><body><main><h1>Marketing</h1><p>Connect your existing SEO Agent account to read website reports and manage approved social posts.</p><label><input id="publishing" type="checkbox"> Also request permission to publish (workspace owner/admin only)</label><p><button id="connect">Connect SEO Agent</button></p><p id="status" role="status"></p><p>Nothing is posted by connecting. Publication tools require separate approval.</p></main><script>document.getElementById('connect').onclick=async()=>{const out=document.getElementById('status');out.textContent='Connecting…';try{const r=await fetch('/api/ext/seo/marketing/authorize',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','x-marketing-request':'1'},body:JSON.stringify({publishing:document.getElementById('publishing').checked})});if(!r.ok)throw Error();const d=await r.json();const u=new URL(d.authorizationUrl);if(u.origin!==${JSON.stringify(origins.app)})throw Error();location.assign(u.href);}catch{out.textContent='Could not connect. Check your local account and operator configuration.';}};</script></body></html>`);
  });
 });
 api.registerTool({name:'marketing_connection',idempotent:true,description:'Show your Marketing connection state and the page to connect your own SEO Agent account. Does not start consent or publish anything.',input_schema:{type:'object',properties:{},additionalProperties:false},async execute(_args,context){if(!context?.userId)return {isError:true,content:[{type:'text',text:'authentication_required'}]};const status=await bridge.status(context.userId);return {content:[{type:'text',text:JSON.stringify({...status,connectUrl:origins.app+'/api/ext/seo/ui'})}]};}});
 for(const tool of marketingTools(bridge))api.registerTool(tool);
}
