import {afterEach,expect,it,vi} from 'vitest';
import {wavBlob} from '../src/lib/microphone';
import {MAX_DICTATION_BYTES,transcribeDictation,validateDictationWav} from '../src/lib/dictation';
async function wav(seconds=1){return Buffer.from(await wavBlob(new Float32Array(16000*seconds).fill(.25)).arrayBuffer());}
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
it('encodes signed PCM at 16 kHz and validates real sample duration and byte counts',async()=>{
 const bytes=await wav();expect(bytes.length).toBe(32044);expect(validateDictationWav(bytes)).toBe(1);expect(bytes.readInt16LE(44)).toBe(8192);
 const stereo=Buffer.from(bytes);stereo.writeUInt16LE(2,22);expect(()=>validateDictationWav(stereo)).toThrow('mono');
 const truncated=bytes.subarray(0,bytes.length-2);expect(()=>validateDictationWav(truncated)).toThrow('incompleta');
 expect(()=>validateDictationWav(Buffer.alloc(MAX_DICTATION_BYTES+1))).toThrow('60 segundos');
});
it('requests Spanish text only, handles empty speech and never treats transcripts as HTML',async()=>{
 vi.stubEnv('TINYASR_URL','http://tinyasr:8080');
 const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({text:'  Una nota <b>literal</b>.  '})));vi.stubGlobal('fetch',fetcher);
 expect((await transcribeDictation('alice',await wav(),new AbortController().signal)).text).toBe('Una nota <b>literal</b>.');
 const form=fetcher.mock.calls[0][1].body as FormData;expect(form.get('language')).toBe('es');expect(form.get('file')).toBeInstanceOf(Blob);
 fetcher.mockResolvedValue(new Response(JSON.stringify({text:'   '})));await expect(transcribeDictation('alice',await wav(),new AbortController().signal)).rejects.toMatchObject({status:422});
});
it('limits concurrent requests and releases capacity after a service failure',async()=>{
 vi.stubEnv('TINYASR_URL','http://tinyasr:8080');let finish!:(response:Response)=>void;
 vi.stubGlobal('fetch',vi.fn(()=>new Promise<Response>(resolve=>{finish=resolve;})));
 const bytes=await wav(),first=transcribeDictation('alice',bytes,new AbortController().signal);
 await expect(transcribeDictation('bob',bytes,new AbortController().signal)).rejects.toMatchObject({status:429});
 finish(new Response('unavailable',{status:503}));await expect(first).rejects.toMatchObject({status:503});
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({text:'Otra nota.'}))));
 expect((await transcribeDictation('bob',bytes,new AbortController().signal)).text).toBe('Otra nota.');
});
