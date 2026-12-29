// Run only from deployment administration, with credentials supplied on stdin.
let input='';for await(const chunk of process.stdin)input+=chunk;
const config=JSON.parse(input);
async function request(path,options={}){
 const response=await fetch(config.api+path,{...options,headers:{'Content-Type':'application/json',...(config.token?{Authorization:config.token}:{}),...options.headers}});
 if(!response.ok)throw Error(`Schema operation failed (HTTP ${response.status})`);
 return response.json();
}
try{
 const auth=await request('/collections/_superusers/auth-with-password',{method:'POST',body:JSON.stringify({identity:config.identity,password:config.password})});config.token=auth.token;
 const books=await request('/collections/notebooks'),notes=await request('/collections/notes');
 if(books.type!=='base'||notes.type!=='base'||!books.fields.some(f=>f.name==='owner'&&f.type==='relation')||!notes.fields.some(f=>f.name==='notebook'&&f.collectionId===books.id))throw Error('Unexpected Notes schema');
 if(config.mode==='inspect'){console.log(JSON.stringify([books,notes]));}
 else if(config.mode==='apply'){
  const fields=[[books,{id:'number70812501',name:'position',type:'number',required:false,presentable:false,min:0,max:1000000,onlyInt:true}],[notes,{id:'bool70812502',name:'pinned',type:'bool',required:false,presentable:false}]];
  for(const [collection,field] of fields){const existing=collection.fields.find(f=>f.name===field.name);if(existing){if(existing.type!==field.type)throw Error('Incompatible organization field');continue;}if(collection.fields.some(f=>f.id===field.id))throw Error('Field identifier collision');await request(`/collections/${collection.id}`,{method:'PATCH',body:JSON.stringify({fields:[...collection.fields,field]})});}
  console.log('NOTES_ORGANIZATION_SCHEMA_OK');
 }else throw Error('Invalid migration mode');
}catch{console.error('Notes schema migration failed. No identity settings were modified.');process.exitCode=1;}
