// Local energy detection only; audio and levels never leave the browser here.
export type VoiceActivity={level:number;speaking:boolean;stop?:'silence'|'empty'|'limit'};
export class VoiceActivityDetector{
 private elapsed=0;private voiced=0;private lastVoice=0;private heard=false;
 update(samples:Float32Array,sampleRate:number):VoiceActivity{
  const duration=samples.length/sampleRate;this.elapsed+=duration;
  let energy=0;for(const sample of samples)energy+=sample*sample;
  const rms=Math.sqrt(energy/Math.max(1,samples.length)),speaking=rms>=.012;
  if(speaking){this.voiced+=duration;this.lastVoice=this.elapsed;if(this.voiced>=.12)this.heard=true;}
  else if(!this.heard)this.voiced=0;
  const stop=this.elapsed>=60?'limit':this.heard&&this.elapsed-this.lastVoice>=2?'silence':!this.heard&&this.elapsed>=8?'empty':undefined;
  return {level:Math.min(1,rms*8),speaking,stop};
 }
}
