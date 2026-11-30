-- Organisational labels only; this does not change roles or access policies.
begin;
alter table "fup-sep".v3_accounts
  add column if not exists area text not null default 'Nómina';
alter table "fup-sep".v3_accounts drop constraint if exists v3_accounts_area_check;
alter table "fup-sep".v3_accounts add constraint v3_accounts_area_check
  check (area in ('Nómina', 'Trámites', 'Niveles', 'Auditoría', 'Validación'));
notify pgrst, 'reload schema';
commit;
