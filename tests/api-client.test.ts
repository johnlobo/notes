import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api-client';
afterEach(()=>vi.unstubAllGlobals());
it.each([413,502,503,504])('explains non-JSON HTTP %i failures without showing proxy markup',async status=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('<html>proxy failure</html>',{status})));
 await expect(api('imports')).rejects.toThrow(status===413?'tamaño':status===504?'tardó demasiado':'servidor no pudo');
});
it('preserves application errors and distinguishes network failures',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({error:'Archivo XML no válido'}),{status:400})));
 await expect(api('imports')).rejects.toThrow('Archivo XML no válido');
 vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
 await expect(api('imports')).rejects.toThrow('No se pudo conectar con Notes');
});
