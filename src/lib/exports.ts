import { Readable } from 'node:stream';
import { ZipFile } from 'yazl';
import type PocketBase from 'pocketbase';
import sanitizeHtml from 'sanitize-html';
import { cleanHtml, NOTE_TAGS } from './html';
import { unpack } from './store';
import { assert, HttpError } from './errors';

export const escapeHtml=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const attachmentPath=(id:string,name:string)=>`adjuntos/${id}-${name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]/g,'_').replace(/^\.+/,'').slice(0,100)||'archivo'}`;
export function offlineContent(content:string,files:Map<string,string>){
 return sanitizeHtml(cleanHtml(content),{allowedTags:NOTE_TAGS,allowedAttributes:false,allowedSchemes:['http','https','mailto'],allowProtocolRelative:false,transformTags:{
  img:(tag,attrs)=>{const id=/^\/api\/attachments\/([a-z0-9-]+)$/.exec(attrs.src||'')?.[1];if(!id||!files.has(id))throw new HttpError(409,'Hay una imagen sin adjunto. Revisa la nota antes de exportarla.');return {tagName:tag,attribs:{...attrs,src:files.get(id)!}};},
  a:(tag,attrs)=>{if((attrs.href||'').startsWith('/api/attachments/')){const id=attrs.href.slice('/api/attachments/'.length);if(!files.has(id))throw new HttpError(409,'Hay un enlace a un adjunto no disponible. Revisa la nota.');return {tagName:tag,attribs:{...attrs,href:files.get(id)!}};}return {tagName:tag,attribs:attrs};},
 }});
}
function page(title:string,body:string){return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${escapeHtml(title)}</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:900px;margin:40px auto;padding:0 20px;color:#283c33}img{max-width:100%;height:auto}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccd5ce;padding:8px}th{background:#eaf2eb}pre{white-space:pre-wrap}a{color:#287458}small{color:#66776d}li{margin:8px 0}</style></head><body>${body}</body></html>`;}
export async function exportZip(pb:PocketBase,params:URLSearchParams,requestSignal:AbortSignal){
 const scope=params.get('scope')||'all',id=params.get('id')||'',includeTrash=params.get('trash')==='1';
 assert(['note','notebook','all'].includes(scope),'Ámbito de exportación no válido');
 if(scope!=='all')assert(/^[a-z0-9]{15}$/.test(id),'Identificador no válido');
 if(scope==='note')await pb.collection('notes').getOne(id,{fields:'id'});
 if(scope==='notebook')await pb.collection('notebooks').getOne(id,{fields:'id'});
 const filter=scope==='note'?pb.filter('id = {:id}',{id}):(scope==='notebook'?pb.filter('notebook = {:id}',{id})+' && ':'')+(includeTrash?'id != ""':'deleted = false');
 const rows=await pb.collection('notes').getFullList({filter,sort:'created,id',fields:'id,notebook,title,tags,favorite,pinned,deleted,created,updated,version,source_hash,source_created,source_updated'});
 const books=await pb.collection('notebooks').getFullList({fields:'id,name,position'}),noteIds=new Set(rows.map(n=>n.id));
 const attachments=(await pb.collection('attachments').getFullList({fields:'id,collectionId,collectionName,note,file,filename,mime,source_hash,created,updated'})).filter(a=>noteIds.has(a.note));
 const noteFiles=rows.map(row=>({...unpack(row),content:undefined,sourceHash:row.source_hash||null,sourceCreated:row.source_created||null,sourceUpdated:row.source_updated||null,storedCreated:row.created,storedUpdated:row.updated,path:`notas/${row.id}/index.html`,attachments:attachments.filter(a=>a.note===row.id).map(a=>a.id)}));
 const manifest={format:'notes-export',schemaVersion:1,exportedAt:new Date().toISOString(),scope,includeTrash,notebooks:books.filter(b=>rows.some(n=>n.notebook===b.id)).map(b=>({id:b.id,name:b.name,position:Number(b.position)||0})),notes:noteFiles,attachments:attachments.map(a=>({id:a.id,note:a.note,name:a.filename,mime:a.mime,sourceHash:a.source_hash||null,created:a.created,updated:a.updated,path:`notas/${a.note}/${attachmentPath(a.id,a.filename)}`}))};
 const zip=new ZipFile(),output=zip.outputStream as Readable,abort=new AbortController();let active:Readable|undefined;
 const cancel=()=>{abort.abort();active?.destroy();output.destroy();};
 requestSignal.addEventListener('abort',cancel,{once:true});output.on('close',()=>{abort.abort();active?.destroy();requestSignal.removeEventListener('abort',cancel);});
 zip.on('error',()=>{abort.abort();active?.destroy();output.destroy(new Error('No se pudo completar la exportación. Vuelve a descargarla.'));});
 function lazy(path:string,load:()=>Promise<Readable>){zip.addReadStreamLazy(path,{compress:true},cb=>{if(abort.signal.aborted)return cb(new Error('Descarga cancelada'),Readable.from([]));void load().then(stream=>{if(abort.signal.aborted){stream.destroy();return;}active=stream;cb(null,stream);}).catch(error=>cb(error,Readable.from([])));});}
 zip.addBuffer(Buffer.from(JSON.stringify(manifest,null,2)),'metadata.json');
 zip.addBuffer(Buffer.from(page('Notas exportadas',`<h1>Notas exportadas</h1><p>${rows.length} notas · ${escapeHtml(manifest.exportedAt)}</p><ul>${noteFiles.map(n=>`<li><a href="${n.path}">${escapeHtml(n.title)}</a> <small>${escapeHtml(books.find(b=>b.id===n.notebook)?.name||'')} ${n.deleted?'· Papelera':''}</small></li>`).join('')}</ul>`)),'index.html');
 for(const row of rows){
  const files=attachments.filter(a=>a.note===row.id),paths=new Map(files.map(a=>[a.id,attachmentPath(a.id,a.filename)]));
  lazy(`notas/${row.id}/index.html`,async()=>{
   const fresh=await pb.collection('notes').getOne(row.id,{signal:abort.signal});
   if(fresh.version!==row.version)throw new Error('La nota cambió durante la exportación');
   const n=unpack(fresh),html=offlineContent(n.content,paths);
   return Readable.from([page(n.title,`<p><a href="../../index.html">Todas las notas</a></p><h1>${escapeHtml(n.title)}</h1><p><small>${escapeHtml(books.find(b=>b.id===n.notebook)?.name||'')} · ${escapeHtml(n.created)} · ${n.tags.map(escapeHtml).join(', ')}</small></p><article>${html}</article>${files.length?`<h2>Adjuntos</h2><ul>${files.map(a=>`<li><a href="${paths.get(a.id)}">${escapeHtml(a.filename)}</a></li>`).join('')}</ul>`:''}`)]);
  });
  for(const file of files)lazy(`notas/${row.id}/${paths.get(file.id)}`,async()=>{
   const token=await pb.files.getToken({signal:abort.signal});
   const response=await fetch(pb.files.getURL(file,file.file,{token}),{cache:'no-store',redirect:'error',signal:abort.signal});
   if(!response.ok||!response.body)throw new Error('Adjunto no disponible');
   return Readable.fromWeb(response.body as import('node:stream/web').ReadableStream);
  });
 }
 zip.end();if(requestSignal.aborted)cancel();
 return Readable.toWeb(output) as ReadableStream<Uint8Array>;
}
