export const sectionOptions = [
  ['setup', 'Preparar lote y Excel'], ['list', 'Listado y avance'],
  ['history', 'Bitácora por QNA'], ['files', 'Descuentos rechazados'], ['thirdParties', 'Terceros no institucionales'],
];
export const roleLabels = { superadmin: 'Administrador general', administrador: 'Administrador de área', operador: 'Operador de área' };
export function defaultPermissions(role) { return role === 'operador' ? ['list'] : sectionOptions.map(([id]) => id); }
export function canAccess(account, section) {
  if (!account) return false;
  if (account.isSuperAdmin) return true;
  if (section === 'users') return false;
  if (['setup','history'].includes(section) && account.role !== 'administrador') return false;
  return account.permissions?.includes(section) === true;
}
export function firstSection(account) { return ['setup','list','files','thirdParties','history','users'].find(s=>canAccess(account,s)) || 'none'; }
