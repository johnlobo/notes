import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage();const network=[];
 page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
 await page.goto(pathToFileURL(process.env.CN_TEST_OFFLINE_NOTE).href);
 await page.waitForFunction(()=>[...document.images].length===3&&[...document.images].every(img=>img.naturalWidth>0));
 assert.equal(await page.locator('article img').first().getAttribute('width'),'240');
 assert.deepEqual(network,[]);assert.equal(await page.title(),'Edición desde el navegador exportada');
 console.log('PASS: exported HTML opens offline with images and dimensions and no HTTP requests');
}finally{await browser.close();}
