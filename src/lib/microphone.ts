import {VoiceActivityDetector,type VoiceActivity} from './voice-activity';
export type Recording={stop:()=>Promise<Blob>;cancel:()=>void};
export function wavBlob(samples:Float32Array){
 const buffer=new ArrayBuffer(44+samples.length*2),view=new DataView(buffer);
 const write=(offset:number,text:string)=>{for(let i=0;i<text.length;i++)view.setUint8(offset+i,text.charCodeAt(i));};
 write(0,'RIFF');view.setUint32(4,buffer.byteLength-8,true);write(8,'WAVE');write(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);write(36,'data');view.setUint32(40,samples.length*2,true);
 for(let i=0;i<samples.length;i++)view.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);
 return new Blob([buffer],{type:'audio/wav'});
}
// Captures in an AudioWorklet; native OfflineAudioContext resampling preserves speech quality.
const worklet=`class Capture extends AudioWorkletProcessor{constructor(){super();this.out=[];this.port.onmessage=e=>{if(e.data==='flush'){if(this.out.length)this.port.postMessage({samples:new Float32Array(this.out)});this.out=[];this.port.postMessage({flushed:true});}};}process(inputs){const data=inputs[0]?.[0];if(data)for(const value of data){this.out.push(value);if(this.out.length>=4096){this.port.postMessage({samples:new Float32Array(this.out)});this.out=[];}}return true;}}registerProcessor('notes-capture',Capture);`;
export async function startRecording(signal:AbortSignal,onActivity?:(activity:VoiceActivity)=>void):Promise<Recording>{
 if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext)throw new Error('Este navegador no permite grabar audio. Usa una versión reciente de Safari o Chrome con HTTPS.');
 let context:AudioContext|undefined,stream:MediaStream|undefined,node:AudioWorkletNode|undefined,url:string|undefined,done=false;
 const detector=new VoiceActivityDetector();
 const chunks:Float32Array[]=[];let total=0,onFlushed:(()=>void)|undefined;
 const release=()=>{done=true;stream?.getTracks().forEach(track=>track.stop());if(node){node.port.onmessage=null;node.disconnect();}void context?.close().catch(()=>{});if(url)URL.revokeObjectURL(url);signal.removeEventListener('abort',release);};
 if(signal.aborted){release();throw new Error('Grabación cancelada.');}signal.addEventListener('abort',release,{once:true});
 try{
  try{context=new AudioContext({sampleRate:16000});}catch{context=new AudioContext();}
  const resumed=context.resume();void resumed.catch(()=>{});
  stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
  if(done||signal.aborted)throw new Error('Grabación cancelada.');await resumed;
  if(!context.audioWorklet)throw new Error('Este navegador no admite la captura de voz. Actualiza Safari o Chrome.');
  url=URL.createObjectURL(new Blob([worklet],{type:'application/javascript'}));await context.audioWorklet.addModule(url);if(done)throw new Error('Grabación cancelada.');
  node=new AudioWorkletNode(context,'notes-capture');node.port.onmessage=event=>{if(done)return;if(event.data.flushed){onFlushed?.();return;}const values=event.data.samples as Float32Array;if(values&&total<context!.sampleRate*60){const part=values.slice(0,context!.sampleRate*60-total);chunks.push(part);total+=part.length;onActivity?.(detector.update(part,context!.sampleRate));}};
  const source=context.createMediaStreamSource(stream),mute=context.createGain();mute.gain.value=0;source.connect(node);node.connect(mute);mute.connect(context.destination);
  return {cancel:release,async stop(){if(done)throw new Error('La grabación ya está cerrada.');await new Promise<void>(resolve=>{onFlushed=()=>{clearTimeout(timer);resolve();};const timer=setTimeout(resolve,300);node!.port.postMessage('flush');});release();const samples=new Float32Array(total);let offset=0;for(const chunk of chunks){samples.set(chunk,offset);offset+=chunk.length;}if(!total)throw new Error('El micrófono no ha proporcionado audio. Vuelve a grabar.');if(context!.sampleRate===16000)return wavBlob(samples);const offline=new OfflineAudioContext(1,Math.round(total*16000/context!.sampleRate),16000),buffer=offline.createBuffer(1,total,context!.sampleRate);buffer.copyToChannel(samples,0);const source=offline.createBufferSource();source.buffer=buffer;source.connect(offline.destination);source.start();const rendered=await offline.startRendering();return wavBlob(rendered.getChannelData(0));}};
 }catch(error){release();throw error;}
}
