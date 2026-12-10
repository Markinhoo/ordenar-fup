import { useRef, useState } from 'react';
import { chooseThirdPartyInputs, readExclusions, parseThirdPartyTxt, confrontThirdParties, thirdPartyTxt, thirdPartyBaseName, thirdPartyColumns } from '../lib/thirdParties';
import { readTabularExcel } from '../lib/readTabularExcel';
import { thirdPartyWorkbook } from '../lib/thirdPartyWorkbook';
import { downloadBlob } from '../lib/download';
import '../styles/order-files.css';

const money = cents => (cents/100).toLocaleString('es-MX',{style:'currency',currency:'MXN'});
export default function ThirdParties({hidden}) {
 const folder=useRef(null), files=useRef(null);
 const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[tab,setTab]=useState('kept'),[page,setPage]=useState(0);
 async function load(input) {
  if(!input.length)return;
  setBusy(true);setError('');setData(null);
  try {
   const chosen=chooseThirdPartyInputs(input);
   if(chosen.original.size>20*1024*1024 || chosen.exclusions.size>20*1024*1024)throw new Error('Cada archivo debe ser menor de 20 MB.');
   const [txt,excel]=await Promise.all([chosen.original.arrayBuffer(),chosen.exclusions.arrayBuffer()]);
   const exclusions=readExclusions(readTabularExcel(new Uint8Array(excel)));
   const result=confrontThirdParties(parseThirdPartyTxt(new Uint8Array(txt)),exclusions);
   setData({...result,baseName:thirdPartyBaseName(chosen.original.name),original:chosen.original.name,exclusions:chosen.exclusions.name});setPage(0);setTab('kept');
  } catch(e){setError(e.message||'No se pudo realizar la confronta.');}
  finally {setBusy(false);if(folder.current)folder.current.value='';if(files.current)files.current.value='';}
 }
 function download(kind){try{
  const bytes=kind==='txt'?thirdPartyTxt(data):thirdPartyWorkbook(data,data.baseName);
  downloadBlob(new Blob([bytes],{type:kind==='txt'?'text/plain':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),data.baseName+(kind==='txt'?'.txt':' confronta.xlsx'));
 }catch(e){setError(e.message);}}
 const rows=data?.[tab]||[];
 return <section className="section order-files" hidden={hidden}>
  <div className="panel order-files-toolbar"><div><strong>Confronta por RFC y concepto</strong><p>Retira del TXT ORIGINAL los registros incluidos en el Excel «Sin Descuentos». Conserva el orden y formato del TXT.</p></div>
   <div className="order-files-actions"><input ref={folder} type="file" webkitdirectory="" multiple hidden onChange={e=>load([...e.target.files])}/><input ref={files} type="file" accept=".txt,.xlsx" multiple hidden onChange={e=>load([...e.target.files])}/>
    <button disabled={busy} onClick={()=>folder.current.click()}>Seleccionar carpeta</button><button disabled={busy} onClick={()=>files.current.click()}>Elegir los dos archivos</button>
    <button disabled={!data||busy} onClick={()=>download('txt')}>Descargar TXT listo para enviar</button><button disabled={!data||busy} onClick={()=>download('xlsx')}>Descargar Excel de confronta</button></div>
  </div>
  {error&&<p role="alert" className="message error">{error}</p>}
  <div className="order-files-status" role="status">{busy?'Realizando confronta…':data?`${data.total.toLocaleString('es-MX')} originales · ${data.removed.length} retirados · ${data.kept.length.toLocaleString('es-MX')} para envío · Importe para envío: ${money(data.keptCents)}`:'Carga la carpeta o selecciona el TXT ORIGINAL y el Excel Sin Descuentos.'}</div>
  <div className="order-files-body"><div className="panel order-files-summary"><h2>Resumen de confronta</h2>{data?<>
   <p><strong>Original:</strong> {data.original}</p><p><strong>Exclusiones:</strong> {data.exclusions}</p><p>Importe original: <b>{money(data.totalCents)}</b></p><p>Importe retirado: <b>{money(data.removedCents)}</b></p><p>Importe para envío: <b>{money(data.keptCents)}</b></p>
   <p>{data.unmatched.length} combinaciones de exclusión no aparecen en el original.</p><p>{data.duplicates} combinaciones repetidas en exclusiones, aplicadas una sola vez.</p>
   <p>El Excel incluye el resultado en la primera pestaña y los registros retirados en «confronta», como tu ejemplo.</p>
   <details><summary>Exclusiones sin coincidencia</summary><div className="order-files-scroll">{data.unmatched.map(r=><p key={r.key}>{r.rfc} · {r.concept}</p>)}</div></details>
  </>:<p>Los resultados anteriores que estén en la carpeta se omiten. Los archivos se procesan en este dispositivo.</p>}</div>
  <div className="panel order-files-preview"><div className="order-files-actions"><button aria-pressed={tab==='kept'} onClick={()=>{setTab('kept');setPage(0);}}>Para envío ({data?.kept.length||0})</button><button aria-pressed={tab==='removed'} onClick={()=>{setTab('removed');setPage(0);}}>Retirados ({data?.removed.length||0})</button></div>
   <div className="order-files-scroll"><table><thead><tr>{thirdPartyColumns.map((c,i)=><th key={i}>{c}</th>)}</tr></thead><tbody>{rows.slice(page*100,(page+1)*100).map((r,i)=><tr key={i}><td>{r.rfc}</td><td>{r.concept}</td><td>{r.indicator}</td><td>{r.from}</td><td>{r.to}</td><td>{r.amount}</td></tr>)}</tbody></table></div>
   <div className="order-files-pagination"><button disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</button><span>{rows.length?`${page*100+1}–${Math.min((page+1)*100,rows.length)} de ${rows.length}`:'0 registros'}</span><button disabled={(page+1)*100>=rows.length} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div>
  </div></div>
 </section>;
}
