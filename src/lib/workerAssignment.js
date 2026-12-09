export function assignmentCount(value, total) {
  return Math.max(0, Math.min(50, total || 50, Math.floor(Number(value) || 0)));
}
export function eligibleWorkers(users, area) {
  return users.filter(user => ['operador', 'administrador'].includes(user.role) && user.area === area && user.permissions?.includes('list'));
}
export function availableWorkers(users, selected, count, index) {
  return users.filter(user => user.id === selected[index] || !selected.slice(0, count).includes(user.id));
}
export function completeAssignment(selected, count, users) {
  const ids = Array.from({length: count}, (_, index) => selected[index]);
  return count > 0 && ids.every(id => users.some(user => user.id === id)) && new Set(ids).size === count;
}
