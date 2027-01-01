// Local integration fixture only: never starts a real OAuth login or uses production tokens.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
(async()=>{
 const origin=process.env.CN_TEST_ORIGIN;
 if(!origin||new URL(origin).hostname!=='127.0.0.1')throw new Error('Loopback test origin required');
 const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try{
  const anon=await browser.newPage();await anon.goto(origin+'/admin');await anon.getByRole('link',{name:'Entrar con LoboBase'}).waitFor();
  const popupEvents=[];anon.on('popup',()=>popupEvents.push(true));
  await anon.getByRole('link',{name:'Entrar con LoboBase'}).click();
  try{await anon.getByRole('heading',{name:'Todas las notas',exact:true}).waitFor();}catch{throw Error('Same-tab test login failed at '+new URL(anon.url()).pathname+': '+(await anon.locator('.login-error').allTextContents()).join(' '));}
  assert.equal(popupEvents.length,0,'Login must stay in the same tab');
  assert.equal((await anon.request.get(origin+'/api/session')).status(),200);
  await anon.close();
  const context=await browser.newContext({viewport:{width:1440,height:1000},permissions:['microphone']});
  const [name,value]=process.env.CN_TEST_COOKIE.split('=');
  await context.addCookies([{name,value,url:origin,httpOnly:true,sameSite:'Lax'}]);
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/admin');await page.getByRole('heading',{name:'Todas las notas',exact:true}).waitFor();
  await page.locator('.note-card').filter({hasText:'Desde la web'}).click();
  await page.getByLabel('Título de la nota').fill('Edición desde el navegador');
  await page.getByLabel('Contenido de la nota').fill('Una idea guardada desde el editor.');
  await page.waitForFunction(async(id)=>{const r=await fetch('/api/notes/'+id);if(!r.ok)return false;const n=await r.json();return n.title==='Edición desde el navegador'&&n.content.includes('Una idea guardada');},process.env.CN_TEST_NOTE);
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).waitFor();
  await page.screenshot({path:'/tmp/notes-desktop.png',fullPage:true});
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();
  await page.getByLabel('Contenido de la nota').waitFor();assert((await page.getByLabel('Contenido de la nota').innerText()).includes('Una idea guardada'));
  // Install and run the actual bookmarklet from an unrelated page, then save an authenticated capture.
  await page.getByRole('button',{name:'Configurar notas rápidas',exact:true}).click();const install=page.getByRole('dialog',{name:'Notas rápidas desde el navegador',exact:true});await install.waitFor();
  const clipCode=await install.locator('a.bookmarklet-link').getAttribute('href');assert(clipCode.startsWith('javascript:'));await install.getByRole('button',{name:'Cerrar notas rápidas',exact:true}).click();
  const source=await context.newPage();await source.route('https://capture-fixture.invalid/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8"><title>Una captura &amp; café</title><h1>Página original</h1><p id="chosen">Selección &lt;b&gt;literal&lt;/b&gt;.</p><a id="clip">Guardar en Notes</a>'}));await source.goto('https://capture-fixture.invalid/article');
  await source.evaluate(code=>{document.querySelector('#clip').setAttribute('href',code);document.querySelector('#clip').addEventListener('mousedown',event=>event.preventDefault());const range=document.createRange();range.selectNodeContents(document.querySelector('#chosen'));getSelection().removeAllRanges();getSelection().addRange(range);},clipCode);
  const captureEvent=context.waitForEvent('page');await source.locator('#clip').click();const capture=await captureEvent;await capture.getByRole('heading',{name:'Nota rápida',exact:true}).waitFor();
  assert.equal(await capture.getByLabel('Título de la captura').inputValue(),'Una captura & café');assert.equal(await capture.getByLabel('Texto seleccionado').inputValue(),'Selección <b>literal</b>.');assert.equal(await capture.getByLabel('Enlace de origen').inputValue(),'https://capture-fixture.invalid/article');assert.equal(await capture.evaluate(()=>location.hash),'');assert.equal(await capture.evaluate(()=>window.opener),null);
  await capture.getByLabel('Comentario de la captura').fill('Mi comentario <img src=x onerror=alert(1)>');const captureBook=await capture.getByLabel('Libreta de la captura').inputValue();await capture.screenshot({path:'.git/quick-capture.png',fullPage:true});
  assert.equal((await(await page.request.get(origin+'/api/notes?q=Una%20captura')).json()).length,0);
  await capture.route('**/api/captures',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Fallo temporal de captura (prueba)'})}));await capture.getByRole('button',{name:'Guardar nota rápida',exact:true}).click();await capture.getByRole('alert').filter({hasText:'Fallo temporal'}).waitFor();assert((await capture.getByLabel('Comentario de la captura').inputValue()).includes('Mi comentario'));
  await capture.unroute('**/api/captures');await capture.getByRole('button',{name:'Guardar nota rápida',exact:true}).click();await capture.getByRole('heading',{name:'Nota guardada',exact:true}).waitFor();assert.equal(await capture.evaluate(()=>sessionStorage.getItem('notes.quick-capture.v1')),null);
  const clips=await(await page.request.get(origin+'/api/notes?q=Una%20captura')).json();assert.equal(clips.length,1);const clip=await(await page.request.get(origin+'/api/notes/'+clips[0].id)).json();assert.equal(clip.notebook,captureBook);assert(clip.content.includes('&lt;b&gt;literal&lt;/b&gt;'));assert(!clip.content.includes('<img'));assert(clip.content.includes('https://capture-fixture.invalid/article'));
  await capture.getByRole('link',{name:'Ver nota',exact:true}).click();await capture.waitForFunction(()=>document.querySelector('[aria-label="Título de la nota"]')?.value==='Una captura & café');assert((await capture.getByLabel('Contenido de la nota').innerText()).includes('Mi comentario <img'));
  assert.equal(await source.title(),'Una captura & café');await source.close();await capture.close();
  // OAuth returns to capture in the same tab, preserving its pending fragment payload.
  const loggedOut=await browser.newContext(),loginCapture=await loggedOut.newPage();await loginCapture.goto(origin+'/capture#'+encodeURIComponent(JSON.stringify({version:1,title:'Captura tras login',url:'https://example.test/login',selection:'Conservar esta selección'})));await loginCapture.getByRole('link',{name:'Entrar con LoboBase',exact:true}).click();await loginCapture.getByRole('heading',{name:'Nota rápida',exact:true}).waitFor();assert.equal(new URL(loginCapture.url()).pathname,'/capture');assert.equal(await loginCapture.getByLabel('Título de la captura').inputValue(),'Captura tras login');assert.equal(await loginCapture.getByLabel('Texto seleccionado').inputValue(),'Conservar esta selección');await loggedOut.close();
  console.log('PASS: actual cross-origin bookmarklet, private fragment, no opener, editable capture, explicit save, retry, literal text, notebook choice, single creation, deep link and OAuth capture resume');
  // Native mic capture with fake device; automatic cursor insertion and local silence detection.
  const voiceContent=page.getByLabel('Contenido de la nota'),voiceBefore=await voiceContent.innerHTML();
  await voiceContent.evaluate(element=>{element.focus();const range=document.createRange();range.setStart(element.querySelector('p').firstChild,8);range.collapse(true);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);document.dispatchEvent(new Event('selectionchange'));});
  await page.evaluate(()=>Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:()=>Promise.reject(new DOMException('Denied','NotAllowedError'))}));
  await page.getByRole('button',{name:'Dictar nota',exact:true}).click();await page.locator('.dictation-bar [role=alert]').filter({hasText:'No se ha permitido el micrófono'}).waitFor();assert.equal(await page.getByRole('dialog').count(),0);await page.evaluate(()=>delete navigator.mediaDevices.getUserMedia);
  await page.route('**/api/notes/*/dictation',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Servicio de voz no disponible (prueba)'})}));
  await page.getByRole('button',{name:'Volver a dictar',exact:true}).click();await page.locator('.dictation-bar [role=status]').filter({hasText:'Escuchando'}).waitFor();await page.getByRole('meter',{name:'Nivel del micrófono'}).waitFor();await page.screenshot({path:'/tmp/notes-dictation-inline.png',fullPage:true});await page.waitForTimeout(1100);await page.getByRole('button',{name:'Detener dictado',exact:true}).click();await page.locator('.dictation-bar [role=alert]').filter({hasText:'Servicio de voz no disponible'}).waitFor();assert.equal(await voiceContent.innerHTML(),voiceBefore);
  await page.unroute('**/api/notes/*/dictation');await page.getByRole('button',{name:'Reintentar transcripción',exact:true}).click();await page.locator('.dictation-bar').waitFor({state:'hidden'});
  assert((await voiceContent.innerText()).includes('Una ideaDictado de prueba. <b>Texto literal</b>. guardada'));assert.equal(await page.locator('.note-content b').count(),0);
  await page.getByRole('button',{name:'Deshacer',exact:true}).click();assert.equal(await voiceContent.innerHTML(),voiceBefore);await page.getByRole('button',{name:'Rehacer',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();await page.waitForFunction(()=>document.querySelector('.note-content')?.textContent.includes('Dictado de prueba. <b>Texto literal</b>.'));
  const beforeCancel=await voiceContent.innerHTML();await page.getByRole('button',{name:'Dictar nota',exact:true}).click();await page.locator('.dictation-bar [role=status]').filter({hasText:'Escuchando'}).waitFor();await page.getByRole('button',{name:'Cancelar dictado',exact:true}).click();await page.locator('.dictation-bar').waitFor({state:'hidden'});assert.equal(await voiceContent.innerHTML(),beforeCancel);
  // Cancel while stop/flush is pending, then restart immediately: the old audio must not escape.
  let raceRequests=0;await page.route('**/api/notes/*/dictation',route=>{raceRequests++;return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({text:'Dictado nuevo.'})});});
  await page.getByRole('button',{name:'Dictar nota',exact:true}).click();await page.locator('.dictation-bar [role=status]').filter({hasText:'Escuchando'}).waitFor();await page.waitForTimeout(600);
  await page.evaluate(()=>{document.querySelector('.dictation-bar .primary-button').click();document.querySelector('[aria-label="Cancelar dictado"]').click();});await page.getByRole('button',{name:'Dictar nota',exact:true}).click();
  await page.locator('.dictation-bar [role=status]').filter({hasText:'Escuchando'}).waitFor();await page.waitForTimeout(900);assert.equal(raceRequests,0);assert.equal(await voiceContent.innerHTML(),beforeCancel);
  await page.getByRole('button',{name:'Detener dictado',exact:true}).click();await page.locator('.dictation-bar').waitFor({state:'hidden'});assert.equal(raceRequests,1);assert((await voiceContent.innerText()).includes('Dictado nuevo.'));await page.unroute('**/api/notes/*/dictation');
  const beforeAuto=await voiceContent.innerHTML();
  // Feed actual Web Audio speech energy followed by silence through getUserMedia and AudioWorklet.
  await page.evaluate(()=>{Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{const ctx=new AudioContext(),oscillator=ctx.createOscillator(),gain=ctx.createGain(),destination=ctx.createMediaStreamDestination();oscillator.connect(gain);gain.connect(destination);gain.gain.setValueAtTime(.15,ctx.currentTime);gain.gain.setValueAtTime(0,ctx.currentTime+1.5);oscillator.start();await ctx.resume();window.__voiceContext=ctx;window.__voiceStream=destination.stream;return destination.stream;}});});
  await page.getByRole('button',{name:'Dictar nota',exact:true}).click();await page.locator('.dictation-bar [role=status]').filter({hasText:'Escuchando'}).waitFor();await page.waitForFunction(()=>document.querySelector('meter[aria-label="Nivel del micrófono"]')?.value>0);
  await page.locator('.dictation-bar').waitFor({state:'hidden'});assert.notEqual(await voiceContent.innerHTML(),beforeAuto);assert(await page.evaluate(()=>window.__voiceStream.getTracks().every(track=>track.readyState==='ended')));await page.evaluate(async()=>{await window.__voiceContext.close();delete navigator.mediaDevices.getUserMedia;});
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  // Silence alone cancels locally without requesting ASR or changing the note.
  const beforeSilence=await voiceContent.innerHTML();let silenceRequests=0;await page.route('**/api/notes/*/dictation',route=>{silenceRequests++;return route.abort();});
  await page.evaluate(()=>Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{const ctx=new AudioContext(),destination=ctx.createMediaStreamDestination();await ctx.resume();window.__voiceContext=ctx;window.__voiceStream=destination.stream;return destination.stream;}}));
  await page.getByRole('button',{name:'Dictar nota',exact:true}).click();await page.locator('.dictation-bar [role=alert]').filter({hasText:'No se ha detectado voz'}).waitFor();assert.equal(silenceRequests,0);assert.equal(await voiceContent.innerHTML(),beforeSilence);assert(await page.evaluate(()=>window.__voiceStream.getTracks().every(track=>track.readyState==='ended')));await page.getByRole('button',{name:'Cancelar dictado',exact:true}).click();await page.evaluate(async()=>{await window.__voiceContext.close();delete navigator.mediaDevices.getUserMedia;});await page.unroute('**/api/notes/*/dictation');
  console.log('PASS: inline dictation, microphone denial, manual stop, retry, automatic cursor insertion, literal text, undo/redo, persistence, cancel/restart race, speech/silence stop, silent timeout and track cleanup');
  // Native Ctrl+V uploads the clipboard image at the cursor and survives reload.
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  const content=page.getByLabel('Contenido de la nota');
  await content.fill('AntesDespués');
  await page.waitForFunction(async id=>(await (await fetch('/api/notes/'+id)).json()).content.includes('AntesDespués'),process.env.CN_TEST_NOTE);
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.evaluate(async()=>{
   const canvas=document.createElement('canvas');canvas.width=4;canvas.height=4;canvas.getContext('2d').fillRect(0,0,4,4);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
  });
  await content.evaluate(element=>{
   element.focus();const range=document.createRange();range.setStart(element.querySelector('p').firstChild,5);range.collapse(true);
   const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);document.dispatchEvent(new Event('selectionchange'));
  });
  await page.waitForFunction(()=>window.getSelection()?.anchorOffset===5);
  await page.keyboard.press('Control+V');
  await page.locator('.note-content img').waitFor();
  await page.waitForFunction(async id=>(await (await fetch('/api/notes/'+id)).json()).content.includes('<img'),process.env.CN_TEST_NOTE);
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  let pasted=await (await page.request.get(origin+'/api/notes/'+process.env.CN_TEST_NOTE)).json();
  assert(pasted.content.indexOf('Antes')<pasted.content.indexOf('<img')&&pasted.content.indexOf('<img')<pasted.content.indexOf('Después'),'Paste lost its cursor position: '+pasted.content);
  assert(!pasted.content.includes('data:image/'),'Images must use private attachments');
  const src=await page.locator('.note-content img').getAttribute('src');assert(src.startsWith('/api/attachments/'));
  const anonymous=await browser.newContext();assert.equal((await anonymous.request.get(origin+src)).status(),401);await anonymous.close();
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();
  await page.locator('.note-content img').waitFor();
  await page.waitForFunction(()=>document.querySelector('.note-content img')?.naturalWidth>0);
  // Ordinary text still pastes normally, alongside existing image nodes.
  await page.getByLabel('Contenido de la nota').focus();await page.keyboard.press('Control+End');
  await page.evaluate(()=>navigator.clipboard.writeText(' texto pegado'));
  await page.keyboard.press('Control+V');
  await page.waitForFunction(()=>document.querySelector('.note-content')?.textContent.includes('texto pegado'));
  // A clipboard can contain multiple files plus an HTML image preview: insert each file only once.
  await page.getByLabel('Contenido de la nota').evaluate(async element=>{
   const canvas=document.createElement('canvas');canvas.width=3;canvas.height=3;canvas.getContext('2d').fillRect(0,0,3,3);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   const transfer=new DataTransfer();transfer.items.add(new File([blob],'primera.png',{type:'image/png'}));transfer.items.add(new File([blob],'segunda.png',{type:'image/png'}));
   transfer.setData('text/html','<img src="data:image/png;base64,preview">');
   element.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
  });
  await page.waitForFunction(()=>document.querySelectorAll('.note-content img').length===3);
  await page.waitForFunction(async id=>((await (await fetch('/api/notes/'+id)).json()).content.match(/<img/g)||[]).length===3,process.env.CN_TEST_NOTE);
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  // A failed upload must leave the note intact, without broken images or data URLs.
  await page.route('**/api/notes/*/attachments',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Subida de imagen no disponible (prueba)'})}));
  await page.getByLabel('Contenido de la nota').evaluate(async element=>{
   const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   const transfer=new DataTransfer();transfer.items.add(new File([blob],'error.png',{type:'image/png'}));
   element.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
  });
  await page.getByRole('alert').filter({hasText:'Subida de imagen no disponible'}).waitFor();
  assert.equal(await page.locator('.note-content img').count(),3);
  await page.unroute('**/api/notes/*/attachments');await page.getByRole('button',{name:'Cerrar aviso'}).click();
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.note-content img').length===3);
  pasted=await (await page.request.get(origin+'/api/notes/'+process.env.CN_TEST_NOTE)).json();
  assert(!pasted.content.includes('data:image/'));assert(pasted.content.includes('texto pegado'));
  assert.equal(pasted.attachments.filter(a=>a.mime==='image/png').length,3);
  // Click selection, native clipboard actions, toolbar actions, undo and save/reload.
  async function imageCount(count){
   await page.waitForFunction(count=>document.querySelectorAll('.note-content img').length===count,count);
   await page.waitForFunction(async({id,count})=>((await(await fetch('/api/notes/'+id)).json()).content.match(/<img/g)||[]).length===count,{id:process.env.CN_TEST_NOTE,count});
   await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  }
  async function imageClipboardReady(){
   await page.waitForFunction(async()=>{for(const item of await navigator.clipboard.read())if(item.types.includes('text/html')&&(await(await item.getType('text/html')).text()).includes('/api/attachments/'))return true;return false;});
   await page.getByRole('button',{name:'Copiar imagen',exact:true}).waitFor();
  }
  async function endOfNote(){
   await page.getByLabel('Contenido de la nota').evaluate(element=>{element.focus();const range=document.createRange();range.selectNodeContents(element);range.collapse(false);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);document.dispatchEvent(new Event('selectionchange'));});
  }
  await page.locator('.note-content img').first().click();
  await page.locator('.note-content img.ProseMirror-selectednode').waitFor();
  await page.getByRole('toolbar',{name:'Acciones de imagen'}).waitFor();
  await page.keyboard.press('Control+C');await imageClipboardReady();
  await endOfNote();await page.keyboard.press('Control+V');await imageCount(4);
  await page.locator('.note-content img').first().click();await page.keyboard.press('Control+X');await imageCount(3);
  assert(await page.getByLabel('Contenido de la nota').evaluate(e=>e===document.activeElement||e.contains(document.activeElement)),'Cut must preserve editor focus');
  await page.keyboard.press('Control+V');await imageCount(4);
  await page.locator('.note-content img').last().click();await page.keyboard.press('Delete');await imageCount(3);
  await page.keyboard.press('Control+Z');await imageCount(4);
  await page.locator('.note-content img').first().click();await page.getByRole('button',{name:'Borrar imagen',exact:true}).click();await imageCount(3);
  await page.locator('.note-content img').first().click();await page.getByRole('button',{name:'Copiar imagen',exact:true}).click();await imageClipboardReady();
  await page.getByRole('button',{name:'Cortar imagen',exact:true}).click();await imageCount(2);
  await endOfNote();await page.getByRole('button',{name:'Pegar imagen',exact:true}).click();await imageCount(3);
  await page.locator('.note-content img').last().click();await page.keyboard.press('Backspace');await imageCount(2);await page.keyboard.press('Control+Z');await imageCount(3);
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();await page.waitForFunction(()=>document.querySelectorAll('.note-content img').length===3);
  // A cut whose clipboard write fails must preserve the selected image.
  await page.route('**/api/attachments/*',route=>route.fulfill({status:503,body:'Unavailable'}));
  await page.locator('.note-content img').first().click();await page.getByRole('button',{name:'Cortar imagen',exact:true}).click();
  await page.locator('.error-banner[role=alert]').waitFor();assert.equal(await page.locator('.note-content img').count(),3);
  await page.unroute('**/api/attachments/*');await page.getByRole('button',{name:'Cerrar aviso'}).click();
  // Copying to another note uploads an independent private attachment, rather than a forbidden foreign-note reference.
  await page.locator('.note-content img').first().click();await page.keyboard.press('Control+C');await imageClipboardReady();
  await page.locator('.new-note').click();await page.getByLabel('Título de la nota').fill('Destino de imagen');
  await page.getByLabel('Contenido de la nota').focus();await page.keyboard.press('Control+V');await page.locator('.note-content img').waitFor();
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.waitForFunction(async()=>{const notes=await(await fetch('/api/notes?q=Destino%20de%20imagen')).json();if(!notes[0])return false;const n=await(await fetch('/api/notes/'+notes[0].id)).json();return n.content.includes('<img')&&n.attachments.length===1;});
  await page.getByRole('button',{name:'Todas las notas',exact:true}).click();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.note-content img').length===3);
  console.log('PASS: image click selection, keyboard and toolbar copy/cut/paste/delete, undo, persistence and cross-note private copies');
  console.log('PASS: native image paste at cursor, private storage, multiple images, normal text, upload failure and persistence');
  // Resize images with a pointer and a range control; undo and reload must preserve dimensions.
  await page.locator('.note-content img').first().click();
  const resizeHandle=page.getByRole('button',{name:'Redimensionar imagen',exact:true});
  const handleBox=await resizeHandle.first().boundingBox();await page.mouse.move(handleBox.x+handleBox.width/2,handleBox.y+handleBox.height/2);await page.mouse.down();await page.mouse.move(handleBox.x+handleBox.width/2+96,handleBox.y+handleBox.height/2+96,{steps:10});await page.mouse.up();
  await page.waitForFunction(()=>Number(document.querySelector('.note-content img').getAttribute('width'))>=90);
  await page.getByLabel('Ancho de imagen',{exact:true}).evaluate(input=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'240');input.dispatchEvent(new Event('input',{bubbles:true}));});assert.equal(await page.locator('.note-content img').first().getAttribute('width'),'240');assert.equal(await page.locator('.note-content img').first().getAttribute('height'),'240');
  await page.getByRole('button',{name:'Deshacer',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.note-content img').getAttribute('width')!=='240');await page.getByRole('button',{name:'Rehacer',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();await page.waitForFunction(()=>document.querySelector('.note-content img')?.getAttribute('width')==='240');
  await page.locator('.note-content img').first().click();await page.getByRole('button',{name:'Restaurar tamaño original',exact:true}).click();assert.equal(await page.locator('.note-content img').first().getAttribute('width'),null);
  await page.getByLabel('Ancho de imagen',{exact:true}).evaluate(input=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'240');input.dispatchEvent(new Event('input',{bubbles:true}));});await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  // Export flushes pending edits and produces a real downloadable archive.
  await page.getByLabel('Título de la nota').fill('Edición desde el navegador exportada');
  await page.getByRole('button',{name:'Exportar esta nota',exact:true}).click();
  const downloadEvent=page.waitForEvent('download');await page.getByRole('button',{name:'Descargar ZIP',exact:true}).click();const download=await downloadEvent;assert(download.suggestedFilename().endsWith('.zip'));assert.equal(await download.failure(),null);if(process.env.CN_TEST_EXPORT_PATH)await download.saveAs(process.env.CN_TEST_EXPORT_PATH);
  await page.getByRole('dialog',{name:'Exportar notas',exact:true}).waitFor({state:'hidden'});await page.getByLabel('Título de la nota').fill('Edición desde el navegador');
  await page.getByRole('button',{name:'Exportar notas',exact:true}).click();await page.getByLabel('Qué exportar',{exact:true}).selectOption('all');await page.getByLabel('Incluir notas de la papelera').check();await page.getByRole('button',{name:'Cerrar exportación',exact:true}).click();
  console.log('PASS: pointer image resize, proportional width control, original size, undo/redo, persistence and ZIP download');
  // Rich text and structural table operations must survive autosave and reload.
  await endOfNote();await page.keyboard.press('Enter');await page.keyboard.type('Texto tachado');
  await page.locator('.note-content').evaluate(element=>{const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);let node;while(node=walker.nextNode()){const start=node.textContent.indexOf('Texto tachado');if(start>=0){const range=document.createRange();range.setStart(node,start);range.setEnd(node,start+13);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);document.dispatchEvent(new Event('selectionchange'));break;}}});
  await page.getByRole('button',{name:'Tachado',exact:true}).click();await page.locator('.note-content s').filter({hasText:'Texto tachado'}).waitFor();
  await endOfNote();await page.keyboard.press('Enter');await page.getByRole('button',{name:'Insertar tabla',exact:true}).click();
  await page.getByLabel('Filas',{exact:true}).fill('2');await page.getByLabel('Columnas',{exact:true}).fill('2');await page.getByRole('button',{name:'Insertar',exact:true}).click();
  const table=page.locator('.note-content table');assert.equal(await table.locator('tr').count(),2);assert.equal(await table.locator('th').count(),2);
  await table.locator('td').first().click();await page.keyboard.type('Celda editable');
  await page.getByRole('button',{name:'Añadir fila antes',exact:true}).click();
  await page.getByRole('button',{name:'Añadir fila después',exact:true}).click();
  await table.locator('tr').nth(1).locator('td').first().click();await page.getByRole('button',{name:'Eliminar fila',exact:true}).click();assert.equal(await table.locator('tr').count(),3);
  await table.getByText('Celda editable',{exact:true}).click();
  await page.getByRole('button',{name:'Añadir columna antes',exact:true}).click();
  await page.getByRole('button',{name:'Añadir columna después',exact:true}).click();
  await table.locator('tr').last().locator('td').first().click();await page.getByRole('button',{name:'Eliminar columna',exact:true}).click();assert.equal(await table.locator('tr').first().locator('th,td').count(),3);
  await page.getByRole('button',{name:'Fila de encabezado',exact:true}).click();assert.equal(await table.locator('th').count(),0);
  await page.getByRole('button',{name:'Fila de encabezado',exact:true}).click();assert.equal(await table.locator('th').count(),3);
  const cells=table.locator('tr').last().locator('td');await cells.nth(1).click();await cells.nth(2).click({modifiers:['Shift']});
  await page.getByRole('button',{name:'Combinar celdas',exact:true}).click();await table.locator('[colspan="2"]').waitFor();
  await page.getByRole('button',{name:'Dividir celda',exact:true}).click();assert.equal(await table.locator('[colspan="2"]').count(),0);
  await table.locator('th').first().scrollIntoViewIfNeeded();const edge=await table.locator('th').first().boundingBox();await page.mouse.move(edge.x+edge.width-1,edge.y+edge.height/2);await page.mouse.down();await page.mouse.move(edge.x+edge.width+39,edge.y+edge.height/2,{steps:10});await page.mouse.up();
  await table.locator('th[colwidth]').first().waitFor();
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();
  await table.locator('th[colwidth]').first().waitFor();
  await table.getByText('Celda editable',{exact:true}).waitFor();assert.equal(await table.locator('tr').count(),3);await page.locator('.note-content s').filter({hasText:'Texto tachado'}).waitFor();
  await table.locator('td').first().click();await page.getByRole('button',{name:'Eliminar tabla',exact:true}).click();await table.waitFor({state:'hidden'});
  await page.keyboard.press('Control+Z');await table.waitFor();await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await table.locator('td').first().click();await page.getByRole('button',{name:'Eliminar tabla',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();assert.equal(await table.count(),0);
  console.log('PASS: strikethrough, table insertion, row/column edits, headers, merge/split, deletion, undo and persistence');
  // Alt shortcuts affect the editor selection, preserve existing shortcuts and expose English names.
  await endOfNote();await page.keyboard.press('Enter');
  for(const [key,text,tag,label,english] of [['B','Bold shortcut','strong','Negrita','Bold'],['I','Italic shortcut','em','Cursiva','Italic'],['U','Underline shortcut','u','Subrayado','Underline'],['S','Strike shortcut','s','Tachado','Strikethrough']]){
   const button=page.getByRole('button',{name:label,exact:true});assert((await button.getAttribute('title')).includes(english+' ·'));assert.equal(await button.getAttribute('aria-keyshortcuts'),'Alt+'+key);if(await button.getAttribute('aria-pressed')==='true')await button.click();
   await page.keyboard.press('Alt+Key'+key);await page.keyboard.type(text);await page.keyboard.press('Alt+Key'+key);await page.keyboard.press('Enter');await page.locator('.note-content '+tag).filter({hasText:text}).waitFor();
  }
  for(const [key,selector] of [['H','h2'],['L','ul:not([data-type])'],['O','ol'],['C','ul[data-type="taskList"]'],['Q','blockquote']]){
   await page.keyboard.press('Alt+Key'+key);await page.locator('.note-content '+selector).waitFor();await page.keyboard.press('Alt+Key'+key);
  }
  page.once('dialog',dialog=>dialog.accept('https://example.com'));
  await page.keyboard.press('Alt+KeyK');await page.keyboard.type('Shortcut link');await page.locator('.note-content a[href="https://example.com"]').waitFor();
  await endOfNote();await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');await page.keyboard.press('Alt+KeyT');await page.getByRole('form',{name:'Insertar tabla',exact:true}).waitFor();await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  await endOfNote();await page.keyboard.type(' Undo marker');await page.keyboard.press('Alt+KeyZ');await page.waitForFunction(()=>!document.querySelector('.note-content').textContent.includes('Undo marker'));await page.keyboard.press('Alt+KeyY');await page.waitForFunction(()=>document.querySelector('.note-content').textContent.includes('Undo marker'));
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  const imagePath=await page.locator('.note-content img').first().getAttribute('src');
  await page.locator('.attachment-row').filter({has:page.locator(`a[href="${imagePath}"]`)}).getByRole('button').click();
  await page.locator('.error-banner').filter({hasText:'Primero quita la imagen o el enlace'}).waitFor();assert.equal((await page.request.get(origin+imagePath)).status(),200);await page.getByRole('button',{name:'Cerrar aviso'}).click();
  await endOfNote();await page.locator('input[type="file"]').first().setInputFiles({name:'deletion-test.txt',mimeType:'text/plain',buffer:Buffer.from('Delete only this test attachment')});
  const link=page.locator('.note-content a').filter({hasText:'deletion-test.txt'});await link.waitFor();const deletePath=await link.getAttribute('href');
  await link.evaluate(element=>{const range=document.createRange();range.selectNode(element);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);element.closest('.note-content').focus();document.dispatchEvent(new Event('selectionchange'));});await page.keyboard.press('Backspace');await link.waitFor({state:'hidden'});
  const deleteButton=page.getByRole('button',{name:'Eliminar adjunto: deletion-test.txt',exact:true});
  page.once('dialog',dialog=>dialog.dismiss());await deleteButton.click();assert.equal((await page.request.get(origin+deletePath)).status(),200);
  await page.route('**'+deletePath,route=>route.request().method()==='DELETE'?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Borrado no disponible (prueba)'})}):route.continue());
  page.once('dialog',dialog=>dialog.accept());await deleteButton.click();await page.locator('.error-banner').filter({hasText:'Borrado no disponible'}).waitFor();assert.equal((await page.request.get(origin+deletePath)).status(),200);await page.unroute('**'+deletePath);await page.getByRole('button',{name:'Cerrar aviso'}).click();
  page.once('dialog',dialog=>dialog.accept());await deleteButton.click();await deleteButton.waitFor({state:'hidden'});assert.equal((await page.request.get(origin+deletePath)).status(),404);
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();await page.getByLabel('Contenido de la nota').waitFor();assert.equal(await deleteButton.count(),0);assert.equal(await page.locator('.note-content img').count(),3);
  console.log('PASS: Alt formatting shortcuts, English tooltips, attachment reference protection, cancel, failure and permanent deletion');
  // Untitled notes use a real placeholder, including after content-only saves and reloads.
  await page.locator('.new-note').click();
  await page.waitForFunction(()=>{const title=document.querySelector('[aria-label="Título de la nota"]');return title&&title.value===''&&!title.disabled;});
  const noteTitle=page.getByLabel('Título de la nota');
  assert.equal(await noteTitle.inputValue(),'');assert.equal(await noteTitle.getAttribute('placeholder'),'Sin Titulo');assert(await noteTitle.evaluate(element=>element.matches(':placeholder-shown')));
  await page.getByLabel('Contenido de la nota').fill('Contenido de una nota sin título');
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.reload();await page.locator('.note-card').filter({hasText:'Contenido de una nota sin título'}).click();assert.equal(await noteTitle.inputValue(),'');
  await noteTitle.focus();await page.keyboard.type('Mi nuevo título');assert.equal(await noteTitle.inputValue(),'Mi nuevo título');assert(!await noteTitle.evaluate(element=>element.matches(':placeholder-shown')));
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.reload();await page.locator('.note-card').filter({hasText:'Mi nuevo título'}).click();assert.equal(await noteTitle.inputValue(),'Mi nuevo título');
  await noteTitle.fill('');assert(await noteTitle.evaluate(element=>element.matches(':placeholder-shown')));await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.reload();await page.locator('.note-card').filter({hasText:'Contenido de una nota sin título'}).click();assert.equal(await noteTitle.inputValue(),'');assert(await noteTitle.evaluate(element=>element.matches(':placeholder-shown')));
  console.log('PASS: new note title placeholder, typing without default prefix, body-only autosave, title clearing and reload');
  // Moving a note to trash requires explicit confirmation; cancel and Escape never delete it.
  await noteTitle.fill('Nota para confirmar borrado');await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  const trashNote=await page.evaluate(async()=>{const notes=await(await fetch('/api/notes?q=Nota%20para%20confirmar%20borrado')).json();return (await fetch('/api/notes/'+notes[0].id)).json();});
  const trashButton=page.getByRole('button',{name:'Mover a la papelera',exact:true});
  await trashButton.click();const trashDialog=page.getByRole('dialog',{name:'¿Mover esta nota a la papelera?',exact:true});await trashDialog.waitFor();assert((await trashDialog.innerText()).includes('Nota para confirmar borrado'));assert(await trashDialog.getByRole('button',{name:'Cancelar',exact:true}).evaluate(button=>button===document.activeElement));
  await page.screenshot({path:'.git/notes-trash-confirm.png',fullPage:true});await trashDialog.getByRole('button',{name:'Cancelar',exact:true}).click();await trashDialog.waitFor({state:'hidden'});
  await page.waitForTimeout(1000);let trashRecord=await(await page.request.get(origin+'/api/notes/'+trashNote.id)).json();assert.equal(trashRecord.deleted,false);assert.equal(trashRecord.version,trashNote.version);assert(await trashButton.evaluate(button=>button===document.activeElement));
  await trashButton.click();await trashDialog.waitFor();await page.keyboard.press('Escape');await trashDialog.waitFor({state:'hidden'});trashRecord=await(await page.request.get(origin+'/api/notes/'+trashNote.id)).json();assert.equal(trashRecord.deleted,false);
  await trashButton.click();await trashDialog.getByRole('button',{name:'Mover a la papelera',exact:true}).click();await trashDialog.waitFor({state:'hidden'});await page.locator('.trash-message').waitFor();await page.waitForFunction(async id=>(await(await fetch('/api/notes/'+id)).json()).deleted===true,trashNote.id);
  trashRecord=await(await page.request.get(origin+'/api/notes/'+trashNote.id)).json();assert.equal(trashRecord.content,trashNote.content);
  await page.getByRole('button',{name:'Restaurar nota',exact:true}).first().click();await page.getByLabel('Contenido de la nota').waitFor();await page.waitForFunction(async id=>(await(await fetch('/api/notes/'+id)).json()).deleted===false,trashNote.id);assert.equal(await page.getByRole('dialog').count(),0);
  console.log('PASS: trash confirmation modal, safe initial focus, cancel, Escape, focus restoration, confirmed trash with content preserved and restoration');
  // Notebook management, pins and moving a selection must persist across reloads.
  await page.getByRole('button',{name:'Nueva libreta',exact:true}).click();await page.getByLabel('Nombre de la libreta').fill('Organización UI');await page.getByRole('button',{name:'Crear libreta',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Gestionar libretas',exact:true}).click();await page.getByRole('button',{name:'Renombrar libreta Organización UI',exact:true}).click();await page.getByLabel('Nuevo nombre de la libreta').fill('Libreta organizada UI');await page.getByRole('button',{name:'Guardar nombre',exact:true}).click();await page.getByRole('button',{name:'Renombrar libreta Libreta organizada UI',exact:true}).waitFor();
  const bookButtons=page.locator('nav[aria-label="Libretas"] button');const beforeOrder=await bookButtons.allTextContents();await page.getByRole('button',{name:'Subir libreta Libreta organizada UI',exact:true}).click();
  await page.waitForFunction(()=>{const names=[...document.querySelectorAll('nav[aria-label="Libretas"] button')].map(e=>e.textContent);return names.indexOf('Libreta organizada UI')===names.length-2;});
  assert(beforeOrder.indexOf('Libreta organizada UI')===beforeOrder.length-1);await page.getByRole('button',{name:'Cerrar gestión de libretas',exact:true}).click();await page.reload();
  await page.getByRole('button',{name:'Libreta organizada UI',exact:true}).waitFor();assert.equal((await bookButtons.allTextContents()).at(-2),'Libreta organizada UI');await page.getByRole('button',{name:'Libreta organizada UI',exact:true}).click();
  for(const name of ['Fijada UI','Reciente UI']){await page.locator('.new-note').click();await page.waitForFunction(()=>{const input=document.querySelector('[aria-label="Título de la nota"]');return input&&input.value===''&&!input.disabled;});await page.getByLabel('Título de la nota').fill(name);await page.getByLabel('Contenido de la nota').fill('Contenido que se conserva al mover '+name);await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');}
  await page.locator('.note-card').filter({hasText:'Fijada UI'}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="Título de la nota"]')?.value==='Fijada UI');await page.getByRole('button',{name:'Fijar nota',exact:true}).click();await page.getByRole('button',{name:'Desfijar nota',exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.waitForFunction(()=>document.querySelector('.note-card h2')?.textContent?.includes('Fijada UI'));assert.equal(await page.getByRole('button',{name:'Favorito',exact:true}).getAttribute('aria-pressed'),'false');
  await page.reload();await page.getByRole('button',{name:'Libreta organizada UI',exact:true}).click();await page.locator('.note-card').filter({hasText:'Fijada UI'}).click();await page.getByRole('button',{name:'Desfijar nota',exact:true}).waitFor();
  await page.getByRole('button',{name:'Gestionar libretas',exact:true}).click();page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Eliminar libreta Libreta organizada UI',exact:true}).click();await page.locator('.modal-error').filter({hasText:'La libreta contiene notas'}).waitFor();await page.getByRole('button',{name:'Cerrar gestión de libretas',exact:true}).click();await page.getByRole('button',{name:'Cerrar aviso',exact:true}).click();
  await page.getByRole('button',{name:'Seleccionar notas',exact:true}).click();await page.getByLabel('Seleccionar nota Fijada UI',{exact:true}).check();await page.getByLabel('Seleccionar nota Reciente UI',{exact:true}).check();await page.getByRole('button',{name:'Mover seleccionadas',exact:true}).click();
  const otherBook=await page.evaluate(async()=>{const {notebooks}=await(await fetch('/api/bootstrap')).json();return notebooks.find(b=>b.name!=='Libreta organizada UI').id;});await page.getByLabel('Libreta de destino para mover').selectOption(otherBook);await page.getByRole('button',{name:'Confirmar movimiento',exact:true}).click();await page.getByRole('dialog',{name:'Mover notas',exact:true}).waitFor({state:'hidden'});await page.locator('.empty-list').waitFor();
  await page.getByRole('button',{name:'Gestionar libretas',exact:true}).click();page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Eliminar libreta Libreta organizada UI',exact:true}).click();await page.getByRole('button',{name:'Renombrar libreta Libreta organizada UI',exact:true}).waitFor({state:'hidden'});await page.getByRole('button',{name:'Cerrar gestión de libretas',exact:true}).click();
  await page.locator('.note-card').filter({hasText:'Fijada UI'}).click();await page.getByRole('button',{name:'Desfijar nota',exact:true}).waitFor();assert((await page.getByLabel('Contenido de la nota').innerText()).includes('Contenido que se conserva al mover Fijada UI'));await page.getByRole('button',{name:'Desfijar nota',exact:true}).click();await page.getByRole('button',{name:'Fijar nota',exact:true}).waitFor();
  console.log('PASS: notebook rename/reorder/reload, pinning independent of favorites, protected deletion, moving a selection and unpinning');
  await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Notas',exact:true}).click();
  await page.getByRole('button',{name:'Abrir menú'}).click();await page.getByRole('button',{name:'Nueva libreta',exact:true}).click();
  await page.getByLabel('Nombre de la libreta').fill('Desde el móvil');await page.getByRole('button',{name:'Crear libreta',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=0.5);
  await page.locator('.note-list .loading').waitFor({state:'hidden'});
  await page.screenshot({path:'/tmp/notes-mobile.png',fullPage:true});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile horizontal overflow');
  await page.getByRole('button',{name:'Abrir menú'}).click();await page.getByRole('button',{name:'Configurar notas rápidas',exact:true}).click();await page.getByRole('dialog',{name:'Notas rápidas desde el navegador',exact:true}).waitFor();await page.screenshot({path:'.git/bookmarklet-mobile.png',fullPage:true});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Bookmarklet modal horizontal overflow');await page.getByRole('button',{name:'Cerrar notas rápidas',exact:true}).click();await page.getByRole('button',{name:'Cerrar sesión'}).click();await page.getByRole('link',{name:'Entrar con LoboBase'}).waitFor();
  assert.equal((await page.request.get(origin+'/api/session')).status(),401);
  assert.deepEqual(errors,[]);
  console.log('PASS: browser same-tab OAuth login with PKCE, note editing/autosave/reload, mobile notebook creation and logout');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
