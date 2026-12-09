const APP='dramaverse-play',TITLE='DRAMAVERSE PLAY';
const route='/__migration/restore';
const safeHeaders={'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','Netlify-CDN-Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const reply=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers:safeHeaders});
const safeEqual=(a,b)=>{const x=new TextEncoder().encode(a),y=new TextEncoder().encode(b);let n=x.length^y.length;for(let i=0;i<Math.max(x.length,y.length);i++)n|=(x[i]||0)^(y[i]||0);return n===0};
const sha=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('');
const isRecord=x=>x&&typeof x.key==='string'&&x.key.length>0&&x.key.length<=500&&!x.key.startsWith('/')&&!x.key.startsWith('__migration')&&Number.isSafeInteger(x.size)&&x.size>0&&x.size<=25*1024*1024&&/^[a-f0-9]{64}$/.test(x.sha256)&&x.httpMetadata&&x.customMetadata;
function page(){
 return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Restaurar — ${TITLE}</title><style>body{font:17px system-ui;background:#17151c;color:white;max-width:36rem;margin:auto;padding:1.5rem}input,button{box-sizing:border-box;width:100%;padding:1rem;margin:.6rem 0;font:inherit;border-radius:12px;border:1px solid #888}button{background:#82d9c5;color:#111;font-weight:bold}label{display:block;margin-top:1rem}#status{overflow-wrap:anywhere}a{color:#a2e0ff}</style><h1>Restaurar ${TITLE}</h1><p>Área exclusiva do criador. Selecione o arquivo de restauração deste aplicativo, guardado no seu celular. Os arquivos serão armazenados no servidor privado do aplicativo.</p><label for="code">Código de criador</label><input id="code" type="password" autocomplete="off" required><label for="file">Arquivo de restauração (.backup)</label><input id="file" type="file" accept=".backup" required><button id="start">Restaurar arquivos</button><p id="status" role="status"></p><p><a href="/">Voltar ao aplicativo</a></p><script>
const file=document.getElementById('file'),code=document.getElementById('code'),status=document.getElementById('status'),start=document.getElementById('start');
const app=${JSON.stringify(APP)};
function b64(s){return btoa(Array.from(new TextEncoder().encode(s),b=>String.fromCharCode(b)).join(''))}
start.onclick=async()=>{start.disabled=true;try{
 const f=file.files[0],key=code.value.trim();if(!f||!key)throw Error('Selecione o arquivo e informe seu código.');
 const first=await f.slice(0,12).arrayBuffer();if(first.byteLength!==12||new TextDecoder().decode(first.slice(0,8))!=='APPREST1')throw Error('Arquivo inválido.');
 const len=new DataView(first).getUint32(8);if(len<2||len>1024*1024)throw Error('Arquivo inválido.');
 const header=JSON.parse(await f.slice(12,12+len).text());if(header.format!=='APP-RESTORE-1'||header.app!==app||!Array.isArray(header.records)||!header.records.length)throw Error('Este arquivo pertence a outro aplicativo.');
 let n=0;const index=header.records;
 for(const r of index){
  if(!Number.isSafeInteger(r.offset)||!Number.isSafeInteger(r.size)||r.offset<0||r.size<1||12+len+r.offset+r.size>f.size)throw Error('Arquivo incompleto.');
  status.textContent='Restaurando '+(n+1)+' de '+index.length+'…';
  const metadata={key:r.key,size:r.size,httpMetadata:r.httpMetadata,customMetadata:r.customMetadata,sha256:r.sha256};
  const response=await fetch(location.pathname,{method:'POST',headers:{'X-Admin-Code':key,'X-Restore-Metadata':b64(JSON.stringify(metadata)),'Content-Type':'application/octet-stream'},body:f.slice(12+len+r.offset,12+len+r.offset+r.size)});
  const text=await response.json().catch(()=>({error:'Falha no envio. Tente novamente.'}));if(!response.ok)throw Error(text.error||'Falha no envio.');n++;
 }
 status.textContent='Restauração concluída: '+n+' arquivos verificados. Você já pode voltar ao aplicativo.';code.value='';
}catch(e){status.textContent=e.message+' Se algum arquivo já foi restaurado, ele será verificado da próxima vez.'}finally{start.disabled=false}};
</script>`;
}
export async function restore(request,bucket,adminCode){
 if(new URL(request.url).pathname!==route)return null;
 if(request.method==='GET')return new Response(page(),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Netlify-CDN-Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
 if(request.method!=='POST')return reply({error:'Método inválido.'},405);
 if(!safeEqual(request.headers.get('X-Admin-Code')||'',adminCode))return reply({error:'Código de criador incorreto.'},401);
 let record;try{const raw=request.headers.get('X-Restore-Metadata')||'';if(raw.length>8192)throw Error();record=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw),c=>c.charCodeAt(0))));if(!isRecord(record))throw Error()}catch{return reply({error:'Dados de restauração inválidos.'},400)}
 const data=await request.arrayBuffer();if(data.byteLength!==record.size||await sha(data)!==record.sha256)return reply({error:'Arquivo incompleto ou corrompido.'},400);
 let existing=await bucket.get(record.key);
 if(existing){if(await sha(await existing.arrayBuffer())!==record.sha256)return reply({error:'Já existe conteúdo diferente. Nenhum arquivo foi sobrescrito.'},409);return reply({restored:true,existing:true})}
 const put=await bucket.put(record.key,data,{httpMetadata:record.httpMetadata,customMetadata:record.customMetadata,onlyIf:{etagDoesNotMatch:'*'}});
 if(!put)return reply({error:'Arquivo alterado durante o envio. Tente novamente.'},409);
 existing=await bucket.get(record.key);
 if(!existing||await sha(await existing.arrayBuffer())!==record.sha256)return reply({error:'Não foi possível verificar a gravação.'},500);
 return reply({restored:true});
}
