import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readCatalogMedia} from '../catalog-media.mjs';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ1sAAAAASUVORK5CYII=','base64');
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'store-media-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const dir=path.join(root,'apps','sample','media');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'cover.png'),png);fs.writeFileSync(path.join(dir,'second.png'),png);fs.writeFileSync(path.join(dir,'icon.gif'),Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64'));return {root,dir};}
test('legacy manifests stay unchanged; images preserve order and GIF icon bytes are described',t=>{
 const {root}=fixture(t);assert.deepEqual(readCatalogMedia(root,'apps','sample',{}),{});
 const result=readCatalogMedia(root,'apps','sample',{iconImage:'media/icon.gif',images:[{src:'media/second.png',alt:'Second first'},{src:'media/cover.png',alt:'Cover later'}]});
 assert.equal(result.iconImage.type,'image/gif');assert.equal(result.iconImage.sha256.length,64);assert.deepEqual(result.images.map(i=>i.alt),['Second first','Cover later']);assert.equal(result.images[0].path,'apps/sample/media/second.png');
});
test('paths, active image formats, links and disguised files are refused',t=>{
 const {root,dir}=fixture(t);for(const src of ['../cover.png','https://example.com/a.gif','media/../cover.png','media/%2e%2e.gif','media/logo.svg','media/file.gif?x'])assert.throws(()=>readCatalogMedia(root,'apps','sample',{iconImage:src}));
 fs.writeFileSync(path.join(dir,'disguised.png'),'<svg onload="bad"/>');assert.throws(()=>readCatalogMedia(root,'apps','sample',{iconImage:'media/disguised.png'}));
 fs.symlinkSync(path.join(dir,'cover.png'),path.join(dir,'linked.png'));assert.throws(()=>readCatalogMedia(root,'apps','sample',{iconImage:'media/linked.png'}));
});
test('descriptions, duplicate entries, count and byte budgets are enforced',t=>{
 const {root,dir}=fixture(t),image={src:'media/cover.png',alt:'Cover'};
 for(const images of [[{...image,alt:''}],[{...image,onclick:'bad'}],[image,image],Array(9).fill(image)])assert.throws(()=>readCatalogMedia(root,'apps','sample',{images}));
 fs.writeFileSync(path.join(dir,'large.gif'),Buffer.alloc(1024*1024+1));assert.throws(()=>readCatalogMedia(root,'apps','sample',{iconImage:'media/large.gif'}));
});
