import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {DatabaseSync} from 'node:sqlite';
// The app runs on the host's better-sqlite3; the built-in driver with a small transaction helper is enough here.
class Database extends DatabaseSync{transaction(fn){return (...a)=>{this.exec('BEGIN');try{const r=fn(...a);this.exec('COMMIT');return r;}catch(e){this.exec('ROLLBACK');throw e;}};}}
const P=fileURLToPath(new URL('../../apps/content-planner/package',import.meta.url));const {createPlanner}=await import(P+'/src/planner.js');const {readChunk}=await import(P+'/src/media.js');const {plannerTools}=await import(P+'/src/tools.js');const own=await import(P+'/src/own-files.js');const {tellNews,setProgress}=await import(P+'/src/news.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'girru-planner-test-'));process.on('exit',()=>fs.rmSync(dir,{recursive:true,force:true}));
const film=path.join(dir,'a.mp4');fs.writeFileSync(film,Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(2e6,7)]));
const mk=()=>{const db=new Database(':memory:');for(const f of ['001_planner','002_told','003_browser'])db.exec(fs.readFileSync(P+`/migrations/${f}.sql`,'utf8'));return db;};
const code=c=>e=>e.code===c||(console.error(e),false);
test('the whole way from draft to a real link',()=>{const db=mk(),p=createPlanner(db,'u1');
 assert.equal(p.platforms().length,6);assert.ok(p.platforms().every(x=>x.allowsProgram!=='yes'));
 const a=p.saveAccount({platform:'youtube',type:'channel',name:'Dpro',handle:'@dpro_at',checked:true,strategy:{times:'9:00, 17:00',tone:'calm'}});
 assert.throws(()=>p.saveAccount({platform:'youtube',type:'channel',name:'x',handle:'@DPRO_at'}),code('exists'));
 let {post}=p.savePost({account:a.id,title:'Garden gate',body:'Some things stay in the house. Really.',files:[film],day:'2027-03-02',time:'17:00',zone:'Europe/Vienna'});
 assert.equal(post.format,'short-video');assert.equal(post.status,'draft');
 assert.throws(()=>p.handoff(post.id),code('not_approved'));assert.throws(()=>p.result({id:post.id,revision:p.post(post.id).revision,result:'published',link:'https://youtu.be/abc'}),code('not_approved'));
 p.askReview(post.id);assert.throws(()=>p.approve(post.id,99),code('changed'));post=p.approve(post.id,post.revision);assert.equal(post.status,'approved');
 assert.equal(p.savePost({id:post.id,note:'only a note'}).post.status,'approved');
 post=p.savePost({id:post.id,time:'18:00'}).post;assert.equal(post.status,'needs_review');assert.throws(()=>p.handoff(post.id),code('not_approved'));
 post=p.approve(post.id,post.revision);const h=p.handoff(post.id);assert.equal(h.files[0].ready,true);assert.equal(h.canScheduleThere,'yes');assert.equal(h.byHand,true);
 post=p.result({id:post.id,revision:p.post(post.id).revision,result:'scheduled'});assert.throws(()=>p.savePost({id:post.id,body:'x'}),code('scheduled'));
 assert.throws(()=>p.result({id:post.id,revision:p.post(post.id).revision,result:'published',link:'https://evil.example/x'}),code('wrong_link'));assert.throws(()=>p.result({id:post.id,revision:p.post(post.id).revision,result:'published',link:'https://notyoutube.com/x'}),code('wrong_link'));
 post=p.result({id:post.id,revision:p.post(post.id).revision,result:'published',link:'https://youtube.com/shorts/abc'});assert.equal(post.status,'published');
 assert.throws(()=>p.savePost({id:post.id,body:'y'}),code('published'));
 const twin=p.savePost({account:a.id,title:'Again',files:[film],day:'2027-03-09',time:'09:00'});assert.equal(twin.twins.length,1);
 const t2=p.approve(twin.post.id,1);assert.throws(()=>p.result({id:t2.id,revision:p.post(t2.id).revision,result:'published',link:'https://youtube.com/shorts/abc'}),code('link_used'));
 const f=p.freeSlots({account:a.id,from:'2027-03-09',days:1});assert.deepEqual(f.slots,[{day:'2027-03-09',time:'17:00'}]);
 assert.ok(p.history(post.id).length>=6);assert.equal(p.calendar({from:'2027-03-01',to:'2027-03-31'}).posts.length,2);assert.equal(p.calendar({search:'100%'}).posts.length,0);
 // another person sees nothing
 const o=createPlanner(db,'u2');assert.equal(o.calendar().posts.length,0);assert.throws(()=>o.post(post.id),code('not_found'));assert.throws(()=>o.approve(post.id,3),code('not_found'));
 // a changed film stops the yes; a moved account too
 const c=p.savePost({account:a.id,title:'c',files:[film],day:'2027-03-10',time:'09:00'}).post;p.approve(c.id,1);p.saveAccount({id:a.id,handle:'@other'});assert.equal(p.post(c.id).status,'needs_review');
 fs.appendFileSync(film,'x');assert.throws(()=>p.approve(c.id,p.post(c.id).revision),code('file_changed'));
 const part=p.savePost({id:c.id,files:[film]}).post;const m=readChunk(p.mediaItem(part.id),1);assert.equal(m.chunks,2);
 p.removePost(c.id);assert.throws(()=>p.post(c.id),code('not_found'));p.removePost(c.id,false);assert.ok(p.post(c.id));
});
test('bad files, dates, sources and fields are refused',()=>{const p=createPlanner(mk(),'u1'),a=p.saveAccount({platform:'x',name:'Me',url:'https://x.com/me'});
 const txt=path.join(dir,'t.mp4');fs.writeFileSync(txt,'secret secret secret secret');assert.throws(()=>p.savePost({account:a.id,files:[txt]}),code('invalid_file'));
 fs.mkdirSync(path.join(dir,'.ssh'));fs.writeFileSync(path.join(dir,'.ssh','k.png'),Buffer.concat([Buffer.from([0x89]),Buffer.from('PNG'),Buffer.alloc(40)]));fs.symlinkSync(path.join(dir,'.ssh','k.png'),path.join(dir,'link.png'));assert.throws(()=>p.savePost({account:a.id,files:[path.join(dir,'link.png')]}),code('invalid_file'));
 assert.throws(()=>p.savePost({account:a.id,body:'x',day:'2027-02-30'}),code('invalid_input'));assert.throws(()=>p.savePost({account:a.id,body:'x',time:'25:00'}),code('invalid_input'));assert.throws(()=>p.savePost({account:a.id,body:'x',status:'approved'}),code('invalid_input'));
 assert.throws(()=>p.savePlatform({id:'x',allowsProgram:'yes',ruleSource:''}),code('source_needed'));assert.throws(()=>p.savePlatform({name:'New',url:'https://new.example',formats:{text:{works:'yes'}}}),code('source_needed'));assert.throws(()=>p.saveAccount({platform:'x',name:'b',url:'javascript:alert(1)'}),code('invalid_input'));
 const n=p.savePlatform({name:'Mastodon!',url:'https://mastodon.social'});assert.equal(n.id,'mastodon');assert.equal(n.allowsProgram,'unknown');assert.equal(n.formats.text.schedule,'unknown');});
