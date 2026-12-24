import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
async function fixture(t,id='browser'){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'girru-browser-index-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 for(const dir of ['apps','mcp','skills','specialties','scripts'])await fs.mkdir(path.join(root,dir));
 await fs.copyFile(path.join(source,'scripts/build-index.mjs'),path.join(root,'scripts/build-index.mjs'));
 await fs.copyFile(path.join(source,'scripts/catalog-media.mjs'),path.join(root,'scripts/catalog-media.mjs'));
 await fs.copyFile(path.join(source,'scripts/avatars.mjs'),path.join(root,'scripts/avatars.mjs'));
 await fs.copyFile(path.join(source,'scripts/providers.mjs'),path.join(root,'scripts/providers.mjs'));
 for(const f of ['validate.mjs','provider-1.schema.json']){await fs.mkdir(path.join(root,'provider-kit'),{recursive:true});await fs.copyFile(path.join(source,'provider-kit',f),path.join(root,'provider-kit',f));}
 const app=path.join(root,'apps',id);await fs.mkdir(path.join(app,'package'),{recursive:true});
 const manifest=JSON.parse(await fs.readFile(path.join(source,'apps/browser/manifest.json'),'utf8'));manifest.id=id;
 manifest.runtime={version:manifest.version,protocolVersion:1,archives:{'darwin-arm64':{url:'https://github.com/Dpro-at/girru-store/releases/download/synthetic/browser.tar.gz',sha256:'a'.repeat(64),size:100}}};
 await fs.cp(path.join(source,'apps/browser/media'),path.join(app,'media'),{recursive:true});
 await fs.writeFile(path.join(app,'manifest.json'),JSON.stringify(manifest));
 await fs.writeFile(path.join(app,'package/agentplayer.plugin.json'),JSON.stringify({id,version:manifest.version}));
 const {buildIndex}=await import(pathToFileURL(path.join(root,'scripts/build-index.mjs')));return {buildIndex,manifest,app};
}
test('Browser is listed with its tool package only: nothing to download or start',async t=>{
 const {buildIndex,manifest,app}=await fixture(t);delete manifest.runtime;await fs.writeFile(path.join(app,'manifest.json'),JSON.stringify(manifest));
 const browser=buildIndex().items[0];assert.equal(browser.id,'browser');assert.ok(browser.package.files.length);assert.equal(browser.runtime,undefined);
});
test('no app, Browser included, pairs a package with a native runtime',async t=>{
 for(const id of ['browser','other-app']){const {buildIndex}=await fixture(t,id);assert.throws(buildIndex,/either a package or a native runtime/);}
});
