import Image from '@tiptap/extension-image';
import { NodeSelection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';

// Keep the image itself selectable while giving it an independent pointer handle.
export const ResizableImage=Image.extend({
 addNodeView(){return ({node,editor,getPos})=>{
  let current=node,cleanup:(()=>void)|undefined;
  const dom=document.createElement('div'),image=document.createElement('img'),handle=document.createElement('button');
  dom.className='note-image-node';dom.contentEditable='false';image.draggable=false;
  handle.type='button';handle.className='image-resize-handle';handle.setAttribute('aria-label','Redimensionar imagen');handle.title='Arrastra para cambiar el tamaño';handle.tabIndex=-1;
  dom.append(image,handle);
  function sync(){
   image.src=current.attrs.src;image.alt=current.attrs.alt||'';
   if(current.attrs.title)image.title=current.attrs.title;else image.removeAttribute('title');
   for(const attr of ['width','height']){const value=Number(current.attrs[attr]);if(Number.isInteger(value)&&value>0&&value<=2000)image.setAttribute(attr,String(value));else image.removeAttribute(attr);}
  }
  sync();
  handle.addEventListener('pointerdown',event=>{
   if(!editor.isEditable||event.button!==0)return;
   event.preventDefault();event.stopPropagation();cleanup?.();
   const pos=getPos();if(pos===undefined)return;
   editor.view.dispatch(closeHistory(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc,pos))));
   const rect=image.getBoundingClientRect(),startX=event.clientX,ratio=rect.width/rect.height||1;
   const max=Math.min(2000,Math.max(32,editor.view.dom.clientWidth));let width=rect.width,height=rect.height;
   const move=(e:PointerEvent)=>{if(e.pointerId!==event.pointerId)return;width=Math.round(Math.max(32,Math.min(max,rect.width+e.clientX-startX)));height=Math.round(width/ratio);image.setAttribute('width',String(width));image.setAttribute('height',String(height));};
   const finish=(e:PointerEvent)=>{if(e.pointerId!==event.pointerId)return;cleanup?.();if(e.type==='pointercancel'||!editor.isEditable){sync();return;}const position=getPos();if(position===undefined)return;const found=editor.state.doc.nodeAt(position);if(found?.type.name!=='image'||found.attrs.src!==current.attrs.src)return;editor.view.dispatch(closeHistory(editor.state.tr.setNodeMarkup(position,undefined,{...found.attrs,width,height})));editor.view.focus();};
   document.addEventListener('pointermove',move);document.addEventListener('pointerup',finish);document.addEventListener('pointercancel',finish);
   cleanup=()=>{document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',finish);document.removeEventListener('pointercancel',finish);cleanup=undefined;};
  });
  return {dom,update(next){if(next.type!==current.type)return false;current=next;sync();return true;},selectNode(){dom.classList.add('ProseMirror-selectednode');image.classList.add('ProseMirror-selectednode');},deselectNode(){dom.classList.remove('ProseMirror-selectednode');image.classList.remove('ProseMirror-selectednode');},stopEvent(event){return handle.contains(event.target as globalThis.Node);},ignoreMutation(){return true;},destroy(){cleanup?.();}};
 };},
});
