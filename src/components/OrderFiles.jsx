import { useMemo, useRef, useState } from 'react';
import { unzipSync } from 'fflate';
import { combineRejections, decodeReport, parseRejections, prepareReports, rejectionAmount, rejectionColumns } from '../lib/rejections';
import { rejectionWorkbook } from '../lib/rejectionWorkbook';
import { downloadBlob } from '../lib/download';
import '../styles/order-files.css';

export default function OrderFiles({ hidden }) {
  const [reports,setReports]=useState([]), [error,setError]=useState(''), [busy,setBusy]=useState(false), [ignored,setIgnored]=useState(0), [page,setPage]=useState(0);
  const folder=useRef(null), files=useRef(null);
  const rows=useMemo(()=>combineRejections(reports),[reports]);
  const totalAmount = useMemo(() => rejectionAmount(rows).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }), [rows]);
  const selected=reports.filter(r=>r.included);
  const invalid=selected.some(r=>r.invalid.length);
  const mismatches=selected.filter(r=>r.declared!==null && r.declared!==r.records.length);
  const qnas=[...new Set(selected.flatMap(r=>r.sections.map(s=>s.qna)))];
  async function load(input) {
    if(!input.length) return;
    setBusy(true); setError('');
    try {
      const texts=[]; let skipped=0, bytes=0;
      const add=(name,data)=>{bytes+=data.length;if(bytes>100*1024*1024)throw new Error('La carpeta descomprimida supera 100 MB. Selecciona menos archivos.');texts.push(parseRejections(name,decodeReport(data)));};
      for(const file of input) {
        if(file.size>50*1024*1024)throw new Error('Cada archivo debe ser menor de 50 MB.');
        if(/\.zip$/i.test(file.name)) {
          let size=bytes;
          const entries=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:entry=>{
            if(!/\.txt$/i.test(entry.name)){if(!entry.name.endsWith('/'))skipped++;return false;}
            size+=entry.originalSize; if(size>100*1024*1024)throw new Error('El ZIP descomprimido supera 100 MB.'); return true;
          }});
          for(const [name,data] of Object.entries(entries))add(name,data);
        } else if(/\.txt$/i.test(file.name))add(file.webkitRelativePath||file.name,new Uint8Array(await file.arrayBuffer()));
        else skipped++;
      }
      const usable=texts.filter(r=>r.recognized); skipped+=texts.length-usable.length;
      if(!usable.length)throw new Error('No se encontraron reportes TXT de descuentos rechazados.');
      setReports(prepareReports(usable));setIgnored(skipped);setPage(0);
    } catch(e){setError(e.message||'No se pudo leer la carpeta.');}
    finally {setBusy(false);if(folder.current)folder.current.value='';if(files.current)files.current.value='';}
  }
  function download(){try{const result=rejectionWorkbook(reports);downloadBlob(new Blob([result.bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),result.filename);}catch(e){setError(e.message);}}
  return <section className="section order-files" hidden={hidden}>
    <div className="panel order-files-toolbar">
      <div><strong>Une los reportes de descuentos rechazados</strong><p>Selecciona una carpeta, varios TXT o un ZIP. Solo se unen las filas con RFC.</p></div>
      <div className="order-files-actions">
        <input ref={folder} type="file" webkitdirectory="" multiple hidden onChange={e=>load([...e.target.files])}/>
        <input ref={files} type="file" accept=".txt,.zip" multiple hidden onChange={e=>load([...e.target.files])}/>
        <button disabled={busy} onClick={()=>folder.current.click()}>Seleccionar carpeta</button>
        <button disabled={busy} onClick={()=>files.current.click()}>Elegir TXT o ZIP</button>
        <button disabled={busy||!rows.length||invalid} onClick={download}>Descargar Excel unido</button>
      </div>
    </div>
    <div className="order-files-status" role="status">{busy?'Leyendo archivos…':`${selected.length} archivos incluidos · ${rows.length.toLocaleString('es-MX')} registros · Importe total: ${totalAmount}${qnas.length?' · QNA '+qnas.join(', '):''}`}{ignored>0&&` · ${ignored} archivos sin reporte omitidos`}</div>
    {error&&<p role="alert" className="message error">{error}</p>}
    {invalid&&<p role="alert">Hay líneas con RFC que no se pudieron interpretar. Revisa las líneas indicadas antes de descargar, o excluye ese archivo.</p>}
    {mismatches.length>0&&<p role="alert">{mismatches.length} archivos no coinciden con su total declarado. Revisa el resumen.</p>}
    {qnas.length>1&&<p role="alert">La selección contiene varias QNA; el Excel conservará los datos de todas ellas.</p>}
    <div className="order-files-body">
      <div className="panel order-files-summary"><h2>Resumen por archivo</h2><div className="order-files-scroll">
        {!reports.length&&<p>Carga tus archivos para ver el total de rechazados de cada empresa. No necesitas generar lista_archivos.txt.</p>}
        {reports.map((r,i)=><article className="rejection-source" key={r.name+i}>
          <label><input type="checkbox" checked={r.included} onChange={e=>{setReports(items=>items.map((item,j)=>i===j?{...item,included:e.target.checked}:item));setPage(0);}}/><strong>{r.sections.length===1?`Total de rechazados de ${r.sections[0].company||r.name}`:r.name}</strong></label>
          <small>{r.name}</small><p><b>{r.records.length}</b> registros · Total declarado: <b>{r.declared??'No disponible'}</b></p>
          {r.aggregate&&<small>Unión ya contenida en los originales. Excluida inicialmente para evitar duplicados.</small>}
          {r.invalid.length>0&&<small className="error">Revisar líneas con RFC: {r.invalid.join(', ')}</small>}
          {r.declared!==null&&r.declared!==r.records.length&&<small className="error">Diferencia: {r.records.length-r.declared} registros.</small>}
        </article>)}
      </div></div>
      <div className="panel order-files-preview"><h2>Vista previa del Excel</h2><p>Ordenado por clave de descuento y RFC, como el archivo de referencia.</p><div className="order-files-scroll"><table><thead><tr>{rejectionColumns.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{rows.slice(page*100,(page+1)*100).map((row,i)=><tr key={page*100+i}>{row.map((v,j)=><td key={j}>{j===4?v.toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2}):v}</td>)}</tr>)}</tbody></table>{!rows.length&&<p>No hay registros seleccionados.</p>}</div>
      <div className="order-files-pagination"><button disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</button><span>{rows.length?`${page*100+1}–${Math.min((page+1)*100,rows.length)} de ${rows.length}`:'0 registros'}</span><button disabled={(page+1)*100>=rows.length} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div></div>
    </div>
  </section>;
}
