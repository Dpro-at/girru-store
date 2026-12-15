import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const TYPES={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp'};
const FILE=/^media\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}\.(png|jpe?g|gif|webp)$/;
export function readCatalogMedia(root,folder,id,manifest){
  if(!['apps','mcp','skills','specialties','setups'].includes(folder)||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))throw Error('Invalid media item');
  let total=0;
  const file=(source,max)=>{
    if(typeof source!=='string'||!FILE.test(source))throw Error('Media must be a PNG, JPEG, WebP or GIF under the item media/ folder');
    for(const part of [folder,`${folder}/${id}`,`${folder}/${id}/media`,`${folder}/${id}/${source}`])if(fs.lstatSync(path.join(root,part)).isSymbolicLink())throw Error('Media links are not allowed');
    // Open once without following a link, then check and read that same open file, so the file cannot change between the check and the read.
    const fd=fs.openSync(path.join(root,folder,id,source),fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0));
    let bytes;
    try{
      const stat=fs.fstatSync(fd);
      if(!stat.isFile()||stat.size<1||stat.size>max||(total+=stat.size)>20*1024*1024)throw Error('Media exceeds the file or 20 MB item limit');
      bytes=fs.readFileSync(fd);
    }finally{fs.closeSync(fd);}
    if(bytes.length>max)throw Error('Media exceeds the file or 20 MB item limit');
    const ext=source.split('.').pop(),type=TYPES[ext];
    const valid=type==='image/png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):type==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:type==='image/gif'?/^GIF8[79]a$/.test(bytes.subarray(0,6).toString()):bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
    if(!valid)throw Error('Media contents do not match their extension');
    return {path:`${folder}/${id}/${source}`,sha256:createHash('sha256').update(bytes).digest('hex'),size:bytes.length,type};
  };
  const result={};
  if(manifest.iconImage!==undefined)result.iconImage=file(manifest.iconImage,1024*1024);
  if(manifest.images!==undefined){
    if(!Array.isArray(manifest.images)||manifest.images.length>8)throw Error('An item may have at most 8 gallery images');
    const seen=new Set();
    result.images=manifest.images.map(image=>{
      if(!image||Object.keys(image).sort().join(',')!=='alt,src'||typeof image.alt!=='string'||!image.alt.trim()||image.alt.length>500||/[\u0000-\u001f\u007f]/.test(image.alt)||seen.has(image.src))throw Error('Each gallery image needs a unique src and useful alt text');
      seen.add(image.src);return {...file(image.src,5*1024*1024),alt:image.alt};
    });
  }
  return result;
}
