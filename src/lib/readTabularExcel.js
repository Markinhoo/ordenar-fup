import { unzipSync } from 'fflate';
export function readTabularExcel(bytes) {
 let zip; let size=0;
 try { zip=unzipSync(bytes,{filter:file=>{size+=file.originalSize;if(size>100*1024*1024)throw new Error('Excel demasiado grande');return true;}}); }
 catch { throw new Error('No se pudo abrir el Excel o supera 100 MB descomprimido.'); }
 const xml=path=>{
  if(!zip[path]) throw new Error('Falta una parte del Excel: '+path);
  const doc=new DOMParser().parseFromString(new TextDecoder().decode(zip[path]),'application/xml');
  if(doc.querySelector('parsererror'))throw new Error('Excel con XML inválido.');return doc;
 };
 const nodes=(root,name)=>Array.from(root.getElementsByTagNameNS('*',name));
 const strings=zip['xl/sharedStrings.xml']?nodes(xml('xl/sharedStrings.xml'),'si').map(si=>nodes(si,'t').map(t=>t.textContent).join('')):[];
 const rels=new Map(nodes(xml('xl/_rels/workbook.xml.rels'),'Relationship').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
 return nodes(xml('xl/workbook.xml'),'sheet').map(sheet=>{
  const target=rels.get(sheet.getAttribute('r:id')); if(!target)throw new Error('Hoja sin contenido.');
  const path=target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'');
  const rows=[];
  for(const row of nodes(xml(path),'row')) {
   const values=[];
   for(const cell of nodes(row,'c')) {
    const letters=cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0]; if(!letters)continue;
    const col=[...letters].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
    const v=nodes(cell,'v')[0]?.textContent ?? '', type=cell.getAttribute('t');
    if(nodes(cell,'f').length && v==='') throw new Error('El Excel contiene fórmulas sin resultado guardado. Ábrelo y guárdalo en Excel.');
    values[col]=type==='s'?strings[Number(v)]??'':type==='inlineStr'?nodes(cell,'t').map(t=>t.textContent).join(''):type==='e'?(()=>{throw new Error('El Excel contiene una celda con error.');})():v!==''&&(!type||type==='n')?Number(v):v;
   }
   const index=Number(row.getAttribute('r'))-1; if(index>200000)throw new Error('El Excel supera 200,000 filas.');rows[index]=values;
  }
  return {name:sheet.getAttribute('name'),rows:Array.from({length:rows.length},(_,i)=>rows[i]||[])};
 });
}
