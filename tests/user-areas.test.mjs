import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
const source=await readFile(new URL('../supabase/functions/fup-accounts/index.ts',import.meta.url),'utf8');
function service(admin=true, general=admin) {
 let handler; const writes=[];
 const account={user_id:'operator',email:'test@example.invalid',username:'prueba',name:'Prueba',role:'operador',area:'Nómina',is_super_admin:false,permissions:['list']};
 runInNewContext(source,{Deno:{env:{get:k=>({SUPABASE_URL:'https://example.invalid',SUPABASE_ANON_KEY:'public',SUPABASE_SERVICE_ROLE_KEY:'secret'})[k]},serve:fn=>handler=fn},TextEncoder,Response,console,fetch:async(url,options)=>{
  let data;
  if(url.endsWith('/auth/v1/user'))data={id:'admin',email:'admin@example.invalid'};
  else if(url.endsWith('/rpc/v2_my_role'))data={isAdmin:admin};
  else if(options.method==='PATCH'){writes.push(JSON.parse(options.body));data=null;}
  else if(url.includes('user_id=eq.admin'))data=[{...account,user_id:'admin',role:admin?'administrador':'operador',is_super_admin:general,permissions:admin?['setup','list','history','files']:['list']}];
  else if(url.includes('/v3_accounts?'))data=[account];
  else throw Error('Unexpected test request');
  return new Response(JSON.stringify(data),{status:200});
 }});
 return {writes,call:payload=>handler(new Request('https://example.invalid',{method:'POST',headers:{authorization:'Bearer session'},body:JSON.stringify(payload)}))};
}
test('admins can update all five allowed areas and old clients preserve existing area',async()=>{
 for(const area of ['Nómina','Trámites','Niveles','Auditoría','Validación',undefined]){
  const s=service();const response=await s.call({action:'update-user',userId:'operator',username:'prueba',name:'Prueba',area});
  assert.equal(response.status,200);assert.equal(s.writes[0].area,area??'Nómina');
 }
});
test('unknown areas are rejected before writing or creating accounts',async()=>{
 for(const action of ['update-user','create-user']){
  const s=service();assert.equal((await s.call({action,userId:'operator',username:'prueba',name:'Prueba',area:'Otra'})).status,400);assert.equal(s.writes.length,0);
 }
});
test('operators cannot modify user areas',async()=>{
 const s=service(false);assert.equal((await s.call({action:'update-user',userId:'operator',username:'prueba',name:'Prueba',area:'Auditoría'})).status,403);assert.equal(s.writes.length,0);
});

test('area administrators cannot manage accounts or promote themselves',async()=>{
 for(const action of ['list-users','create-user','update-user','delete-user','set-user-password','set-role']){
 const s=service(true,false);assert.equal((await s.call({action,userId:'operator',username:'prueba',name:'Prueba',role:'superadmin'})).status,403);assert.equal(s.writes.length,0);
 }
});
test('operators cannot receive administrative sections and access fields update together',async()=>{
 const s=service();assert.equal((await s.call({action:'update-user',userId:'operator',username:'prueba',name:'Prueba',role:'operador',permissions:['setup']})).status,400);
 assert.equal(s.writes.length,0);
 const r=await s.call({action:'update-user',userId:'operator',username:'prueba',name:'Prueba',role:'operador',area:'Nómina',permissions:['files']});
 assert.equal(r.status,200);assert.deepEqual(s.writes[0].permissions,['files']);assert.equal(s.writes[0].is_super_admin,false);
});