test('agents have no approve tool and work as their owner',async()=>{const db=mk(),t=Object.fromEntries(plannerTools('',()=>db).map(x=>[x.name,x]));assert.ok(!Object.keys(t).some(x=>/approve|send|publish/.test(x)));
 const call=async(n,a)=>{const r=await t[n].execute(a,{userId:'agent1',accessOwnerId:'u1',agentId:'agent1'});return r.is_error?r.error:JSON.parse(r.content[0].text);};
 const {account}=await call('planner_save_account',{platform:'x',name:'Me',handle:'@me'});const {post}=await call('planner_save_post',{account:account.id,body:'hello',day:'2027-01-01',time:'09:00'});assert.equal(await call('planner_handoff',{id:post.id}),'not_approved');
 createPlanner(db,'u1').approve(post.id,1);assert.equal(await call('planner_handoff',{id:post.id}),'not_checked');createPlanner(db,'u1').saveAccount({id:account.id,checked:true});assert.equal((await call('planner_handoff',{id:post.id})).platform.allowsProgram,'no');assert.equal((await call('planner_save_post',{id:post.id,body:'changed'})).post.status,'needs_review');assert.equal(createPlanner(db,'u1').calendar().posts.length,1);});
const send=(home,user,kind,name,bytes)=>{const u=own.startUpload(home,user,{kind,name,size:bytes.length});for(let i=0,at=0;at<bytes.length;i++,at+=u.chunk)own.addPart(user,{id:u.id,index:i,data:bytes.subarray(at,at+u.chunk).toString('base64')});return u.id;};
const setup=()=>{process.env.AGENT_PLAYER_DATA_DIR=fs.mkdtempSync(path.join(dir,'.data-'));const home=own.plannerHome(),db=mk(),p=createPlanner(db,'u1','owner',home);return {home,db,p};};
const movie=n=>Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(1.5e6,n)]);
const oembed=(status,body)=>async()=>new Response(typeof body==='string'?body:JSON.stringify(body),{status});
test('coding apps come in as an agent, never as the owner',async()=>{const {home,db,p}=setup(),{registerPlannerRoutes}=await import(P+'/src/routes.js'),routes=new Map();registerPlannerRoutes({get(){},post(n,_o,f){routes.set(n,f);}},()=>db,home);
 const go=(tool,args,user='u1')=>new Promise(done=>{const reply={code(c){this.c=c;return this;},send(b){done({status:this.c,...b});}};routes.get('/tool')({authUserId:user,body:{tool,args}},reply).then(b=>b!==undefined&&b!==reply&&done(b));});
 const {account}=(await go('planner_save_account',{platform:'x',name:'Me',handle:'@me'})).result,{post}=(await go('planner_save_post',{account:account.id,body:'hello',day:'2027-01-01',time:'09:00'})).result;assert.equal((await go('planner_history',{id:post.id})).result.events[0].actor,'agent:coding-app');
 const no=await go('planner_handoff',{id:post.id});assert.deepEqual([no.ok,no.code],[false,'not_approved']);assert.ok(!no.message.startsWith('not_approved'));assert.equal((await go('planner_save_account',{id:account.id,checked:true})).code,'owner_only');
 for(const t of ['planner_approve','approve','constructor',5,undefined])assert.equal((await go(t,{})).status,404);assert.equal((await go('planner_overview',{},'')).status,401);assert.equal(p.calendar().posts.length,1);});
