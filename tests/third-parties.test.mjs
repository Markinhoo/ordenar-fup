import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const text=await readFile(new URL('../src/lib/thirdParties.js',import.meta.url),'utf8');
const m=await import('data:text/javascript;base64,'+Buffer.from(text).toString('base64'));
const line=(rfc='AAAA900101AA1',concept='71',amount='0000302.00')=>rfc+concept+'A202624202624'+amount;
const parse=s=>m.parseThirdPartyTxt(new TextEncoder().encode(s));
test('confronta matches both RFC and concept, preserving order and duplicate source records',()=>{
 const exclusions=m.readExclusions([{name:'Hoja1',rows:[['R. F. C.','CONCEPTO'],['AAAA900101AA1',71],['AAAA900101AA1','71']]}]);
 const rows=parse([line(),line('AAAA900101AA1','CD'),line('BBBB900101BB2'),line()].join('\n'));
 const result=m.confrontThirdParties(rows,exclusions);
 assert.equal(result.removed.length,2);assert.equal(result.kept.length,2);assert.equal(result.duplicates,1);
 assert.equal(result.totalCents,result.keptCents+result.removedCents);
 assert.equal(new TextDecoder().decode(m.thirdPartyTxt(result)),[rows[1].raw,rows[2].raw].join('\r\n'));
 assert.equal(m.thirdPartyRows(result.kept)[0][5],'0000302.00');
 assert.equal(m.thirdPartyRows(result.removed,true)[0][5],302);
});
test('input selection ignores prior output and rejects ambiguous originals',()=>{
 const files=[{name:'TERCEROS NO INSTITUCIONALES 202624 ORIGINAL.txt'},{name:'Sin Descuentos Terceros No Institucionales General.xlsx'},{name:'TERCEROS NO INSTITUCIONALES 202624.txt'},{name:'TERCEROS NO INSTITUCIONALES 202624 confronta.xlsx'}];
 assert.equal(m.chooseThirdPartyInputs(files).original,files[0]);
 assert.throws(()=>m.chooseThirdPartyInputs([...files,files[0]]),/un solo/);
});
test('invalid lines and incomplete exclusions stop downloads rather than silently drop data',()=>{
 assert.throws(()=>parse(line()+' '),/Línea 1/);
 assert.throws(()=>parse(line()+'\n\n'+line()),/Línea 2/);
 assert.throws(()=>m.readExclusions([{name:'Hoja1',rows:[['RFC','CONCEPTO'],['AAAA900101AA1','']]}]),/fila 2/);
 assert.equal(m.pairKey(' aaaa900101aa1 ','1'),m.pairKey('AAAA900101AA1','01'));
});
test('zero matches, all matches and legacy RFC characters are preserved',()=>{
 const raw=line('PEÑA900101AA1');
 const records=m.parseThirdPartyTxt(Uint8Array.from(raw,c=>c.charCodeAt(0)));
 const result=m.confrontThirdParties(records,{entries:[],duplicates:0});
 assert.deepEqual(m.thirdPartyTxt(result),Uint8Array.from(raw,c=>c.charCodeAt(0)));
 const all=m.confrontThirdParties(records,{entries:[{key:records[0].key}],duplicates:0});
 assert.equal(all.kept.length,0);assert.equal(m.thirdPartyTxt(all).length,0);
});
