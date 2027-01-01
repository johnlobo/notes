import {expect,it} from 'vitest';
import {bookmarklet,captureContent,captureDraft,captureFromHash} from '../src/lib/capture';
import {LoginStore} from '../src/lib/login';
it('round-trips Unicode capture metadata and selection without trusting markup',()=>{
 const value={version:1,title:'Ideas & café',url:'https://example.test/a?x=1&y=2',selection:'<script>alert(1)</script>\n<b>literal</b>',comment:'Mi idea <img src=x>'};
 const draft=captureFromHash('#'+encodeURIComponent(JSON.stringify(value))),html=captureContent(draft);
 expect(draft.title).toBe(value.title);expect(html).toContain('&lt;script&gt;');expect(html).toContain('&lt;img');expect(html).not.toContain('<script>');expect(html).toContain('<blockquote>');expect(html).toContain('x=1&amp;y=2');
});
it('rejects malformed, oversized and executable source URLs',()=>{
 for(const url of ['javascript:alert(1)','data:text/html,test','file:///etc/passwd','https://user:password@example.test'])expect(()=>captureDraft({url})).toThrow();
 expect(()=>captureDraft({selection:'x'.repeat(20001)})).toThrow();expect(()=>captureDraft({title:123})).toThrow();expect(()=>captureFromHash('#bad%')).toThrow();expect(()=>captureFromHash('#'+encodeURIComponent('{"version":99}'))).toThrow();
 expect(captureContent(captureDraft({}))).toBe('<p></p>');
});
it('builds a self-contained bookmarklet tied to the app origin with a private fragment',()=>{
 const code=bookmarklet('https://notes.example.test/ignored');expect(code.startsWith('javascript:void(')).toBe(true);expect(code).toContain('https://notes.example.test/capture#');expect(code).toContain('noopener,noreferrer');expect(code).not.toContain('fetch(');expect(code).not.toContain('cookie');
});
it('allows only fixed login return destinations',()=>{
 const store=new LoginStore();for(const [requested,expected]of [['/capture','/capture'],['https://evil.test','/admin'],['//evil.test','/admin'],['/admin','/admin']]){const pending=store.create('verifier','https://notes.test/auth/callback',requested);expect(store.consume(pending.id,pending.state)?.returnTo).toBe(expected);}
});