test('several filters at once, with quiet counts',()=>{const {p}=setup(),y=p.saveAccount({platform:'youtube',name:'Y',handle:'@y'}),x=p.saveAccount({platform:'x',name:'X',handle:'@x'});
 for(const [a,format] of [[y,'text'],[y,'link'],[x,'text']])p.savePost({account:a.id,body:'b '+a.name+format,format,day:'2027-03-02',time:'09:00'});
 const c=p.calendar({account:x.id,format:['text','link'],counts:true});assert.equal(c.posts.length,1);assert.deepEqual(c.counts,{[y.id]:2,[x.id]:1});
 assert.equal(p.calendar({platform:['youtube','x'],status:['draft']}).posts.length,3);assert.equal(p.calendar({platform:['x']}).posts.length,1);assert.throws(()=>p.calendar({status:['draft','sent']}),code('invalid_input'));});
test('a link is checked against account and text, or by the owner',async()=>{const {p,db}=setup(),a=p.saveAccount({platform:'youtube',type:'channel',name:'Dpro',handle:'@dpro_at'});
 const mkPost=t=>{const {post}=p.savePost({account:a.id,title:t,body:'Text of '+t,day:'2027-03-02',time:'09:00'});return p.approve(post.id,1);};
 const one=mkPost('The garden gate'),good={author_url:'https://www.youtube.com/@Dpro_at',title:'The garden gate'};const link='https://youtube.com/shorts/one';
 assert.equal((await p.checkLink({id:one.id,revision:p.post(one.id).revision,link},oembed(200,{...good,author_url:'https://www.youtube.com/@other'}))).state,'other_account');assert.equal((await p.checkLink({id:one.id,revision:p.post(one.id).revision,link},oembed(200,{...good,title:'Something else'}))).state,'other_text');
 assert.equal((await p.checkLink({id:one.id,revision:p.post(one.id).revision,link},oembed(404,''))).state,'not_visible');assert.equal((await p.checkLink({id:one.id,revision:p.post(one.id).revision,link},oembed(200,'<html>'))).state,'not_possible');assert.equal(p.post(one.id).status,'approved');
 const ok=await p.checkLink({id:one.id,revision:p.post(one.id).revision,link},oembed(200,good));assert.equal(ok.state,'match');assert.equal(ok.post.status,'published');assert.equal(ok.post.linkCheck,'platform');
 const two=mkPost('Second');await assert.rejects(p.checkLink({id:two.id,revision:p.post(two.id).revision,link,seen:true}),code('link_used'));await assert.rejects(p.checkLink({id:two.id,revision:p.post(two.id).revision,link:'https://evil.example/a',seen:true}),code('wrong_link'));
 const seen=await p.checkLink({id:two.id,revision:p.post(two.id).revision,link:'https://youtu.be/two',seen:true});assert.equal(seen.post.linkCheck,'you');
 const x=p.saveAccount({platform:'x',name:'Me',handle:'@me'}),px=p.savePost({account:x.id,body:'Some things stay in the house & garden.',day:'2027-03-02',time:'09:00'}).post;p.approve(px.id,1);
 assert.equal((await p.checkLink({id:px.id,revision:p.post(px.id).revision,link:'https://x.com/me/status/1'},oembed(200,{author_url:'https://x.com/me',html:'<blockquote><p>Some things stay in the house &amp; garden.</p></blockquote>'}))).state,'match');
 // an agent may note a link, but then somebody still looks
 const three=mkPost('Third');createPlanner(db,'u1','agent:a').result({id:three.id,revision:p.post(three.id).revision,result:'published',link:'https://youtu.be/three'});assert.ok(p.needsYou().items.some(i=>i.why==='link'&&i.post.id===three.id));});
