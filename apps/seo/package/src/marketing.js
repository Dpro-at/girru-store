import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
const sha=v=>createHash('sha256').update(v).digest('base64url');
const READ=['read:profile','read:domains','read:gsc','read:keywords','read:analytics','read:social'];
const TOOLS={marketing_list_sites:['list_domains',false],marketing_site_stats:['get_domain_insight',false],marketing_site_keywords:['get_domain_keywords',false],marketing_social_accounts:['list_social_accounts',false],marketing_prepare_post:['prepare_social_post',true],marketing_publish_post:['publish_social_post',true],marketing_complete_instagram:['complete_instagram_post',true],marketing_post_status:['get_social_post_status',false],marketing_youtube_overview:['youtube_upload_overview',false],marketing_youtube_start:['start_youtube_upload',true],marketing_youtube_chunk:['send_youtube_upload_chunk',true],marketing_youtube_status:['get_youtube_upload_status',false]};
export const MARKETING_TOOL_MAP=TOOLS;
export function marketingOrigins(env=process.env){
 const service=new URL(env.SEO_AGENT_URL||'https://seo-agent.net');
 const local=env.SEO_AGENT_ALLOW_LOCAL==='true'&&['localhost','127.0.0.1'].includes(service.hostname);
 if((service.origin!=='https://seo-agent.net'&&!local)||service.username||service.password||service.pathname!=='/'||service.search||service.hash)throw Error('Invalid SEO Agent origin');
 const app=new URL(env.BACKEND_URL||env.FRONTEND_URL||'http://localhost:41521');
 if(app.username||app.password||app.pathname!=='/'||app.search||app.hash||!(app.protocol==='https:'||app.protocol==='http:'&&['localhost','127.0.0.1'].includes(app.hostname)))throw Error('Invalid Marketing callback origin');
 return {service:service.origin,app:app.origin,redirect:app.origin+'/api/ext/seo/marketing/callback'};
}
function cookie(req,name){const text=req.headers?.cookie||'';return text.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'';}
function nonceCookie(value,secure,age){return `marketing_oauth=${value}; Path=/api/ext/seo/marketing; HttpOnly; SameSite=Lax; Max-Age=${age}${secure?'; Secure':''}`;}
export function createMarketingBridge({credentials,fetcher=globalThis.fetch,origins=marketingOrigins(),now=Date.now}){
 const pending=new Map(),openings=new Map(),refreshes=new Map();let rpcId=0;
 const json=async(path,init={})=>{const r=await fetcher(origins.service+path,{...init,redirect:'error',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('SEO Agent request failed');return r.json();};
 const stored=async user=>{if(typeof user!=='string'||!user)throw Error('Authentication required');const raw=await credentials.get(user);if(!raw)throw Error('Connect SEO Agent first');return JSON.parse(raw);};
 async function save(user,client,tokens,previous){
  if(typeof tokens.access_token!=='string'||!tokens.access_token||!Number.isFinite(tokens.expires_in)||tokens.expires_in<=0)throw Error('Invalid OAuth response');
  const scopes=typeof tokens.scope==='string'?tokens.scope.split(/\s+/).filter(Boolean):previous?.scopes||[];
  const value={clientId:client,accessToken:tokens.access_token,refreshToken:tokens.refresh_token||previous?.refreshToken,expiresAt:now()+tokens.expires_in*1000,scopes};
  await credentials.set(user,JSON.stringify(value));return value;
 }
 async function access(user){const value=await stored(user);if(value.expiresAt>now()+60000)return value;
  if(!value.refreshToken)throw Error('Reconnect SEO Agent');
  if(!refreshes.has(user))refreshes.set(user,(async()=>{try{return await save(user,value.clientId,await json('/api/oauth/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:value.clientId,refresh_token:value.refreshToken})}),value);}catch{throw Error('Reconnect SEO Agent');}finally{refreshes.delete(user);}})());
  return refreshes.get(user);
 }
 async function rpc(user,name,args,discover=false){
  const conn=await access(user);if(!conn.scopes.includes('read:social')&&name.includes('social'))throw Error('Reconnect with social read permission');
  if(['publish_social_post','complete_instagram_post','prepare_social_post','start_youtube_upload','send_youtube_upload_chunk'].includes(name)&&!conn.scopes.includes('write:social'))throw Error('Reconnect with publishing permission');
  const headers={Authorization:'Bearer '+conn.accessToken,'Content-Type':'application/json',Accept:'application/json, text/event-stream','MCP-Protocol-Version':'2024-11-05'};
  async function request(body,session){const r=await fetcher(origins.service+'/api/mcp',{method:'POST',headers:{...headers,...(session?{'Mcp-Session-Id':session}:{})},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('SEO Agent MCP failed');
   const text=await r.text();if(text.length>1048576)throw Error('MCP response too large');let value;
   if((r.headers.get('content-type')||'').includes('text/event-stream')){const events=text.split(/\r?\n\r?\n/).map(e=>e.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n')).filter(Boolean);value=events.map(e=>JSON.parse(e)).find(v=>v.id===body.id);}else value=text?JSON.parse(text):null;
   if(value?.error||body.id!==undefined&&value?.id!==body.id)throw Error('SEO Agent MCP failed');return {value,session:r.headers.get('mcp-session-id')||session};}
  // One session per call: no accidental sharing across users or workspaces.
  const init=await request({jsonrpc:'2.0',id:++rpcId,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'Marketing',version:'1.2.0'}}});
  try {
   await request({jsonrpc:'2.0',method:'notifications/initialized'},init.session);
   const result=await request({jsonrpc:'2.0',id:++rpcId,method:discover?'tools/list':'tools/call',...(discover?{}:{params:{name,arguments:args}})},init.session);
   if(!result.value?.result)throw Error('SEO Agent MCP failed');return result.value.result;
  } finally {
   if(init.session)await fetcher(origins.service+'/api/mcp',{method:'DELETE',headers:{...headers,'Mcp-Session-Id':init.session},redirect:'error',signal:AbortSignal.timeout(5000)}).catch(()=>{});
  }
 }
 return {
  async discover(user){return rpc(user,'',{},true);},
  async status(user){try{const c=await stored(user);return {connected:true,scopes:c.scopes,expiresAt:c.expiresAt,connectionId:sha(c.clientId)};}catch{return {connected:false};}},
  async start(user,publish){if(typeof user!=='string'||!user)throw Error('Authentication required');for(const[k,v]of pending)if(v.expires<now())pending.delete(k);if(pending.size>=1000)throw Error('Too many connection requests');
   const meta=await json('/.well-known/oauth-authorization-server');if(meta.issuer!==origins.service||!Array.isArray(meta.scopes_supported))throw Error('Invalid OAuth metadata');const available=new Set(meta.scopes_supported);if(publish&&!available.has('write:social'))throw Error('Publishing not available on this server');const scope=[...READ.filter(s=>available.has(s)),...(publish?['write:social']:[])].join(' ');if(!scope.includes('read:domains'))throw Error('Site statistics unavailable');
   const c=await json('/api/oauth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_name:'Marketing',redirect_uris:[origins.redirect],scope,token_endpoint_auth_method:'none',application_type:'web'})});if(typeof c.client_id!=='string')throw Error('Invalid registration response');
   const state=randomBytes(32).toString('hex'),nonce=randomBytes(32).toString('hex'),verifier=randomBytes(32).toString('base64url');pending.set(state,{user,client:c.client_id,verifier,nonceHash:sha(nonce),expires:now()+600000});
   const u=new URL(origins.service+'/api/oauth/authorize');u.search=new URLSearchParams({response_type:'code',client_id:c.client_id,redirect_uri:origins.redirect,scope,state,code_challenge:sha(verifier),code_challenge_method:'S256'}).toString();
   return {authorizationUrl:u.href,cookie:nonceCookie(nonce,origins.app.startsWith('https:'),600)};
  },
  async finish(state,code,nonce,currentUser){const p=pending.get(state);if(!p||p.expires<now()||typeof nonce!=='string'||!/^[a-f0-9]{64}$/.test(nonce)||currentUser&&currentUser!==p.user)throw Error('Invalid OAuth state');const a=Buffer.from(sha(nonce)),b=Buffer.from(p.nonceHash);if(a.length!==b.length||!timingSafeEqual(a,b))throw Error('Invalid OAuth state');pending.delete(state);if(typeof code!=='string'||!code||code.length>4096)throw Error('Invalid OAuth code');
   await save(p.user,p.client,await json('/api/oauth/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:p.client,redirect_uri:origins.redirect,code,code_verifier:p.verifier})}));
  },
  async call(user,localName,args){if(!Object.hasOwn(TOOLS,localName))throw Error('Unsupported Marketing tool');return rpc(user,TOOLS[localName][0],args);},
  async routes(scope){
   scope.get('/marketing/status',async req=>this.status(req.authUserId));
   scope.get('/marketing/tools',async(req,reply)=>{try{return await this.discover(req.authUserId);}catch{return reply.code(400).send({error:'marketing_read_failed'});}});
   scope.post('/marketing/read',async(req,reply)=>{const allowed=new Set(['marketing_list_sites','marketing_site_stats','marketing_site_keywords','marketing_social_accounts','marketing_youtube_overview']);if(!allowed.has(req.body?.tool))return reply.code(400).send({error:'invalid_read_tool'});try{return await this.call(req.authUserId,req.body.tool,req.body.arguments||{});}catch{return reply.code(400).send({error:'marketing_read_failed'});}});
   // External browser receives its own nonce before leaving for consent. No bearer in the URL.
   scope.get('/marketing/open',async(req,reply)=>{const ticket=req.query?.ticket,v=openings.get(ticket);openings.delete(ticket);if(!v||v.expires<now())return reply.code(400).send({error:'connection_expired'});reply.header('set-cookie',v.cookie);return reply.redirect(v.authorizationUrl);});
   scope.post('/marketing/authorize',async(req,reply)=>{if(!req.authUserId)return reply.code(401).send({error:'authentication_required'});if(req.headers.origin!==origins.app)return reply.code(403).send({error:'invalid_origin'});
    try{const result=await this.start(req.authUserId,req.body?.publishing===true);for(const[k,v]of openings)if(v.expires<now())openings.delete(k);const ticket=randomBytes(32).toString('hex');openings.set(ticket,{...result,expires:now()+60000});return {authorizationUrl:origins.app+'/api/ext/seo/marketing/open?ticket='+ticket};}catch{return reply.code(400).send({error:'marketing_connection_failed'});}});
   scope.get('/marketing/callback',async(req,reply)=>{try{await this.finish(req.query?.state,req.query?.code,cookie(req,'marketing_oauth'),req.authUserId);reply.header('set-cookie',nonceCookie('',origins.app.startsWith('https:'),0));return reply.type('text/html').send('<!doctype html><title>Marketing connected</title><h1>SEO Agent connected</h1><p>Return to Marketing. No content was published.</p>');}catch{return reply.code(400).send({error:'marketing_connection_failed'});}});
  },
 };
}
export function marketingTools(bridge){return Object.entries(TOOLS).map(([name,[remote,write]])=>({name,requiresApproval:write&&remote!=='prepare_social_post',idempotent:!write,description:`${write?'User-approved action':'Read data'} through the connected SEO Agent account: ${remote}. No tokens or workspace override accepted.`,input_schema:{type:'object',properties:{arguments:{type:'object'}},required:['arguments'],additionalProperties:false},async execute(params,context){try{if(!context?.userId||!params||Object.keys(params).some(k=>k!=='arguments')||!params.arguments||typeof params.arguments!=='object'||Array.isArray(params.arguments))throw Error('Invalid request');return await bridge.call(context.userId,name,params.arguments);}catch{return {isError:true,content:[{type:'text',text:'marketing_request_failed: check connection, permissions and the prepared post status; do not blindly retry publication.'}]};}}}));}
