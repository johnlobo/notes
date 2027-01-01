export type CaptureDraft={title:string;url:string;selection:string;comment:string};
export const CAPTURE_STORAGE='notes.quick-capture.v1';
export const CAPTURE_TTL=30*60*1000;
export const emptyCapture=():CaptureDraft=>({title:'',url:'',selection:'',comment:''});
export function captureDraft(input:unknown):CaptureDraft{
 if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('La captura no tiene un formato válido.');
 const value=input as Record<string,unknown>,result=emptyCapture();
 for(const [key,max]of [['title',500],['url',4096],['selection',20000],['comment',10000]] as const){
  const field=value[key]??'';if(typeof field!=='string'||field.length>max)throw new Error(`El campo ${key} supera el tamaño permitido o no es válido.`);result[key]=field;
 }
 result.url=result.url.trim();if(result.url){let url:URL;try{url=new URL(result.url);}catch{throw new Error('El enlace no es válido.');}if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error('Usa un enlace HTTP o HTTPS sin credenciales.');result.url=url.href;}
 return result;
}
export function captureFromHash(hash:string){
 if(hash.length>300000)throw new Error('La captura es demasiado grande.');
 const value=JSON.parse(decodeURIComponent(hash.replace(/^#/,'')));if(value?.version!==1)throw new Error('La versión de la captura no es compatible.');return captureDraft(value);
}
export function bookmarklet(origin:string){
 const base=new URL(origin);if(!['http:','https:'].includes(base.protocol))throw new Error('Origen no válido');
 const target=JSON.stringify(base.origin+'/capture#');
 return `javascript:void(function(){if(!/^https?:$/.test(location.protocol)){alert('Abre una página web para guardarla en Notes.');return;}var u=new URL(location.href);u.username='';u.password='';var d={version:1,title:document.title.slice(0,500),url:u.href.slice(0,4096),selection:String(window.getSelection()||'').slice(0,20000)};window.open(${target}+encodeURIComponent(JSON.stringify(d)),'_blank','noopener,noreferrer');}())`;
}
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
export function captureContent(draft:CaptureDraft){
 const paragraphs=(text:string)=>text.split(/\r?\n/).map(line=>`<p>${escape(line)||'<br>'}</p>`).join('');
 return (draft.url?`<p><a href="${escape(draft.url)}">${escape(draft.url)}</a></p>`:'')+(draft.selection?`<blockquote>${paragraphs(draft.selection)}</blockquote>`:'')+(draft.comment?paragraphs(draft.comment):'')||'<p></p>';
}