test('sign-in, pause, stopped and a new time on the platform',()=>{const {p,db}=setup(),a=p.saveAccount({platform:'linkedin',type:'page',name:'Dpro',handle:'dpro',checked:true,signedInAs:'Mohamed'});assert.equal(a.signedInAs,'Mohamed');
 const {post}=p.savePost({account:a.id,body:'x',day:'2020-01-02',time:'09:00'});p.approve(post.id,1);p.result({id:post.id,revision:p.post(post.id).revision,result:'signed_out'});assert.equal(p.post(post.id).status,'approved');
 let n=p.needsYou().items;assert.deepEqual(n.map(i=>i.why),['signin']);assert.throws(()=>createPlanner(db,'u1','agent:a').saveAccount({id:a.id,checked:true}),code('owner_only'));
 p.saveAccount({id:a.id,checked:true,signedInAs:'Mohamed'});assert.deepEqual(p.needsYou().items.map(i=>i.why),['hand']);
 p.saveAccount({id:a.id,paused:true});assert.equal(p.needsYou().count,0);assert.throws(()=>p.handoff(post.id),code('paused'));assert.equal(p.freeSlots({account:a.id}).slots.length,0);p.saveAccount({id:a.id,paused:false});
 p.result({id:post.id,revision:p.post(post.id).revision,result:'stopped',detail:'Robot check'});assert.equal(p.post(post.id).problemKind,'stopped');p.result({id:post.id,revision:p.post(post.id).revision,result:'scheduled'});const m=p.reschedule({id:post.id,day:'2027-05-01',time:'10:00'});assert.equal(m.status,'scheduled');assert.equal(p.post(post.id).time,'10:00');
 assert.throws(()=>p.removePlatform('linkedin'),code('in_use'));p.removePlatform('tiktok');assert.ok(!p.platforms().some(x=>x.id==='tiktok'));assert.equal(p.gonePlatforms()[0].id,'tiktok');p.removePlatform('tiktok',false);assert.ok(p.platforms().some(x=>x.id==='tiktok'));});
