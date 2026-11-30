import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { unzipSync, strFromU8 } from 'fflate';
const url='data:text/javascript;base64,'+Buffer.from(await readFile(new URL('../src/lib/rejections.js',import.meta.url))).toString('base64');
const {parseRejections, prepareReports, combineRejections, decodeReport, rejectionAmount}=await import(url);
const bookSource=(await readFile(new URL('../src/lib/rejectionWorkbook.js',import.meta.url),'utf8')).replace("'./rejections'",JSON.stringify(url)).replace("'fflate'",JSON.stringify(import.meta.resolve('fflate')));
const {rejectionWorkbook}=await import('data:text/javascript;base64,'+Buffer.from(bookSource).toString('base64'));
const report=(company,lines,total)=>`QNA.PROC: 202620\nDESCUENTOS DE '${company}' RECHAZADOS\nREG.FED.CAUS. NOMBRE T.MOV. CVE. IMPORTE DESDE HASTA OBSERVACION\n${lines.join('\n')}\nRegistros: ${total}`;
const row='AAAA900101AA1 NOMBRE DE PRUEBA                  ALTA 71 1,234.50 202620 202620 EMPLEADO INACTIVO';
test('parses names, blank names, numeric movements and amount without headings or footer',()=>{
 const r=parseRejections('a.txt',report('AHISA',[row,'BBBB900101BB2                              2 CD 20.00 202620 202620 NO EXISTE'],2));
 assert.equal(r.records.length,2);assert.equal(r.records[0][4],1234.5);assert.equal(r.records[1][1],'');assert.equal(r.records[1][2],'2');assert.equal(r.declared,2);assert.equal(r.sections[0].company,'AHISA');
});
test('excludes covered aggregate while preserving legitimate repeated RFC rows',()=>{
 const a=report('AHISA',[row,row],2),b=report('OTRA',[row.replace('71','82')],1);
 const reports=prepareReports([parseRejections('a',a),parseRejections('b',b),parseRejections('todo',a+'\n'+b)]);
 assert.equal(reports[2].included,false);assert.equal(combineRejections(reports).length,3);
 assert.equal(prepareReports([parseRejections('todo',a+'\n'+b)])[0].included,true);
});
test('zero reports, malformed rows and missing footer remain visible',()=>{
 assert.equal(parseRejections('zero',report('VACIO',[],0)).declared,0);
 assert.deepEqual(parseRejections('bad',report('ERROR',['AAAA900101AA1 incompleto'],1)).invalid,[4]);
 assert.equal(parseRejections('no-footer',row).declared,null);
});
test('sorts by discount code then RFC and keeps leading zero identifiers',()=>{
 const r=parseRejections('a',report('A',[row.replace('71','CD'),row.replace('AAAA','ZZZZ'),row.replace('71','02')],3));
 assert.deepEqual(combineRejections([{...r,included:true}]).map(r=>r[3]),['02','71','CD']);
});
test('supports legacy Spanish encoding',()=>assert.equal(decodeReport(new Uint8Array([0xD1])), 'Ñ'));
test('workbook has single header, numeric amounts, summary and literal strings',()=>{
 const reports=prepareReports([parseRejections('a',report('A',[row.replace('NOMBRE DE PRUEBA','=1+1')],1))]);
 const z=unzipSync(rejectionWorkbook(reports).bytes),sheet=strFromU8(z['xl/worksheets/sheet1.xml']);
 assert.equal((sheet.match(/REG.FED.CAUS./g)||[]).length,1);assert.ok(sheet.includes('<v>1234.5</v>'));assert.ok(sheet.includes('=1+1'));assert.ok(!sheet.includes('<f>'));assert.ok(z['xl/worksheets/sheet2.xml']);assert.ok(strFromU8(z['xl/styles.xml']).includes('FFBFBFBF'));
});

test('total amount sums cents only for included records',()=>{
 const a={included:true,records:[['A','','','71',0.1],['B','','','71',0.2],['C','','','71',-0.05]]};
 const b={included:false,records:[['D','','','71',999]]};
 assert.equal(rejectionAmount(combineRejections([a,b])),0.25);
 assert.equal(rejectionAmount([]),0);
});
