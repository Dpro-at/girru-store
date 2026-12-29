import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {DatabaseSync} from 'node:sqlite';
// The app runs on the host's better-sqlite3; the built-in driver with a small transaction helper is enough here.
class Database extends DatabaseSync{transaction(fn){return (...a)=>{this.exec('BEGIN');try{const r=fn(...a);this.exec('COMMIT');return r;}catch(e){this.exec('ROLLBACK');throw e;}};}}
const P=fileURLToPath(new URL('../../apps/content-planner/package',import.meta.url));const {createPlanner}=await import(P+'/src/planner.js');const {readChunk}=await import(P+'/src/media.js');const {plannerTools}=await import(P+'/src/tools.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'girru-planner-test-'));process.on('exit',()=>fs.rmSync(dir,{recursive:true,force:true}));
const film=path.join(dir,'a.mp4');fs.writeFileSync(film,Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(2e6,7)]));
const mk=()=>{const db=new Database(':memory:');db.exec(fs.readFileSync(P+'/migrations/001_planner.sql','utf8'));return db;};
const code=c=>e=>e.code===c||(console.error(e),false);
test('the whole way from draft to a real link',()=>{const db=mk(),p=createPlanner(db,'u1');
 assert.equal(p.platforms().length,6);assert.ok(p.platforms().every(x=>x.allowsProgram!=='yes'));
 const a=p.saveAccount({platform:'youtube',type:'channel',name:'Dpro',handle:'@dpro_at',strategy:{times:'9:00, 17:00',tone:'calm'}});
 assert.throws(()=>p.saveAccount({platform:'youtube',type:'channel',name:'x',handle:'@DPRO_at'}),code('exists'));
 let {post}=p.savePost({account:a.id,title:'Garden gate',body:'Some things stay in the house. Really.',files:[film],day:'2027-03-02',time:'17:00',zone:'Europe/Vienna'});
 assert.equal(post.format,'short-video');assert.equal(post.status,'draft');
 assert.throws(()=>p.handoff(post.id),code('not_approved'));assert.throws(()=>p.result({id:post.id,result:'published',link:'https://youtu.be/abc'}),code('not_approved'));
 p.askReview(post.id);assert.throws(()=>p.approve(post.id,99),code('changed'));post=p.approve(post.id,post.revision);assert.equal(post.status,'approved');
 assert.equal(p.savePost({id:post.id,note:'only a note'}).post.status,'approved');
 post=p.savePost({id:post.id,time:'18:00'}).post;assert.equal(post.status,'needs_review');assert.throws(()=>p.handoff(post.id),code('not_approved'));
 post=p.approve(post.id,post.revision);const h=p.handoff(post.id);assert.equal(h.files[0].ready,true);assert.equal(h.canScheduleThere,'yes');assert.equal(h.byHand,true);
 post=p.result({id:post.id,result:'scheduled'});assert.throws(()=>p.savePost({id:post.id,body:'x'}),code('scheduled'));
 assert.throws(()=>p.result({id:post.id,result:'published',link:'https://evil.example/x'}),code('wrong_link'));assert.throws(()=>p.result({id:post.id,result:'published',link:'https://notyoutube.com/x'}),code('wrong_link'));
 post=p.result({id:post.id,result:'published',link:'https://youtube.com/shorts/abc'});assert.equal(post.status,'published');
 assert.throws(()=>p.savePost({id:post.id,body:'y'}),code('published'));
 const twin=p.savePost({account:a.id,title:'Again',files:[film],day:'2027-03-09',time:'09:00'});assert.equal(twin.twins.length,1);
 const t2=p.approve(twin.post.id,1);assert.throws(()=>p.result({id:t2.id,result:'published',link:'https://youtube.com/shorts/abc'}),code('link_used'));
 const f=p.freeSlots({account:a.id,from:'2027-03-09',days:1});assert.deepEqual(f.slots,[{day:'2027-03-09',time:'17:00'}]);
 assert.ok(p.history(post.id).length>=6);assert.equal(p.calendar({from:'2027-03-01',to:'2027-03-31'}).posts.length,2);assert.equal(p.calendar({search:'100%'}).posts.length,0);
 // another person sees nothing
 const o=createPlanner(db,'u2');assert.equal(o.calendar().posts.length,0);assert.throws(()=>o.post(post.id),code('not_found'));assert.throws(()=>o.approve(post.id,3),code('not_found'));
 // a changed film stops the yes; a moved account too
 const c=p.savePost({account:a.id,title:'c',files:[film],day:'2027-03-10',time:'09:00'}).post;p.approve(c.id,1);p.saveAccount({id:a.id,handle:'@other'});assert.equal(p.post(c.id).status,'needs_review');
 fs.appendFileSync(film,'x');assert.throws(()=>p.approve(c.id,1),code('file_changed'));
 const part=p.savePost({id:c.id,files:[film]}).post;const m=readChunk(p.mediaItem(part.id),1);assert.equal(m.chunks,2);
 p.removePost(c.id);assert.throws(()=>p.post(c.id),code('not_found'));p.removePost(c.id,false);assert.ok(p.post(c.id));
});
test('bad files, dates, sources and fields are refused',()=>{const p=createPlanner(mk(),'u1'),a=p.saveAccount({platform:'x',name:'Me',url:'https://x.com/me'});
 const txt=path.join(dir,'t.mp4');fs.writeFileSync(txt,'secret secret secret secret');assert.throws(()=>p.savePost({account:a.id,files:[txt]}),code('invalid_file'));
 fs.mkdirSync(path.join(dir,'.ssh'));fs.writeFileSync(path.join(dir,'.ssh','k.png'),Buffer.concat([Buffer.from([0x89]),Buffer.from('PNG'),Buffer.alloc(40)]));fs.symlinkSync(path.join(dir,'.ssh','k.png'),path.join(dir,'link.png'));assert.throws(()=>p.savePost({account:a.id,files:[path.join(dir,'link.png')]}),code('invalid_file'));
 assert.throws(()=>p.savePost({account:a.id,body:'x',day:'2027-02-30'}),code('invalid_input'));assert.throws(()=>p.savePost({account:a.id,body:'x',time:'25:00'}),code('invalid_input'));assert.throws(()=>p.savePost({account:a.id,body:'x',status:'approved'}),code('invalid_input'));
 assert.throws(()=>p.savePlatform({id:'x',allowsProgram:'yes',ruleSource:''}),code('source_needed'));assert.throws(()=>p.savePlatform({name:'New',url:'https://new.example',formats:{text:{works:'yes'}}}),code('source_needed'));assert.throws(()=>p.saveAccount({platform:'x',name:'b',url:'javascript:alert(1)'}),code('invalid_input'));
 const n=p.savePlatform({name:'Mastodon!',url:'https://mastodon.social'});assert.equal(n.id,'mastodon');assert.equal(n.allowsProgram,'unknown');assert.equal(n.formats.text.schedule,'unknown');});
