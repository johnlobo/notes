import type PocketBase from 'pocketbase';
import {ClientResponseError} from 'pocketbase';
import {notebooks,ownNotebook,HttpError,assert,text} from './store';
export async function renameNotebook(pb:PocketBase,id:string,input:Record<string,unknown>){
 await ownNotebook(pb,id);const name=text(input.name,100);
 try{await pb.collection('notebooks').update(id,{name});}catch(e){if(e instanceof ClientResponseError&&e.status===400)throw new HttpError(409,'Ya existe una libreta con ese nombre.');throw e;}
 return {notebooks:await notebooks(pb)};
}
export async function deleteNotebook(pb:PocketBase,id:string){
 await ownNotebook(pb,id);
 if((await notebooks(pb)).length<=1)throw new HttpError(409,'Conserva al menos una libreta.');
 const count=await pb.collection('notes').getList(1,1,{filter:pb.filter('notebook = {:id}',{id}),fields:'id'});
 if(count.totalItems)throw new HttpError(409,'La libreta contiene notas, incluidas las de la papelera. Muévelas o elimínalas antes de borrar la libreta.');
 try{await pb.collection('notebooks').delete(id);}catch(e){if(e instanceof ClientResponseError&&e.status===400)throw new HttpError(409,'No se puede eliminar una libreta con notas.');throw e;}
 return {notebooks:await notebooks(pb)};
}
export async function reorderNotebooks(pb:PocketBase,input:Record<string,unknown>){
 const ids=input.ids;assert(Array.isArray(ids)&&ids.every(id=>typeof id==='string')&&new Set(ids).size===ids.length,'Orden de libretas no válido');
 const books=await notebooks(pb);
 if(ids.length!==books.length||!books.every(b=>ids.includes(b.id)))throw new HttpError(409,'La lista de libretas cambió. Vuelve a abrir la gestión de libretas.');
 for(let position=0;position<ids.length;position++)if(books.find(b=>b.id===ids[position])?.position!==position)await pb.collection('notebooks').update(ids[position],{position});
 return {notebooks:await notebooks(pb)};
}
export async function moveNotes(pb:PocketBase,input:Record<string,unknown>){
 const notebook=text(input.notebook),items=input.notes;
 assert(Array.isArray(items)&&items.length>0&&items.length<=100,'Selecciona entre 1 y 100 notas.');
 assert(items.every(n=>n&&typeof n==='object'&&typeof n.id==='string'&&Number.isInteger(n.version)&&n.version>0)&&new Set(items.map(n=>n.id)).size===items.length,'Selección no válida');
 await ownNotebook(pb,notebook);
 // Validate the entire selection before moving any record, including ownership and versions.
 const rows=[];
 for(const item of items){const row=await pb.collection('notes').getOne(item.id,{fields:'id,notebook,version,deleted'});if(row.deleted)throw new HttpError(409,'Restaura las notas de la papelera antes de moverlas.');if(row.version!==item.version)throw new HttpError(409,'Una nota cambió en otra ventana. Actualiza la lista antes de moverla.');rows.push(row);}
 const moved:{id:string;notebook:string;version:number;updated:string}[]=[],failed:{id:string;error:string}[]=[];
 for(const row of rows){try{const updated=await pb.collection('notes').update(row.id,{notebook,version:row.version+1},{headers:{'X-Expected-Version':String(row.version)}});moved.push({id:updated.id,notebook:updated.notebook,version:updated.version,updated:updated.updated});}catch{failed.push({id:row.id,error:'No se pudo mover esta nota. Puede haber cambiado en otra ventana.'});}}
 return {moved,failed};
}
