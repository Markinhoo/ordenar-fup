export const rejectionColumns = ['REG.FED.CAUS.', 'NOMBRE', 'T.MOV.', 'CVE.', 'IMPORTE', 'DESDE', 'HASTA', 'OBSERVACION'];
export function decodeReport(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}
export function parseRejections(name, text) {
  const records = [], invalid = [], sections = [];
  let section = null;
  for (const [index, raw] of text.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
    const line = raw.trim();
    const qna = line.match(/QNA\.PROC:\s*(\d{6})/i);
    if (qna) { section = { qna: qna[1], company: '', declared: null, count: 0 }; sections.push(section); }
    const company = line.match(/DESCUENTOS DE\s+['"]?(.*?)['"]?\s+RECHAZADOS/i);
    if (company && section) section.company = company[1];
    const total = line.match(/^Registros:\s*([\d,]+)/i);
    if (total && section) section.declared = Number(total[1].replaceAll(',', ''));
    if (!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}(?:\s|$)/i.test(line)) continue;
    const match = line.match(/^([A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3})\s+(.*?)\s+(\S+)\s+(\S+)\s+(-?[\d,]+\.\d{2})\s+(\d{6})\s+(\d{6})\s*(.*)$/i);
    if (!match) { invalid.push(index + 1); continue; }
    const row = match.slice(1); row[4] = Number(row[4].replaceAll(',', ''));
    records.push(row); if (section) section.count++;
  }
  return { name, records, sections, invalid, recognized: sections.length > 0 || records.length > 0,
    declared: sections.length && sections.every(s => s.declared !== null) ? sections.reduce((n,s) => n+s.declared,0) : null };
}
const key = row => JSON.stringify(row);
export function prepareReports(reports) {
  // Exclude an aggregate only when its entire multiset is already covered by individual reports.
  const singles = reports.filter(r => r.sections.length <= 1);
  const counts = new Map();
  for (const r of singles) for (const row of r.records) counts.set(key(row), (counts.get(key(row)) || 0)+1);
  return [...reports].sort((a,b)=>a.name.localeCompare(b.name,'es')).map(r => {
    const available = new Map(counts);
    const aggregate = r.sections.length > 1 && r.records.length > 0 && r.records.every(row => {
      const k=key(row), n=available.get(k)||0; available.set(k,n-1); return n>0;
    });
    return { ...r, included: r.recognized && !aggregate, aggregate };
  });
}
export function combineRejections(reports) {
  return reports.filter(r=>r.included).flatMap(r=>r.records).sort((a,b)=>a[3].localeCompare(b[3],'es',{numeric:true}) || a[0].localeCompare(b[0],'es'));
}

export function rejectionAmount(rows) {
  return rows.reduce((cents, row) => cents + Math.round(row[4] * 100), 0) / 100;
}
