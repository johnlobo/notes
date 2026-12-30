'use client';
import {useEffect,useRef,useState} from 'react';
import {Mic,Square,LoaderCircle,X} from 'lucide-react';
import {startRecording,type Recording} from '@/lib/microphone';
import {api} from '@/lib/api-client';
type Phase='idle'|'requesting'|'recording'|'transcribing'|'review';
export default function DictationDialog({noteId,onClose,onInsert}:{noteId:string;onClose:()=>void;onInsert:(text:string)=>boolean}){
 const [phase,setPhase]=useState<Phase>('idle'),[seconds,setSeconds]=useState(0),[text,setText]=useState(''),[error,setError]=useState('');
 const state=useRef<Phase>('idle'),record=useRef<Recording|null>(null),audio=useRef<Blob|null>(null),recordAbort=useRef<AbortController|null>(null),requestAbort=useRef<AbortController|null>(null),alive=useRef(true),started=useRef(0),dialog=useRef<HTMLElement>(null);
 function change(next:Phase){state.current=next;if(alive.current)setPhase(next);}
 useEffect(()=>{alive.current=true;const previous=document.activeElement as HTMLElement|null;dialog.current?.querySelector<HTMLButtonElement>('button[data-start]')?.focus();const protect=(event:BeforeUnloadEvent)=>{if(audio.current||['recording','requesting','transcribing'].includes(state.current)){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',protect);return()=>{alive.current=false;recordAbort.current?.abort();record.current?.cancel();requestAbort.current?.abort();audio.current=null;window.removeEventListener('beforeunload',protect);previous?.focus();};},[]);
 async function transcribe(){
  if(!audio.current||state.current==='transcribing')return;requestAbort.current=new AbortController();change('transcribing');setError('');
  try{const result=await api<{text:string}>(`notes/${noteId}/dictation`,{method:'POST',headers:{'Content-Type':'audio/wav'},body:audio.current,signal:requestAbort.current.signal});if(alive.current){setText(result.text);change('review');}}
  catch(e){if(alive.current){setError((e as Error).message);change('review');}}
 }
 async function stop(){
  if(state.current!=='recording'||!record.current)return;change('transcribing');setError('');
  try{const blob=await record.current.stop();record.current=null;if(!alive.current)return;audio.current=blob;state.current='review';await transcribe();}
  catch(e){if(alive.current){setError((e as Error).message);change('idle');}}
 }
 const stopRef=useRef(stop);stopRef.current=stop;
 useEffect(()=>{if(phase!=='recording')return;const timer=setInterval(()=>{const elapsed=Math.min(60,Math.floor((performance.now()-started.current)/1000));setSeconds(elapsed);if(elapsed>=60)void stopRef.current();},200);return()=>clearInterval(timer);},[phase]);
 async function start(){
  if(!['idle','review'].includes(state.current))return;
  if(audio.current&&!confirm('¿Descartar la grabación anterior y grabar de nuevo?'))return;
  audio.current=null;setText('');setError('');setSeconds(0);change('requesting');recordAbort.current=new AbortController();
  try{const next=await startRecording(recordAbort.current.signal);if(!alive.current){next.cancel();return;}record.current=next;started.current=performance.now();change('recording');}
  catch(e){if(!alive.current)return;const name=(e as Error).name;setError(name==='NotAllowedError'?'No se ha permitido el micrófono. Actívalo en los permisos del navegador y vuelve a intentarlo.':name==='NotFoundError'?'No se ha encontrado un micrófono.':name==='NotReadableError'?'El micrófono está ocupado o no se puede abrir.':(e as Error).message||'No se pudo abrir el micrófono.');change('idle');}
 }
 function close(){if((audio.current||phase==='recording'||phase==='transcribing')&&!confirm('¿Descartar este dictado? Todavía no se ha insertado en la nota.'))return;onClose();}
 return <div className="modal-backdrop"><section ref={dialog} className="modal dictation-modal" role="dialog" aria-modal="true" aria-labelledby="dictation-title" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();close();}if(event.key==='Tab'){const elements=dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),textarea:not(:disabled),input:not(:disabled)');if(!elements?.length)return;const first=elements[0],last=elements[elements.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}}}><button className="close-modal" aria-label="Descartar dictado" onClick={close}><X size={20}/></button><Mic size={26} className="green"/><h2 id="dictation-title">Dictar en esta nota</h2><p>Español · Hasta un minuto. El audio se procesa en tu VPS y se elimina al terminar la transcripción. Revisa el texto antes de insertarlo.</p><div className="dictation-status" role="status">{phase==='requesting'?'Esperando permiso del micrófono…':phase==='recording'?`Grabando · ${seconds} / 60 s`:phase==='transcribing'?'Transcribiendo…':phase==='review'?'Revisa tu dictado':'Listo para grabar'}</div>{error&&<p role="alert" className="modal-error">{error}</p>}{phase==='recording'?<button className="primary-button" onClick={()=>void stop()}><Square size={16}/>Terminar y transcribir</button>:phase==='requesting'||phase==='transcribing'?<p><LoaderCircle className="spin" size={18}/></p>:<div className="dictation-buttons"><button data-start className="primary-button" onClick={()=>void start()}><Mic size={16}/>{audio.current?'Grabar de nuevo':'Iniciar grabación'}</button>{audio.current&&<button onClick={()=>void transcribe()}>Reintentar transcripción</button>}</div>}{phase==='review'&&<><label>Texto del dictado<textarea aria-label="Texto del dictado" value={text} maxLength={10000} rows={8} onChange={event=>setText(event.target.value)}/></label><div className="dictation-buttons"><button className="primary-button" disabled={!text.trim()} onClick={()=>{if(onInsert(text.trim()))onClose();else setError('La nota cambió. Copia el texto del dictado antes de cerrar y vuelve a insertarlo en la nota.');}}>Insertar en la nota</button><button onClick={close}>Descartar</button></div><p>Puedes corregir el texto. El audio permanece solo en esta ventana hasta que insertes o descartes el dictado.</p></>}</section></div>;
}
