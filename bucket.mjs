// R2-style adapter for site-wide Netlify Blob storage with strong reads,
// atomic conditional writes and range support. No credentials are bundled.
const textEncoder=new TextEncoder();
function shape(key,entry){
 const meta=entry.metadata||{};
 return {key,size:meta.size,etag:entry.etag,httpEtag:entry.etag,uploaded:new Date(meta.uploaded||0),
  httpMetadata:meta.httpMetadata||{},customMetadata:meta.customMetadata||{},
  writeHttpMetadata(headers){for(const [k,v] of Object.entries(this.httpMetadata)){const n={contentType:'Content-Type',contentLanguage:'Content-Language',contentDisposition:'Content-Disposition',contentEncoding:'Content-Encoding',cacheControl:'Cache-Control'}[k];if(n&&v)headers.set(n,v)}}};
}
async function toBlob(value){
 if(typeof value==='string')return new Blob([textEncoder.encode(value)]);
 if(value instanceof Blob)return value;
 if(value instanceof ArrayBuffer||ArrayBuffer.isView(value))return new Blob([value]);
 if(value?.getReader)return new Blob([await new Response(value).arrayBuffer()]);
 throw TypeError('Objeto inválido');
}
export class NetlifyBucket{
 constructor(store){this.store=store}
 async head(key){const entry=await this.store.getMetadata(key,{consistency:'strong'});return entry?shape(key,entry):null}
 async get(key,options={}){
  const entry=await this.store.getWithMetadata(key,{consistency:'strong',type:'blob'});
  if(!entry)return null;
  const result=shape(key,entry),size=entry.data.size;
  let offset=0,length=size;
  if(options.range){const r=options.range;if(r.suffix!==undefined){length=Math.min(size,Math.max(0,r.suffix));offset=size-length}else{offset=Math.min(size,Math.max(0,r.offset||0));length=Math.min(size-offset,Math.max(0,r.length??size-offset))}}
  const part=entry.data.slice(offset,offset+length);
  return {...result,size,get body(){return part.stream()},range:{offset,length},arrayBuffer:()=>part.arrayBuffer(),text:()=>part.text(),json:async()=>JSON.parse(await part.text())};
 }
 async put(key,value,opts={}){
  const blob=await toBlob(value),metadata={size:blob.size,uploaded:new Date().toISOString(),httpMetadata:opts.httpMetadata||{},customMetadata:opts.customMetadata||{}};
  const cond=opts.onlyIf||{},flags={};
  if(cond.etagMatches!==undefined){if(typeof cond.etagMatches!=='string'||cond.etagMatches==='*')throw Error('Condição não suportada');flags.onlyIfMatch=cond.etagMatches}
  if(cond.etagDoesNotMatch!==undefined){if(cond.etagDoesNotMatch!=='*')throw Error('Condição não suportada');flags.onlyIfNew=true}
  const write=await this.store.set(key,blob,{metadata,...flags});
  if(!write.modified)return null;
  if(!write.etag)throw Error('A gravação não foi confirmada');
  return shape(key,{metadata,etag:write.etag})
 }
 async delete(keys){for(const k of Array.isArray(keys)?keys:[keys])await this.store.delete(k)}
 async list(opts={}){
  const {blobs}=await this.store.list({prefix:opts.prefix||''});
  const after=opts.cursor||'',limit=Math.min(1000,Math.max(1,Number(opts.limit||1000)));
  const rows=blobs.filter(b=>b.key>after).sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
  const selected=rows.slice(0,limit);
  const objects=(await Promise.all(selected.map(b=>this.head(b.key)))).filter(Boolean);
  return {objects,truncated:rows.length>limit,cursor:rows.length>limit?selected.at(-1).key:undefined,delimitedPrefixes:[]};
 }
}