test('a result belongs to the version and the address it was handed over for',()=>{const {p,db}=setup(),bot=createPlanner(db,'u1','agent:a'),a=p.saveAccount({platform:'youtube',type:'channel',name:'A',handle:'@a',checked:true}),mkp=t=>{const {post}=p.savePost({account:a.id,title:t,body:t+' has its own text',day:'2027-03-02',time:'09:00'});return p.approve(post.id,1);};
 const one=mkp('one'),two=mkp('two'),old=p.handoff(one.id).revision;p.result({id:two.id,revision:1,result:'scheduled'});
 p.saveAccount({id:a.id,handle:'@b'});assert.equal(p.post(one.id).status,'needs_review');const again=p.approve(one.id,p.post(one.id).revision);assert.ok(again.revision>old);
 assert.throws(()=>p.handoff(one.id),code('not_checked'));assert.throws(()=>p.result({id:one.id,revision:old,result:'published',link:'https://youtu.be/one'}),code('changed'));assert.throws(()=>p.result({id:one.id,result:'published',link:'https://youtu.be/one'}),code('changed'));
 assert.equal(p.post(two.id).status,'scheduled');p.result({id:two.id,revision:1,result:'published',link:'https://youtu.be/two'});assert.match(p.history(two.id)[0].detail,/A @a · 2027-03-02 09:00/);
 p.saveAccount({id:a.id,checked:true});assert.equal(p.handoff(one.id).account.handle,'@b');
 assert.throws(()=>bot.result({id:one.id,revision:again.revision,result:'scheduled'}),code('invalid_input'));bot.result({id:one.id,revision:again.revision,result:'scheduled',detail:'YouTube Studio lists it for 2 March 09:00'});assert.throws(()=>p.handoff(one.id),code('already_scheduled'));
});
test('what may be out already is looked at before it goes again',()=>{const {p,db}=setup(),bot=createPlanner(db,'u1','agent:a'),a=p.saveAccount({platform:'linkedin',type:'group',name:'G',handle:'g',checked:true}),{post}=p.savePost({account:a.id,body:'A text for the group',day:'2027-03-02',time:'09:00'});p.approve(post.id,1);assert.equal(p.handoff(post.id).canScheduleThere,'unknown');
 p.result({id:post.id,revision:1,result:'scheduled'});assert.equal(p.takeBack(post.id).problemKind,'unsure');
 assert.throws(()=>p.approve(post.id,1),code('look_first'));assert.throws(()=>p.handoff(post.id),code('look_first'));assert.throws(()=>p.savePost({id:post.id,body:'other'}),code('look_first'));assert.throws(()=>bot.askReview(post.id),code('owner_only'));assert.throws(()=>bot.result({id:post.id,revision:1,result:'problem'}),code('owner_only'));
 assert.equal(p.askReview(post.id).status,'needs_review');p.approve(post.id,1);assert.ok(p.handoff(post.id));
});
test('own copies: only finished, checked, old and unused ones are tidied',async()=>{const {home,p,db}=setup(),a=p.saveAccount({platform:'youtube',name:'Y',handle:'@y'}),b=p.saveAccount({platform:'x',name:'X',handle:'@x'});
 const f=own.endFilm(home,'u1',send(home,'u1','film','../../gate film.mp4',movie(1))),g=own.endFilm(home,'u1',send(home,'u1','film','two.mp4',movie(2)));assert.ok(own.isOwn(home,'u1',f.path));assert.ok(!own.isOwn(home,'u2',f.path));
 assert.throws(()=>own.endFilm(home,'u1',send(home,'u1','film','fake.mp4',Buffer.alloc(5000,1))),code('invalid_file'));assert.equal(fs.readdirSync(path.dirname(f.path)).length,2);
 const put=(acc,files,t)=>p.savePost({account:acc.id,title:t,files,day:'2027-01-01',time:'09:00'}).post;
 const one=put(a,[f.path],'one'),two=put(b,[f.path],'two'),three=put(a,[g.path],'three'),four=put(a,[film],'four');assert.equal(one.media[0].own,true);assert.equal(four.media[0].own,false);
 for(const q of [one,three,four]){p.approve(q.id,1);await p.checkLink({id:q.id,revision:p.post(q.id).revision,link:'https://youtu.be/'+q.title,seen:true});}
 db.prepare("UPDATE app_content_planner__posts SET published_at='2020-01-01T00:00:00Z' WHERE status='published'").run();
 // the pending draft on X still needs the first copy; the owner's own file is never listed
 let l=p.tidyLook(30);assert.equal(l.count,1);assert.equal(l.files[0].path,g.path);assert.deepEqual(p.tidy(),{count:0,bytes:0});
 p.saveSettings({tidy:30});assert.equal(p.tidy().count,1);assert.ok(!fs.existsSync(g.path)&&fs.existsSync(f.path)&&fs.existsSync(film));assert.ok(p.post(three.id).tidiedAt);assert.equal(p.post(three.id).media[0].tidied,true);
 p.removePost(two.id);assert.equal(p.tidyLook(30).count,0,'a removed post may come back');p.removePost(two.id,false);p.approve(two.id,1);p.result({id:two.id,revision:p.post(two.id).revision,result:'published',link:'https://x.com/x/status/2'});
 db.prepare("UPDATE app_content_planner__posts SET published_at='2020-01-01T00:00:00Z'").run();assert.equal(p.tidyLook(30).count,0,'nobody looked at the link');await p.checkLink({id:two.id,revision:p.post(two.id).revision,seen:true});assert.equal(p.tidyLook(30).count,1);
 assert.throws(()=>own.deleteOwn(home,'u1',film),code('forbidden'));assert.throws(()=>own.deleteOwn(home,'u2',f.path),code('forbidden'));});
