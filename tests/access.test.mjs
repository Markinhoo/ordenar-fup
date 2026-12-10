import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source=await readFile(new URL('../src/lib/access.js',import.meta.url));
const {canAccess,firstSection}=await import('data:text/javascript;base64,'+source.toString('base64'));
test('Gerardo can open only file ordering, operators only their list',()=>{
 const gerardo={role:'operador',permissions:['files']};assert.equal(firstSection(gerardo),'files');
 for(const s of ['setup','list','history','users'])assert.equal(canAccess(gerardo,s),false);
 const operator={role:'operador',permissions:['list']};assert.equal(firstSection(operator),'list');assert.equal(canAccess(operator,'files'),false);
});
test('area administrators never manage users; general administrator sees all sections',()=>{
 const admin={role:'administrador',permissions:['setup','list','history','files','users']};assert.equal(canAccess(admin,'users'),false);
 const general={role:'superadmin',isSuperAdmin:true};for(const s of ['setup','list','history','files','thirdParties','users'])assert.equal(canAccess(general,s),true);
});
test('third-party reconciliation is independently assignable without batch or account access',()=>{
 const gerardo={role:'operador',permissions:['files','thirdParties']};
 assert.equal(canAccess(gerardo,'thirdParties'),true);
 for(const section of ['list','setup','history','users'])assert.equal(canAccess(gerardo,section),false);
 assert.equal(canAccess({role:'operador',permissions:['list']},'thirdParties'),false);
 assert.equal(firstSection({role:'operador',permissions:['thirdParties']}),'thirdParties');
});
