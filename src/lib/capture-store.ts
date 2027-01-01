import type PocketBase from 'pocketbase';
import {captureDraft,captureContent} from './capture';
import {ownNotebook,unpack,text,HttpError} from './store';
import {cleanHtml,plainText} from './html';
export async function createCapture(pb:PocketBase,input:Record<string,unknown>){
 let draft;try{draft=captureDraft(input);}catch(e){throw new HttpError(400,(e as Error).message);}
 const notebook=text(input.notebook);await ownNotebook(pb,notebook);
 const content=cleanHtml(captureContent(draft));
 return unpack(await pb.collection('notes').create({owner:pb.authStore.record!.id,notebook,title:draft.title.trim()||'Sin título',content,text:plainText(content),tags:[],version:1}));
}