test('a backup comes back without any yes',()=>{const {home,p}=setup(),a=p.saveAccount({platform:'youtube',name:'Y',handle:'@y',strategy:{tone:'calm'},checked:true}),n=p.savePlatform({name:'Mastodon',url:'https://mastodon.social'});
 const mkp=(t,more={})=>p.savePost({account:a.id,title:t,body:t,day:'2027-01-01',time:'09:00',...more}).post,yes=mkp('yes',{files:[film]});p.approve(yes.id,1);const out=mkp('out');p.approve(out.id,1);p.result({id:out.id,revision:p.post(out.id).revision,result:'published',link:'https://youtu.be/out'});const sched=mkp('sched');p.approve(sched.id,1);p.result({id:sched.id,revision:p.post(sched.id).revision,result:'scheduled'});p.saveNote({account:a.id,body:'note'});
 const parts=[];let b=p.backup();parts.push(b.data);for(let i=1;i<b.parts;i++)parts.push(p.backup({id:b.id,part:i}).data);const bytes=Buffer.concat(parts.map(x=>Buffer.from(x,'base64')));
 const q=createPlanner(mk(),'u9','owner',home),data=own.readBackup('u9',send(home,'u9','backup','b.json',bytes));assert.equal(q.restoreLook(data).posts,3);const r=q.restore(data);assert.equal(r.posts,3);
 const st=Object.fromEntries(q.calendar().posts.map(x=>[x.title,x]));assert.equal(st.yes.status,'needs_review');assert.equal(st.out.status,'published');assert.equal(st.out.linkCheck,'');assert.equal(st.sched.problemKind,'unsure');assert.throws(()=>q.handoff(st.yes.id),code('not_approved'));assert.equal(q.accounts()[0].checkedAt,null);assert.equal(q.accounts()[0].strategy.tone,'calm');assert.ok(q.platforms().some(x=>x.id===n.id));
 assert.equal(q.restore(data).posts,0);assert.equal(q.calendar().posts.length,3);p.savePost({id:sched.id,note:'mine'});p.restore(data);assert.equal(p.post(sched.id).note,'mine','a restore never overwrites');
 assert.throws(()=>own.readBackup('u9',send(home,'u9','backup','b.json',Buffer.from('{"format":"other","version":1}'))),code('invalid_input'));});
const listener=()=>{const cards=[],chats=[],gone=[];return {cards,chats,gone,notes:{card:async c=>{cards.push(c);return {id:'n'+cards.length};},chatNews:async n=>{chats.push(n);return {conversationId:'chat-1'};},updateCard:async(...a)=>{gone.push(a);}}};};
test('one reminder when the time has come',async()=>{const {home,p,db}=setup(),a=p.saveAccount({platform:'x',name:'Me',handle:'@me'}),d=new Date(Date.now()-36e5).toISOString();
 const {post}=p.savePost({account:a.id,body:'now',day:d.slice(0,10),time:d.slice(11,16),zone:'UTC'}),later=p.savePost({account:a.id,body:'later',day:'2030-01-01',time:'09:00',zone:'UTC'}).post,{cards,chats,notes}=listener();
 assert.equal(await tellNews(db,home,notes),0);p.approve(post.id,1);p.approve(later.id,1);assert.equal(await tellNews(db,home,notes),1);assert.equal(await tellNews(db,home,notes),0);
 assert.deepEqual(cards[0].payload.open,{place:'chat',id:'chat-1'});assert.deepEqual([chats[0].code,chats[0].posts],['due',[post.id]]);assert.ok(cards[0].groupKey.length<=64);
 // The owner wrote "stop" in the planner's chat: nothing is told, and it is not lost.
 const q=p.savePost({account:a.id,body:'quiet',day:d.slice(0,10),time:d.slice(11,16),zone:'UTC'}).post;p.approve(q.id,1);const n0=cards.length;assert.equal(await tellNews(db,home,{...notes,chatNews:async()=>({conversationId:'chat-1',quiet:true})}),0);assert.equal(cards.length,n0);assert.equal(await tellNews(db,home,notes),1);
 // An older Girru has no chat news: the card opens the post itself.
 const e=p.savePost({account:a.id,body:'old host',day:d.slice(0,10),time:d.slice(11,16),zone:'UTC'}).post;p.approve(e.id,1);const only=[];await tellNews(db,home,{card:async c=>{only.push(c);}});assert.deepEqual(only[0].payload.open,{place:'content-planner',id:e.id});});
