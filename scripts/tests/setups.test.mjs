import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
// A copy of the store with the real marketing-agency setup and the items it points at.
async function fixture(t,change=m=>m){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'girru-setups-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.mkdir(path.join(root,'scripts'));
 for(const f of ['build-index.mjs','catalog-media.mjs','avatars.mjs','providers.mjs'])await fs.copyFile(path.join(source,'scripts',f),path.join(root,'scripts',f));
 for(const f of ['validate.mjs','provider-1.schema.json']){await fs.mkdir(path.join(root,'provider-kit'),{recursive:true});await fs.copyFile(path.join(source,'provider-kit',f),path.join(root,'provider-kit',f));}
 const m=JSON.parse(await fs.readFile(path.join(source,'setups/marketing-agency/manifest.json'),'utf8'));
 for(const [folder,ids] of [['specialties',m.setup.team.map(a=>a.specialty)],['skills',m.setup.team.flatMap(a=>a.skills)],['apps',m.setup.apps]])
  for(const id of new Set(ids)){const d=path.join(root,folder,id);await fs.mkdir(d,{recursive:true});const x=JSON.parse(await fs.readFile(path.join(source,folder,id,'manifest.json'),'utf8'));delete x.images;delete x.iconImage;delete x.runtime;await fs.writeFile(path.join(d,'manifest.json'),JSON.stringify(x));if(folder==='apps'&&await fs.stat(path.join(source,folder,id,'package')).catch(()=>null))await fs.cp(path.join(source,folder,id,'package'),path.join(d,'package'),{recursive:true});}
 await fs.cp(path.join(source,'setups/marketing-agency'),path.join(root,'setups/marketing-agency'),{recursive:true});
 await fs.writeFile(path.join(root,'setups/marketing-agency/manifest.json'),JSON.stringify(change(structuredClone(m))));
 const {buildSetups}=await import(pathToFileURL(path.join(root,'scripts/build-index.mjs')));return buildSetups;
}
test('a setup is listed with its team, portraits, apps and regular work',async t=>{
 const s=(await fixture(t))().items.find(x=>x.kind==='setup');
 assert.equal(s.id,'marketing-agency');assert.equal(s.setup.team.length,4);
 assert.match(s.setup.team[0].portrait.path,/^setups\/marketing-agency\/media\/agent-mira-v1\.png$/);assert.match(s.setup.team[0].portrait.sha256,/^[a-f0-9]{64}$/);
 assert.deepEqual(s.setup.apps,['seo','browser']);assert.ok(s.setup.work.every(w=>['daily','weekly'].includes(w.when.repeat)));
 assert.equal(s.images[0].path,'setups/marketing-agency/media/cover-v2.webp');
});
test('a setup may only point at items of this store',async t=>{
 for(const change of [m=>{m.setup.team[0].specialty='no-such-specialty';return m;},m=>{m.setup.team[0].skills=['no-such-skill'];return m;},m=>{m.setup.apps=['no-such-app'];return m;},m=>{m.setup.work[0].by='nobody';return m;}])
  assert.throws(await fixture(t,change),/specialty of this store|skills of this store|apps of this store|one of the team/);
});
test('a setup carries no code and asks only for times Girru can run',async t=>{
 assert.throws(await fixture(t,m=>{m.setup.work[0].when={repeat:'monthly',day:'1',time:'09:00'};return m;}),/repeat \(daily, weekly\)/);
 assert.throws(await fixture(t,m=>{m.setup.script='rm -rf /';return m;}),/unknown field "script"/);
 assert.throws(await fixture(t,m=>{m.package={};return m;}),/unknown field "package"/);
});
test('index.json never holds a setup: older Girru versions refuse a kind they do not know',async()=>{
 const index=JSON.parse(await fs.readFile(path.join(source,'index.json'),'utf8')),setups=JSON.parse(await fs.readFile(path.join(source,'setups.json'),'utf8'));
 assert.ok(index.items.every(x=>['app','mcp','skill','specialty'].includes(x.kind)));
 assert.ok(index.collections.every(c=>c.items.every(id=>index.items.some(x=>x.id===id))));
 assert.equal(setups.schema,1);assert.deepEqual(setups.items.map(x=>x.id).sort(),['clinic','marketing-agency','tech-support']);assert.ok(setups.items.every(x=>x.kind==='setup'));
});
