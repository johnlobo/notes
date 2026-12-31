'use client';
import {forwardRef,useEffect,useImperativeHandle,useRef,useState} from 'react';
import {Mic,Square,LoaderCircle,X} from 'lucide-react';
import {startRecording,type Recording} from '@/lib/microphone';
import {api} from '@/lib/api-client';
type Phase='idle'|'requesting'|'recording'|'transcribing'|'error';
export type DictationHandle={start:()=>void};
const DictationBar=forwardRef<DictationHandle,{noteId:string;onClose:()=>void;onInsert:(text:string)=>boolean}>(function DictationBar({noteId,onClose,onInsert},ref){
 const [phase,setPhase]=useState<Phase>('idle'),[seconds,setSeconds]=useState(0),[level,setLevel]=useState(0),[error,setError]=useState('');
 const state=useRef<Phase>('idle'),record=useRef<Recording|null>(null),audio=useRef<Blob|null>(null),recordAbort=useRef<AbortController|null>(null),requestAbort=useRef<AbortController|null>(null),alive=useRef(true),started=useRef(0);
 const callbacks=useRef({onClose,onInsert});callbacks.current={onClose,onInsert};
 function change(next:Phase){state.current=next;if(alive.current)setPhase(next);}
 function close(){recordAbort.current?.abort();record.current?.cancel();record.current=null;requestAbort.current?.abort();audio.current=null;change('idle');setLevel(0);callbacks.current.onClose();}
 useEffect(()=>{alive.current=true;const protect=(event:BeforeUnloadEvent)=>{if(state.current!=='idle'){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',protect);return()=>{alive.current=false;recordAbort.current?.abort();record.current?.cancel();requestAbort.current?.abort();audio.current=null;window.removeEventListener('beforeunload',protect);};},[]);
 async function transcribe(){
  if(!audio.current||state.current==='transcribing')return;const controller=new AbortController();requestAbort.current=controller;change('transcribing');setError('');
  try{const result=await api<{text:string}>(`notes/${noteId}/dictation`,{method:'POST',headers:{'Content-Type':'audio/wav'},body:audio.current,signal:controller.signal});if(!alive.current||controller.signal.aborted)return;if(!callbacks.current.onInsert(result.text))throw new Error('La nota cambió. No se ha insertado el dictado; puedes reintentarlo o descartarlo.');close();}
  catch(e){if(alive.current&&!controller.signal.aborted){setError((e as Error).message);change('error');}}
 }
 async function stop(empty=false){
  if(state.current!=='recording'||!record.current)return;
  if(empty){record.current.cancel();record.current=null;setLevel(0);setError('No se ha detectado voz. Puedes volver a dictar.');change('error');return;}
  const recording=record.current,controller=recordAbort.current;change('transcribing');setLevel(0);setError('');
  try{const blob=await recording.stop();if(!alive.current||controller?.signal.aborted)return;record.current=null;audio.current=blob;state.current='error';await transcribe();}
  catch(e){if(alive.current&&!controller?.signal.aborted){setError((e as Error).message);change('error');}}
 }
 const stopRef=useRef(stop);stopRef.current=stop;
 useEffect(()=>{if(phase!=='recording')return;const timer=setInterval(()=>{const elapsed=Math.min(60,Math.floor((performance.now()-started.current)/1000));setSeconds(elapsed);if(elapsed>=60)void stopRef.current();},200);return()=>clearInterval(timer);},[phase]);
 async function start(){
  if(state.current!=='idle'&&state.current!=='error')return;
  // Called directly from the toolbar click so Safari can resume AudioContext in the user gesture.
  audio.current=null;setError('');setSeconds(0);setLevel(0);change('requesting');const controller=new AbortController();recordAbort.current=controller;
  try{const next=await startRecording(controller.signal,activity=>{if(state.current!=='recording'||controller.signal.aborted)return;setLevel(activity.level);if(activity.stop)void stopRef.current(activity.stop==='empty');});if(!alive.current||controller.signal.aborted){next.cancel();return;}record.current=next;started.current=performance.now();change('recording');}
  catch(e){if(!alive.current||controller.signal.aborted)return;const name=(e as Error).name;setError(name==='NotAllowedError'?'No se ha permitido el micrófono. Actívalo en los permisos del navegador y vuelve a intentarlo.':name==='NotFoundError'?'No se ha encontrado un micrófono.':name==='NotReadableError'?'El micrófono está ocupado o no se puede abrir.':(e as Error).message||'No se pudo abrir el micrófono.');change('error');}
 }
 useImperativeHandle(ref,()=>({start:()=>{void start();}}));
 if(phase==='idle')return null;
 return <section className="dictation-bar" aria-label="Dictado de nota"><div className="dictation-live"><Mic size={18}/><span role="status">{phase==='requesting'?'Esperando permiso del micrófono…':phase==='recording'?`Escuchando · ${seconds} / 60 s`:phase==='transcribing'?'Transcribiendo e insertando…':'Dictado detenido'}</span>{phase==='recording'&&<><meter aria-label="Nivel del micrófono" min="0" max="1" value={level}/><span className="dictation-hint">Se detiene tras 2 s de silencio</span></>}{phase==='transcribing'&&<LoaderCircle className="spin" size={18}/>}</div>{error&&<p role="alert">{error}</p>}<div className="dictation-actions">{phase==='recording'&&<button className="primary-button" onClick={()=>void stop()}><Square size={14}/>Detener dictado</button>}{phase==='error'&&(audio.current?<button onClick={()=>void transcribe()}>Reintentar transcripción</button>:<button onClick={()=>void start()}>Volver a dictar</button>)}<button aria-label="Cancelar dictado" onClick={close}><X size={15}/>Cancelar</button></div></section>;
});export default DictationBar;