test('news: one card for all that waits, once the agent stopped adding; progress, posted, needs you; nothing twice',async()=>{const {home,p,db}=setup(),bot=createPlanner(db,'u1','agent:x',home),{cards,chats,gone,notes}=listener(),a=p.saveAccount({platform:'x',name:'Me',handle:'@me',checked:true}),later=n=>Date.now()+n*60000;
 const mk=(t,by=bot,more={})=>by.savePost({account:a.id,title:t,body:t+' text',day:'2030-01-02',time:'09:00',...more}).post;
 const own=mk('mine',p);p.askReview(own.id);const one=mk('one'),two=mk('two');bot.askReview(one.id);
 const tools=new Map(plannerTools(home,()=>db).map(t=>[t.name,t])),ctx={userId:'u1',agentId:'x'};
 assert.equal((await tools.get('planner_progress').execute({done:3,total:2},ctx)).is_error,true);await tools.get('planner_progress').execute({done:1,total:2},ctx);
 assert.equal(await tellNews(db,home,notes),1);assert.equal(await tellNews(db,home,notes),0);assert.deepEqual([chats.length,cards[0].kind,cards[0].title],[0,'progress','1 of 2 posts are ready'],'progress is only the side card');
 bot.askReview(two.id);await tools.get('planner_progress').execute({done:2,total:2},ctx);assert.equal(await tellNews(db,home,notes),0,'waits until nothing is added for a moment');
 assert.equal(await tellNews(db,home,notes,later(3)),1);assert.deepEqual([chats[0].code,[...chats[0].posts].sort(),chats[0].key],['ready',[one.id,two.id].sort(),'posts']);assert.equal(cards[1].groupKey,cards[0].groupKey);assert.equal(await tellNews(db,home,notes,later(4)),0);
 p.approve(one.id,1);p.approve(two.id,1);assert.equal(await tellNews(db,home,notes,later(5)),0);assert.equal(gone.length,1,'the card goes when nothing waits');
 bot.result({id:one.id,revision:1,result:'published',link:'https://x.com/me/status/1'});p.result({id:own.id,revision:(p.approve(own.id,1)).revision,result:'published',link:'https://x.com/me/status/2'});
 assert.equal(await tellNews(db,home,notes,later(6)),1);assert.deepEqual([chats[1].code,chats[1].posts],['posted',[one.id]],'what the owner did is no news');
 bot.result({id:two.id,result:'signed_out'});const file=path.join(dir,'gone.mp4');fs.copyFileSync(film,file);const today=new Date().toISOString().slice(0,10),lost=mk('lost',p,{files:[file],day:today,time:'23:59',zone:'UTC'});p.approve(lost.id,1);fs.rmSync(file);
 assert.equal(await tellNews(db,home,notes),1);assert.equal(chats[2].code,'needs');assert.deepEqual([...chats[2].posts].sort(),[two.id,lost.id].sort());assert.match(cards.at(-1).body,/signed out/);assert.equal(await tellNews(db,home,notes),0);
 assert.ok(chats.every(c=>/only the owner approves/.test(c.detail)&&c.detail.length<2000));});
