import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../src/lib/workerAssignment.js', import.meta.url), 'utf8');
const { assignmentCount, eligibleWorkers, availableWorkers, completeAssignment } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const users = [
 {id:'admin',role:'administrador',area:'Nómina',permissions:['list']},
 {id:'operator',role:'operador',area:'Nómina',permissions:['list']},
 {id:'other',role:'administrador',area:'Auditoría',permissions:['list']},
 {id:'files',role:'operador',area:'Nómina',permissions:['files']},
];
test('assignment includes area administrators without exposing other areas or files-only users',()=>{
 assert.deepEqual(eligibleWorkers(users,'Nómina').map(u=>u.id),['admin','operator']);
});
test('selected people disappear from other rows but remain in their own row',()=>{
 const eligible=eligibleWorkers(users,'Nómina');
 assert.deepEqual(availableWorkers(eligible,['admin'],2,1).map(u=>u.id),['operator']);
 assert.deepEqual(availableWorkers(eligible,['admin','operator'],2,0).map(u=>u.id),['admin']);
});
test('quantity accepts an empty edit followed by 20 and rejects incomplete or duplicate assignments',()=>{
 assert.equal(assignmentCount('',328),0); assert.equal(assignmentCount('20',328),20);
 assert.equal(assignmentCount('20',8),8);
 assert.equal(completeAssignment(['admin','operator'],2,users),true);
 assert.equal(completeAssignment([,'operator'],2,users),false);
 assert.equal(completeAssignment(['admin','admin'],2,users),false);
 assert.equal(completeAssignment([],0,users),false);
});
