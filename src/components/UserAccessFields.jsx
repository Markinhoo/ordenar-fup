import { userAreas } from '../lib/userAreas';
import { defaultPermissions, roleLabels, sectionOptions } from '../lib/access';
export default function UserAccessFields({ role, area, permissions, onChange, own = false }) {
  const general = role === 'superadmin';
  function toggle(id, checked) {
    let next = checked ? [...permissions, id] : permissions.filter(p=>p!==id);
    if (checked && ['setup','history'].includes(id)) next.push('list');
    if (!checked && id === 'list') next=next.filter(p=>!['setup','history'].includes(p));
    onChange({role,area,permissions:[...new Set(next)]});
  }
  return <>
    <label>Tipo de acceso<select value={role} disabled={own} onChange={e=>onChange({role:e.target.value,area:e.target.value==='superadmin'?null:(area||'Nómina'),permissions:defaultPermissions(e.target.value)})}>
      {Object.entries(roleLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select></label>
    {general ? <p>Acceso a todas las áreas y administración de usuarios. Sin área asignada.</p> : <label>Área<select value={area||'Nómina'} onChange={e=>onChange({role,area:e.target.value,permissions})}>{userAreas.map(item=><option key={item}>{item}</option>)}</select></label>}
    {!general && <fieldset className="user-section-permissions"><legend>Secciones permitidas</legend>{sectionOptions.filter(([id])=>role==='administrador'||['list','files','thirdParties'].includes(id)).map(([id,label])=><label key={id}><input type="checkbox" checked={permissions.includes(id)} onChange={e=>toggle(id,e.target.checked)}/>{label}</label>)}<small>Solo el administrador general puede gestionar usuarios.</small></fieldset>}
  </>;
}