test('show posts as cards, "this" is the open one, a move keeps the time before',async()=>{const {home,p,db}=setup(),a=p.saveAccount({platform:'x',name:'Me',handle:'@me'}),{post}=p.savePost({account:a.id,title:'T',body:'b',day:'2030-01-02',time:'09:00'}),tools=new Map(plannerTools(home,()=>db).map(t=>[t.name,t])),ctx={userId:'u1',agentId:'x'},run=async(n,v)=>JSON.parse((await tools.get(n).execute(v,ctx)).content[0].text);
 assert.match((await tools.get('planner_show').execute({ids:[post.id]},ctx)).content[0].text,new RegExp(`^\\{"show":\\["${post.id}"\\]`));assert.equal((await tools.get('planner_show').execute({ids:['nope']},ctx)).is_error,true);
 assert.equal((await run('planner_overview',{})).onScreen,null);p.look(post.id);assert.equal((await run('planner_overview',{})).onScreen.id,post.id);assert.equal(createPlanner(db,'u2').onScreen(),null);
 await run('planner_save_post',{id:post.id,day:'2030-01-05'});assert.match(p.history(post.id)[0].detail,/Time before: 2030-01-02 09:00/);});

test('a post that needs a picture or a video cannot be approved without one',()=>{const {p}=setup(),a=p.saveAccount({platform:'instagram',name:'A',handle:'@a'}),mk=(format,more={})=>p.savePost({account:a.id,title:format,body:'Text of '+format,format,day:'2027-03-02',time:'09:00',...more}).post;
 for(const f of ['image','short-video','long-video','carousel','story']){const x=mk(f);assert.throws(()=>p.approve(x.id,1),code('no_file'),f);assert.equal(p.post(x.id).status,'draft');}
 for(const f of ['text','link'])assert.equal(p.approve(mk(f).id,1).status,'approved');
 const x=mk('short-video'),full=p.savePost({id:x.id,files:[film]}).post;assert.equal(p.approve(full.id,full.revision).status,'approved');
 const gone=p.savePost({id:x.id,format:'short-video',files:[]}).post;assert.equal(gone.status,'needs_review');assert.throws(()=>p.approve(gone.id,gone.revision),code('no_file'));
});
test('each account keeps the browser its owner signs in with',()=>{const {db,p,home}=setup(),a=p.saveAccount({platform:'x',name:'A',handle:'@a'}),b=p.saveAccount({platform:'x',name:'B',handle:'@b'}),safari={id:'Safari',name:'Safari'};
 assert.equal(a.browser,null);p.saveAccount({id:a.id,checked:true});const c=p.saveAccount({id:a.id,browser:safari});assert.deepEqual(c.browser,safari);assert.ok(c.checkedAt);assert.equal(p.accounts().find(x=>x.id===b.id).browser,null);
 assert.deepEqual(p.saveAccount({id:a.id,name:'A2'}).browser,safari);assert.deepEqual(p.signedOut(a.id).browser,safari);assert.equal(p.saveAccount({id:a.id,browser:null}).browser,null);
 for(const bad of ['Safari',{id:'Safari'},{id:'',name:'x'},{id:'x',name:'y',path:'/bin/sh'},{id:'x'.repeat(200),name:'y'}])assert.throws(()=>p.saveAccount({id:a.id,browser:bad}),code('invalid_input'));
 assert.throws(()=>createPlanner(db,'u1','agent:a',home).saveAccount({id:a.id,browser:safari}),code('owner_only'));
 assert.equal(p.saveSettings({openIn:'Google Chrome'}).openIn,'Google Chrome');assert.equal(p.saveSettings({view:'week'}).openIn,'Google Chrome');for(const bad of ['',5,null,'x'.repeat(200)])assert.throws(()=>p.saveSettings({openIn:bad}),code('invalid_input'));});

test('X embed text only accepts a complete paragraph and never returns markup', async () => {
  const { lookAtLink } = await import(P + '/src/link-check.js');
  const check = html => lookAtLink('x', { handle: 'me' }, { body: 'Hello world' }, 'https://x.com/me/status/1',
    oembed(200, { author_url: 'https://x.com/me', html }));
  const ok = await check('<p lang="en">Hello<br/>world <a href="https://example.com/">link</a></p>');
  assert.equal(ok.state, 'match');
  assert.equal(ok.title, 'Hello world');
  for (const html of ['<p>Hello <em>world</em></p>', '<p>Hello world', '<p>Hello <a>world</p>', '<p>Hello <<br>world</p>']) {
    const result = await check(html);
    assert.equal(result.state, 'account_only');
    assert.equal(result.title, '');
  }
  assert.doesNotMatch((await check('<p>&lt;sample&gt; &amp; text</p>')).title, /[<>]/);
});
