'use client';
import {useEffect,useRef} from 'react';
import {Trash2,X} from 'lucide-react';
export default function ConfirmTrashDialog({title,disabled,onCancel,onConfirm}:{title:string;disabled:boolean;onCancel:()=>void;onConfirm:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),cancel=useRef<HTMLButtonElement>(null);
 useEffect(()=>{const element=dialog.current,previous=document.activeElement as HTMLElement|null;if(!element)return;element.showModal();cancel.current?.focus();return()=>{element.close();if(previous?.isConnected)previous.focus();};},[]);
 return <dialog ref={dialog} className="modal small trash-confirm" aria-labelledby="trash-confirm-title" aria-describedby="trash-confirm-description" onCancel={event=>{event.preventDefault();onCancel();}}><button className="close-modal" aria-label="Cancelar borrado" onClick={onCancel}><X size={20}/></button><Trash2 size={26} className="green"/><h2 id="trash-confirm-title">¿Mover esta nota a la papelera?</h2><p id="trash-confirm-description">Vas a mover <strong>{title||'Sin título'}</strong> a la papelera. Podrás restaurarla desde allí.</p><div className="trash-confirm-actions"><button ref={cancel} onClick={onCancel}>Cancelar</button><button className="primary-button" disabled={disabled} onClick={onConfirm}><Trash2 size={16}/>Mover a la papelera</button></div></dialog>;
}
