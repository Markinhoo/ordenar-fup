export const thirdPartyColumns = ['rfc', 'concepto', 'indicador', 'qna', 'qna', 'cantidad'];
const rfcPattern = /^[A-ZÑ&]{4}\d{6}[A-Z0-9]{3}$/;
const normalize = value => String(value ?? '').trim().toUpperCase();
export function pairKey(rfc, concept) {
  const a = normalize(rfc), b = normalize(concept);
  if (!rfcPattern.test(a) || !/^[A-Z0-9]{1,2}$/.test(b)) throw new Error('RFC o concepto inválido.');
  return a + '|' + b.padStart(2, '0');
}
export function readExclusions(sheets) {
  const entries = [], seen = new Set(); let duplicates = 0, found = false;
  for (const sheet of sheets) {
    const header = sheet.rows.findIndex(row => row.some(v => normalize(v).replace(/[^A-Z]/g, '') === 'RFC') && row.some(v => normalize(v) === 'CONCEPTO'));
    if (header < 0) continue;
    found = true;
    const columns = sheet.rows[header];
    const ri = columns.findIndex(v => normalize(v).replace(/[^A-Z]/g, '') === 'RFC');
    const ci = columns.findIndex(v => normalize(v) === 'CONCEPTO');
    sheet.rows.slice(header + 1).forEach((row, index) => {
      if (!normalize(row[ri]) && !normalize(row[ci])) return;
      let key;
      try { key = pairKey(row[ri], row[ci]); }
      catch { throw new Error(sheet.name + ': revisa RFC y concepto en la fila ' + (header + index + 2)); }
      if (seen.has(key)) duplicates++; else { seen.add(key); entries.push({key, rfc:normalize(row[ri]), concept:normalize(row[ci])}); }
    });
  }
  if (!found || !entries.length) throw new Error('El Excel debe tener columnas R. F. C. y CONCEPTO con datos.');
  return {entries, duplicates};
}
export function parseThirdPartyTxt(bytes) {
  let text;
  try { text = new TextDecoder('utf-8', {fatal:true}).decode(bytes); }
  catch { text = new TextDecoder('windows-1252').decode(bytes); }
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  if (lines.at(-1) === '') lines.pop();
  if (!lines.length || lines.length > 200000) throw new Error('El TXT debe tener entre 1 y 200,000 registros.');
  return lines.map((raw, index) => {
    const rfc=raw.slice(0,13), concept=raw.slice(13,15), indicator=raw.slice(15,16), from=raw.slice(16,22), to=raw.slice(22,28), amount=raw.slice(28);
    if (raw.length !== 38 || !rfcPattern.test(rfc) || !/^[A-Z0-9]{2}$/.test(concept) || !/^[A-Z]$/.test(indicator) || !/^\d{4}(0[1-9]|1\d|2[0-4])$/.test(from) || !/^\d{4}(0[1-9]|1\d|2[0-4])$/.test(to) || !/^\d{7}\.\d{2}$/.test(amount)) throw new Error('Línea ' + (index+1) + ': formato inválido. Se esperan RFC, concepto, indicador, dos QNA e importe en 38 caracteres.');
    return {raw,rfc,concept,indicator,from,to,amount,key:pairKey(rfc,concept),cents:Number(amount.replace('.',''))};
  });
}
export function confrontThirdParties(records, exclusions) {
  const keys = new Set(exclusions.entries.map(e=>e.key)), matched = new Set(), kept=[], removed=[];
  for (const row of records) { if (keys.has(row.key)) { removed.push(row); matched.add(row.key); } else kept.push(row); }
  const sum = rows => rows.reduce((total,row)=>total+row.cents,0);
  return {kept,removed,unmatched:exclusions.entries.filter(e=>!matched.has(e.key)), duplicates:exclusions.duplicates,
    total:records.length, keptCents:sum(kept), removedCents:sum(removed), totalCents:sum(records)};
}
export function thirdPartyTxt(result) {
  const text=result.kept.map(r=>r.raw).join('\r\n');
  // The receiving system uses the legacy single-byte layout, without BOM or final newline.
  return Uint8Array.from(text, ch=>ch.charCodeAt(0));
}
export function thirdPartyRows(records, removed=false) {
  return records.map(r=>[r.rfc,/^[1-9]\d$/.test(r.concept)?Number(r.concept):r.concept,r.indicator,Number(r.from),Number(r.to),removed?r.cents/100:r.amount,...(removed?[r.rfc+r.concept,r.rfc+r.concept]:[])]);
}
export function thirdPartyBaseName(name) { return name.replace(/\.txt$/i,'').replace(/\s+ORIGINAL$/i,'').trim(); }
export function chooseThirdPartyInputs(files) {
 const originals=files.filter(f=>/TERCEROS.*NO.*INSTITUCIONALES.*ORIGINAL\.txt$/i.test(f.name));
 const exclusions=files.filter(f=>/^Sin Descuentos Terceros No Institucionales.*\.xlsx$/i.test(f.name) && !f.name.startsWith('~$'));
 if(originals.length!==1 || exclusions.length!==1) throw new Error('Selecciona una carpeta con un solo TXT ORIGINAL y un solo Excel Sin Descuentos Terceros No Institucionales.');
 return {original:originals[0], exclusions:exclusions[0]};
}
