// Do not display proxy HTML or generic connection errors for known HTTP failures.
function responseError(status:number){
 if(status===413)return 'El servidor ha rechazado el tamaño del archivo. Máximo 50 MB por ENEX y 20 MB por adjunto.';
 if(status===401)return 'Tu sesión ha caducado. Vuelve a iniciar sesión.';
 if(status===502||status===503)return 'El servidor no pudo completar la petición. Si estabas importando, vuelve a seleccionar el ENEX. Las notas ya completadas se conservan.';
 if(status===504||status===408)return 'El servidor tardó demasiado en responder. Si estabas importando, vuelve a seleccionar el ENEX; las notas ya completadas se conservan.';
 return `No se pudo completar la operación (HTTP ${status}).`;
}
export async function api<T>(url:string,options?:RequestInit):Promise<T>{
 let res:Response;
 try{res=await fetch(`/api/${url}`,options);}catch{throw new Error('No se pudo conectar con Notes. Comprueba tu conexión y vuelve a intentarlo.');}
 if(!res.ok){const data=await res.json().catch(()=>null);throw new Error(typeof data?.error==='string'?data.error:responseError(res.status));}
 try{return await res.json();}catch{throw new Error('El servidor devolvió una respuesta incompleta. Vuelve a intentarlo.');}
}
