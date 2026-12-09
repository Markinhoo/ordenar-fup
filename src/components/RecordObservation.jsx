import { useState } from 'react';
import { rpc } from '../lib/api';

export default function RecordObservation({ record, batchId, editable, onRefresh, onMessage }) {
  const [note, setNote] = useState(record.observation || '');
  const [busy, setBusy] = useState(false);
  async function save(event) {
    event.preventDefault();
    if (busy || !note.trim()) return;
    setBusy(true);
    try {
      await rpc('v17_set_observation', { p_batch_id: batchId, p_record_id: record.id, p_observation: note.trim() });
      onMessage('Observación guardada.');
      await onRefresh(true);
    } catch (error) { onMessage(error.message, true); }
    finally { setBusy(false); }
  }
  if (!editable) return record.observation || '—';
  return <form onSubmit={save} className="record-observation">
    <textarea aria-label={`Observación del folio ${record.folio}`} placeholder="Ej. No se encontró en físico" value={note} onChange={event => setNote(event.target.value)} maxLength={500} rows={2} disabled={busy} />
    {note.trim() !== (record.observation || '') && <button disabled={busy || !note.trim()}>{busy ? 'Guardando…' : 'Guardar observación'}</button>}
  </form>;
}
