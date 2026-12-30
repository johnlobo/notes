import {HttpError,assert} from './errors';
export const MAX_DICTATION_SECONDS=60;
export const MAX_DICTATION_BYTES=44+16000*2*MAX_DICTATION_SECONDS;
export function validateDictationWav(bytes:Buffer){
 assert(bytes.length>44&&bytes.length<=MAX_DICTATION_BYTES,'La grabación debe durar entre un instante y 60 segundos.');
 assert(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WAVE'&&bytes.toString('ascii',12,16)==='fmt '&&bytes.readUInt32LE(16)===16&&bytes.toString('ascii',36,40)==='data','La grabación no tiene el formato WAV esperado.');
 assert(bytes.readUInt16LE(20)===1&&bytes.readUInt16LE(22)===1&&bytes.readUInt32LE(24)===16000&&bytes.readUInt32LE(28)===32000&&bytes.readUInt16LE(32)===2&&bytes.readUInt16LE(34)===16,'Usa audio PCM mono de 16 kHz y 16 bits.');
 assert(bytes.readUInt32LE(4)===bytes.length-8&&bytes.readUInt32LE(40)===bytes.length-44&&(bytes.length-44)%2===0,'La grabación está incompleta. Vuelve a grabarla.');
 return (bytes.length-44)/32000;
}
const active=new Set<string>();
export async function transcribeDictation(owner:string,bytes:Buffer,signal:AbortSignal){
 const seconds=validateDictationWav(bytes),url=process.env.TINYASR_URL?.replace(/\/+$/,'');
 if(!url)throw new HttpError(503,'El dictado no está disponible en este servidor.');
 if(active.has(owner)||active.size>=1)throw new HttpError(429,'El servicio de dictado está ocupado. Espera un momento y pulsa Reintentar.');
 active.add(owner);
 try{
  const form=new FormData();form.append('file',new Blob([new Uint8Array(bytes)],{type:'audio/wav'}),'dictado.wav');form.append('model','tinyasr');form.append('language','es');form.append('response_format','json');
  const response=await fetch(url+'/v1/audio/transcriptions',{method:'POST',body:form,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(45_000)])});
  if(!response.ok)throw new HttpError(response.status===429?429:503,'TinyASR no pudo transcribir el audio. Puedes reintentarlo sin volver a grabar.');
  const reader=response.body?.getReader();if(!reader)throw new HttpError(502,'La respuesta de voz está incompleta. Reinténtalo.');
  let length=0;const chunks:Uint8Array[]=[];
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>128*1024){await reader.cancel();throw new HttpError(502,'La respuesta de voz es demasiado grande.');}chunks.push(value);}
  let data;try{data=JSON.parse(Buffer.concat(chunks).toString());}catch{throw new HttpError(502,'TinyASR devolvió una respuesta no válida. Puedes reintentarlo.');}
  if(typeof data.text!=='string'||data.text.trim().length>10000)throw new HttpError(502,'La transcripción no tiene el formato esperado.');
  const text=data.text.trim();if(!text)throw new HttpError(422,'No se ha detectado voz. Puedes reintentar o hacer otra grabación.');
  return {text,language:'es',seconds};
 }catch(e){if(e instanceof HttpError)throw e;throw new HttpError(503,'No se pudo completar la transcripción. El audio sigue en el navegador para reintentar.');}
 finally{active.delete(owner);}
}
