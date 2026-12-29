import { expect, it } from 'vitest';
import { attachmentPath, offlineContent, escapeHtml } from '../src/lib/exports';
it('rewrites protected references to local files while preserving formatting and image size',()=>{
 const html=offlineContent('<p><s>X</s><a href="/api/attachments/abc123">File</a></p><img src="/api/attachments/abc123" width="320" height="160" onerror="alert(1)"><table><tr><td>Cell</td></tr></table>',new Map([['abc123','adjuntos/abc123-file.png']]));
 expect(html).toContain('src="adjuntos/abc123-file.png"');expect(html).toContain('href="adjuntos/abc123-file.png"');expect(html).toContain('width="320"');expect(html).toContain('<s>X</s>');expect(html).toContain('<table>');expect(html).not.toContain('onerror');expect(html).not.toContain('/api/');
});
it('does not silently drop missing attachments or trust file names as archive paths',()=>{
 expect(()=>offlineContent('<img src="/api/attachments/missing">',new Map())).toThrow('sin adjunto');
 const path=attachmentPath('abc123','../../<script>hola</script>.pdf');expect(path).toMatch(/^adjuntos\/abc123-[a-zA-Z0-9._-]+$/);expect(path.split('/')).toHaveLength(2);expect(escapeHtml('<b>"&')).toBe('&lt;b&gt;&quot;&amp;');
});