test('agents have no approve tool and work as their owner',async()=>{const db=mk(),t=Object.fromEntries(plannerTools().map(x=>[x.name,x]));assert.ok(!Object.keys(t).some(x=>/approve|send|publish/.test(x)));
 const call=async(n,a)=>{const r=await t[n].execute(a,{db,userId:'agent1',accessOwnerId:'u1',agentId:'agent1'});return r.is_error?r.error:JSON.parse(r.content[0].text);};
 const {account}=await call('planner_save_account',{platform:'x',name:'Me',handle:'@me'});const {post}=await call('planner_save_post',{account:account.id,body:'hello',day:'2027-01-01',time:'09:00'});assert.equal(await call('planner_handoff',{id:post.id}),'not_approved');
 createPlanner(db,'u1').approve(post.id,1);assert.equal((await call('planner_handoff',{id:post.id})).platform.allowsProgram,'no');assert.equal((await call('planner_save_post',{id:post.id,body:'changed'})).post.status,'needs_review');assert.equal(createPlanner(db,'u1').calendar().posts.length,1);});
test('import a copy of the real planner',{skip:!process.env.STATE},()=>{const db=mk(),p=createPlanner(db,'u1');const before=fs.readFileSync(process.env.STATE);console.time('import');const r=p.importPostStudio(process.env.STATE);console.timeEnd('import');console.log(r);assert.ok(before.equals(fs.readFileSync(process.env.STATE)));const again=p.importPostStudio(process.env.STATE);assert.equal(again.added,0);
 console.log(p.accounts().map(a=>a.platform+':'+a.name),db.prepare("select status,format,count(*) n from app_content_planner__posts group by 1,2").all(),db.prepare("select title,problem,note from app_content_planner__posts where problem<>'' limit 4").all(),p.needsYou().count,p.needsYou().later);});
