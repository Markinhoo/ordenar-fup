-- Add the dedicated local-file reconciliation section without granting batch access.
begin;
alter table "fup-sep".v3_accounts drop constraint v16_permissions;
alter table "fup-sep".v3_accounts add constraint v16_permissions check(
 array_position(permissions,null) is null and permissions <@ array['setup','list','history','files','thirdParties']::text[]
 and (role='administrador' or permissions <@ array['list','files','thirdParties']::text[])
 and (not (permissions && array['setup','history']::text[]) or 'list'=any(permissions)));
create or replace function "fup-sep".v16_can(p_section text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from "fup-sep".v3_accounts where user_id=auth.uid() and
 (is_super_admin or (p_section=any(permissions) and (role='administrador' or p_section in ('list','files','thirdParties')))));
$$;
update "fup-sep".v3_accounts set permissions=array_append(permissions,'thirdParties')
where username='gerardo yen' and not ('thirdParties'=any(permissions));
notify pgrst, 'reload schema';
commit;
