-- Area-scoped access for Ordenamiento de datos. Only fup-sep objects are changed.
begin;
alter table "fup-sep".v3_accounts add column if not exists is_super_admin boolean not null default false;
alter table "fup-sep".v3_accounts add column if not exists permissions text[] not null default array['list'];
alter table "fup-sep".v2_batches add column if not exists area text;
update "fup-sep".v2_batches b set area=coalesce(a.area,'Nómina') from "fup-sep".v3_accounts a where a.user_id=b.admin_id and b.area is null;
update "fup-sep".v2_batches set area='Nómina' where area is null;
alter table "fup-sep".v2_batches alter column area set not null;
alter table "fup-sep".v2_batches add constraint v16_batch_area check(area in ('Nómina','Trámites','Niveles','Auditoría','Validación'));
alter table "fup-sep".v3_accounts alter column area drop not null;
update "fup-sep".v3_accounts set permissions=case when role='administrador' then array['setup','list','history','files'] else array['list'] end;
update "fup-sep".v3_accounts set is_super_admin=true,role='administrador',area=null where email='nomina@fup.com';
update "fup-sep".v3_accounts set permissions=array['files'] where username='gerardo yen';
alter table "fup-sep".v3_accounts add constraint v16_account_scope check(
 (is_super_admin and role='administrador' and area is null) or (not is_super_admin and area is not null));
alter table "fup-sep".v3_accounts add constraint v16_permissions check(
 array_position(permissions,null) is null and permissions <@ array['setup','list','history','files']::text[]
 and (role='administrador' or permissions <@ array['list','files']::text[])
 and (not (permissions && array['setup','history']::text[]) or 'list'=any(permissions)));

create or replace function "fup-sep".v16_is_super()
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from "fup-sep".v3_accounts where user_id=auth.uid() and is_super_admin);
$$;
create or replace function "fup-sep".v16_can(p_section text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from "fup-sep".v3_accounts where user_id=auth.uid() and
 (is_super_admin or (p_section=any(permissions) and (role='administrador' or p_section in ('list','files')))));
$$;
create or replace function "fup-sep".v16_manage_batch(p_batch_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from "fup-sep".v2_batches b join "fup-sep".v3_accounts a on a.user_id=auth.uid()
 where b.id=p_batch_id and (a.is_super_admin or (a.role='administrador' and a.area=b.area and 'list'=any(a.permissions))));
$$;
create or replace function "fup-sep".v16_view_batch(p_batch_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select "fup-sep".v16_manage_batch(p_batch_id) or exists(
 select 1 from "fup-sep".v2_batches b join "fup-sep".v3_accounts a on a.user_id=auth.uid()
 join "fup-sep".v2_workers w on w.batch_id=b.id and w.user_id=a.user_id
 where b.id=p_batch_id and a.area=b.area and 'list'=any(a.permissions));
$$;
create or replace function "fup-sep".v2_is_admin()
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from "fup-sep".v3_accounts where user_id=auth.uid() and role='administrador');
$$;
create or replace function "fup-sep".v2_enforce_admin_write()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='v2_batches' then
  if not "fup-sep".v2_is_admin() or not "fup-sep".v16_can('setup') or not exists(
   select 1 from "fup-sep".v3_accounts where user_id=auth.uid() and (is_super_admin or area=new.area))
  then raise exception 'No tienes permiso para preparar lotes en esta área'; end if;
 elsif not "fup-sep".v16_manage_batch(new.batch_id) then raise exception 'Sin permiso para modificar este lote'; end if;
 return new;
end; $$;
create or replace function "fup-sep".v7_link_worker()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 select a.user_id into new.user_id from "fup-sep".v3_accounts a
 join "fup-sep".v2_batches b on b.id=new.batch_id
 where a.email=lower(new.email) and a.role='operador' and a.area=b.area and 'list'=any(a.permissions);
 if new.user_id is null then raise exception 'Selecciona un operador del área con permiso de listado'; end if;
 return new;
end; $$;
create or replace function "fup-sep".v7_enforce_operator_scan()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.actor_id is distinct from auth.uid() or not "fup-sep".v16_view_batch(new.batch_id)
 then raise exception 'Sin permiso para escanear este lote'; end if;
 return new;
end; $$;
create or replace function "fup-sep".v7_keep_admin()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.is_super_admin and (not new.is_super_admin or new.role<>'administrador') then
  perform pg_catalog.pg_advisory_xact_lock(2026,16);
  if (select count(*) from "fup-sep".v3_accounts where is_super_admin)<=1 then raise exception 'Debe quedar un administrador general'; end if;
 end if;
 return new;
end; $$;
drop trigger if exists v7_keep_admin on "fup-sep".v3_accounts;
create trigger v7_keep_admin before update of role,is_super_admin on "fup-sep".v3_accounts for each row execute function "fup-sep".v7_keep_admin();
create or replace function "fup-sep".v8_keep_last_admin()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.is_super_admin then
  perform pg_catalog.pg_advisory_xact_lock(2026,16);
  if (select count(*) from "fup-sep".v3_accounts where is_super_admin)<=1 then raise exception 'No se puede eliminar al último administrador general'; end if;
 end if;
 return old;
end; $$;

drop function "fup-sep".v2_create_batch(text,text,jsonb,jsonb);

create or replace function "fup-sep".v2_create_batch(
  p_file_name text, p_qna text, p_records jsonb, p_workers jsonb, p_area text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_batch uuid;
  v_area text;
  v_worker jsonb;
  v_record jsonb;
  v_user_id uuid;
  v_name text;
  v_email text;
  v_target integer;
  v_token text;
  v_worker_id uuid;
  v_ids uuid[] := '{}';
  v_limits integer[] := '{}';
  v_user_ids uuid[] := '{}';
  v_total integer := 0;
  v_order integer := 0;
  v_position integer := 0;
  v_count integer;
  v_record_count integer;
  v_assignee uuid;
  v_digits text;
  v_i integer;
begin
  if not "fup-sep".v2_is_admin() then raise exception 'Solo una cuenta administradora puede cargar Excel'; end if;
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  if p_file_name is null or length(trim(p_file_name)) not between 1 and 160
    or p_qna is null or p_qna !~ '^[0-9]{4}(0[1-9]|1[0-9]|2[0-4])$'
    or p_records is null or jsonb_typeof(p_records) is distinct from 'array'
    or jsonb_array_length(p_records) not between 1 and 2000
    or octet_length(p_records::text) > 200000
    or p_workers is null or jsonb_typeof(p_workers) is distinct from 'array'
    or jsonb_array_length(p_workers) not between 1 and 50 then
    raise exception 'Datos de lote inválidos';
  end if;
  if not "fup-sep".v16_can('setup') then raise exception 'Sin permiso para preparar lotes'; end if;
  select case when a.is_super_admin then p_area else a.area end into v_area from "fup-sep".v3_accounts a where a.user_id=auth.uid();
  if v_area is null or v_area not in ('Nómina','Trámites','Niveles','Auditoría','Validación') then raise exception 'Selecciona el área del lote'; end if;
  if not "fup-sep".v16_is_super() and p_area is not null and p_area<>v_area then raise exception 'Área no permitida'; end if;
  v_count := jsonb_array_length(p_workers);
  v_record_count := jsonb_array_length(p_records);
  if v_count > v_record_count then raise exception 'Hay más operadores que registros'; end if;
  insert into "fup-sep".v2_batches(admin_id, file_name, qna, area)
  values (auth.uid(), trim(p_file_name), p_qna, v_area) returning id into v_batch;
  for v_worker in select value from jsonb_array_elements(p_workers) as x(value) loop
    v_order := v_order + 1;
    v_user_id := nullif(v_worker->>'userId', '')::uuid;
    select a.name, a.email into v_name, v_email from "fup-sep".v3_accounts a
    where a.user_id = v_user_id and a.role = 'operador' and a.area=v_area and 'list'=any(a.permissions);
    if v_user_id is null or v_name is null or v_user_id = any(v_user_ids) then
      raise exception 'Selecciona operadores diferentes creados en Usuarios';
    end if;
    v_user_ids := array_append(v_user_ids, v_user_id);
    v_target := v_record_count / v_count + case when v_order <= v_record_count % v_count then 1 else 0 end;
    v_total := v_total + v_target;
    v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    insert into "fup-sep".v2_workers(batch_id, token, name, email, user_id, target_count, sort_order)
    values (v_batch, v_token, v_name, v_email, v_user_id, v_target, v_order)
    returning id into v_worker_id;
    v_ids := array_append(v_ids, v_worker_id);
    v_limits := array_append(v_limits, v_total);
  end loop;
  for v_record in
    select value from jsonb_array_elements(p_records) as x(value)
    order by upper(value->>'rfc'), value->>'folio'
  loop
    if jsonb_typeof(v_record->'folio') is distinct from 'string'
      or jsonb_typeof(v_record->'rfc') is distinct from 'string'
      or length(trim(v_record->>'folio')) not between 1 and 30
      or length(trim(v_record->>'rfc')) not between 1 and 30 then
      raise exception 'RFC o folio inválido';
    end if;
    v_digits := substring(trim(v_record->>'folio') from '^[0-9]+');
    if v_digits is null then raise exception 'El folio debe comenzar con números'; end if;
    v_position := v_position + 1;
    v_assignee := null;
    for v_i in 1..array_length(v_ids, 1) loop
      if v_position <= v_limits[v_i] then v_assignee := v_ids[v_i]; exit; end if;
    end loop;
    insert into "fup-sep".v2_records(batch_id, position, folio, folio_digits, rfc, assigned_worker_id)
    values (v_batch, v_position, trim(v_record->>'folio'), v_digits, upper(trim(v_record->>'rfc')), v_assignee);
  end loop;
  return jsonb_build_object('batchId', v_batch, 'qna', p_qna);
end;
$$;

revoke all on function "fup-sep".v2_create_batch(text,text,jsonb,jsonb,text) from public,anon; grant execute on function "fup-sep".v2_create_batch(text,text,jsonb,jsonb,text) to authenticated;

create or replace function "fup-sep".v2_list_batches()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'qna', b.qna, 'area', b.area, 'fileName', b.file_name, 'createdAt', b.created_at,
    'total', (select count(*) from "fup-sep".v2_records r where r.batch_id = b.id),
    'checked', (select count(*) from "fup-sep".v2_records r where r.batch_id = b.id and r.checked_at is not null)
  ) order by b.created_at desc), '[]'::jsonb)
  from "fup-sep".v2_batches b
  where "fup-sep".v16_view_batch(b.id);
$$;

create or replace function "fup-sep".v2_get_batch(p_batch_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_batch "fup-sep".v2_batches%rowtype;
  v_admin boolean;
  v_worker "fup-sep".v2_workers%rowtype;
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  if not "fup-sep".v16_view_batch(p_batch_id) then raise exception 'No tienes acceso a este lote'; end if;
  select * into v_batch from "fup-sep".v2_batches where id = p_batch_id;
  if not found then raise exception 'Lote inexistente'; end if;
  v_admin := "fup-sep".v16_manage_batch(p_batch_id);
  if not v_admin then
    select * into v_worker from "fup-sep".v2_workers
    where batch_id = p_batch_id and user_id = auth.uid();
    if not found then raise exception 'No tienes acceso a este lote'; end if;
  end if;
  return jsonb_build_object(
    'id', v_batch.id, 'area', v_batch.area, 'fileName', v_batch.file_name, 'qna', v_batch.qna,
    'isAdmin', v_admin, 'myWorkerId', case when v_admin then null else v_worker.id end,
    'workers', coalesce((select jsonb_agg(jsonb_build_object(
      'id', w.id, 'name', w.name, 'email', case when v_admin then w.email else null end,
      'target', w.target_count, 'token', case when v_admin then w.token else null end
    ) order by w.sort_order) from "fup-sep".v2_workers w where w.batch_id = v_batch.id), '[]'::jsonb),
    'records', coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'folio', r.folio, 'rfc', r.rfc, 'assignedWorkerId', r.assigned_worker_id,
      'digital', r.digital, 'observation', r.observation, 'checkedAt', r.checked_at,
      'checkedBy', r.checked_by_name, 'source', r.source, 'procedencia', r.procedencia,
      'nivel', r.nivel, 'documentDate', r.document_date
    ) order by r.position) from "fup-sep".v2_records r where r.batch_id = v_batch.id), '[]'::jsonb)
  );
end;
$$;

create or replace function "fup-sep".v2_admin_set_status(
  p_batch_id uuid, p_record_id bigint, p_checked boolean, p_observation text
) returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_record "fup-sep".v2_records%rowtype;
begin
  if not exists (select 1 from "fup-sep".v2_batches where id = p_batch_id and "fup-sep".v16_manage_batch(p_batch_id)) then
    raise exception 'Solo la encargada puede cambiar la casilla manualmente';
  end if;
  if p_checked is null or length(trim(coalesce(p_observation, ''))) not between 5 and 500 then
    raise exception 'Escribe una observación de 5 a 500 caracteres';
  end if;
  select * into v_record from "fup-sep".v2_records
  where id = p_record_id and batch_id = p_batch_id for update;
  if not found then raise exception 'Folio inexistente'; end if;
  if p_checked then
    update "fup-sep".v2_records set checked_at = now(), checked_by = auth.uid(),
      checked_by_name = coalesce(auth.jwt()->>'email', 'Encargada'), source = 'manual'
    where id = p_record_id;
  else
    update "fup-sep".v2_records set checked_at = null, checked_by = null,
      checked_by_name = null, source = null, procedencia = null, nivel = null,
      document_date = null where id = p_record_id;
  end if;
  insert into "fup-sep".v2_events(batch_id, record_id, actor_id, actor_name, action,
    folio, rfc, procedencia, nivel, document_date, observation)
  values (p_batch_id, p_record_id, auth.uid(), coalesce(auth.jwt()->>'email', 'Encargada'),
    case when p_checked then 'manual_mark' else 'manual_unmark' end,
    v_record.folio, v_record.rfc, v_record.procedencia, v_record.nivel,
    v_record.document_date, trim(p_observation));
  return true;
end;
$$;

create or replace function "fup-sep".v2_admin_add_missing(
  p_batch_id uuid, p_folio text, p_rfc text, p_procedencia text, p_nivel text,
  p_document_date date, p_observation text, p_worker_id uuid
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_record_id bigint; v_position integer; v_folio text := trim(coalesce(p_folio, ''));
begin
  if not exists (select 1 from "fup-sep".v2_batches where id = p_batch_id and "fup-sep".v16_manage_batch(p_batch_id)) then
    raise exception 'Solo la encargada puede añadir un documento';
  end if;
  perform 1 from "fup-sep".v2_batches where id = p_batch_id for update;
  if v_folio !~ '^[0-9]{1,12}$' or length(trim(coalesce(p_observation, ''))) not between 5 and 500
    or length(trim(coalesce(p_procedencia, ''))) not between 2 and 60
    or length(trim(coalesce(p_nivel, ''))) not between 2 and 30
    or p_document_date is null or p_document_date < date '1900-01-01'
    or p_document_date > current_date + 366
    or length(trim(coalesce(p_rfc, ''))) > 30 then
    raise exception 'Completa folio, procedencia, nivel, fecha y observación';
  end if;
  if exists (select 1 from "fup-sep".v2_records where batch_id = p_batch_id and folio_digits = v_folio) then
    raise exception 'Ese folio ya existe en este lote';
  end if;
  if p_worker_id is not null and not exists (
    select 1 from "fup-sep".v2_workers where id = p_worker_id and batch_id = p_batch_id
  ) then raise exception 'Persona asignada inválida'; end if;
  select coalesce(max(position), 0) + 1 into v_position
  from "fup-sep".v2_records where batch_id = p_batch_id;
  insert into "fup-sep".v2_records(batch_id, position, folio, folio_digits, rfc,
    assigned_worker_id, digital, observation, checked_at, checked_by, checked_by_name,
    source, procedencia, nivel, document_date)
  values (p_batch_id, v_position, v_folio, v_folio, nullif(upper(trim(coalesce(p_rfc, ''))), ''),
    p_worker_id, false, trim(p_observation), now(), auth.uid(),
    coalesce(auth.jwt()->>'email', 'Encargada'), 'manual_add',
    upper(trim(p_procedencia)), upper(trim(p_nivel)), p_document_date)
  returning id into v_record_id;
  insert into "fup-sep".v2_events(batch_id, record_id, actor_id, actor_name, action,
    folio, rfc, procedencia, nivel, document_date, observation)
  values (p_batch_id, v_record_id, auth.uid(), coalesce(auth.jwt()->>'email', 'Encargada'),
    'manual_add', v_folio, nullif(upper(trim(coalesce(p_rfc, ''))), ''),
    upper(trim(p_procedencia)), upper(trim(p_nivel)), p_document_date, trim(p_observation));
  return jsonb_build_object('recordId', v_record_id);
end;
$$;

create or replace function "fup-sep".v2_search_history(p_query text, p_qna text, p_offset integer default 0)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'qna', b.qna, 'fileName', b.file_name, 'at', e.created_at,
    'action', e.action, 'folio', e.folio, 'rfc', e.rfc, 'actor', e.actor_name,
    'procedencia', e.procedencia, 'nivel', e.nivel, 'documentDate', e.document_date,
    'observation', e.observation
  ) order by e.created_at desc), '[]'::jsonb)
  from (select ev.* from "fup-sep".v2_events ev
    join "fup-sep".v2_batches batch on batch.id = ev.batch_id
    where "fup-sep".v16_manage_batch(batch.id) and "fup-sep".v16_can('history')
      and (p_qna is null or p_qna = '' or batch.qna = p_qna)
      and (coalesce(p_query, '') = '' or ev.folio ilike '%' || p_query || '%'
        or ev.actor_name ilike '%' || p_query || '%'
        or coalesce(ev.rfc, '') ilike '%' || p_query || '%')
    order by ev.created_at desc, ev.id desc limit 200 offset greatest(coalesce(p_offset, 0), 0)) e
  join "fup-sep".v2_batches b on b.id = e.batch_id;
$$;

create or replace function "fup-sep".v14_correct_document(
 p_batch_id uuid, p_record_id bigint, p_procedencia text, p_nivel text,
 p_document_date date, p_observation text, p_expected jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
declare r "fup-sep".v2_records%rowtype; actor text;
 src text := upper(trim(coalesce(p_procedencia,''))); lvl text := upper(trim(coalesce(p_nivel,'')));
begin
 if not exists(select 1 from "fup-sep".v2_batches where id=p_batch_id and "fup-sep".v16_manage_batch(p_batch_id)) then
   raise exception 'Solo el administrador del lote puede corregir documentos'; end if;
 if src not in ('ESTATAL','FEDERAL','MUNICIPAL') or lvl not in ('PREE','PRIMARIAE','SECUNDARIA','BASICA B','ADGE','FISICAE','PREPARATORIA')
   or p_document_date is null or p_document_date < date '1900-01-01' or p_document_date > current_date+366
   or length(trim(coalesce(p_observation,''))) not between 5 and 500 then raise exception 'Revisa los datos y escribe el motivo de la corrección'; end if;
 select * into r from "fup-sep".v2_records where id=p_record_id and batch_id=p_batch_id for update;
 if not found or r.checked_at is null then raise exception 'El documento debe estar revisado'; end if;
 if p_expected is distinct from jsonb_build_object('procedencia',r.procedencia,'nivel',r.nivel,'documentDate',r.document_date) then
   raise exception 'El documento cambió. Cierra, actualiza el listado y vuelve a intentarlo'; end if;
 if r.procedencia is not distinct from src and r.nivel is not distinct from lvl and r.document_date is not distinct from p_document_date then
   raise exception 'No hay cambios que guardar'; end if;
 select name into actor from "fup-sep".v3_accounts where user_id=auth.uid();
 update "fup-sep".v2_records set procedencia=src,nivel=lvl,document_date=p_document_date where id=r.id;
 insert into "fup-sep".v2_events(batch_id,record_id,actor_id,actor_name,action,folio,rfc,procedencia,nivel,document_date,observation)
 values(p_batch_id,r.id,auth.uid(),coalesce(actor,'Administrador'),'correction',r.folio,r.rfc,src,lvl,p_document_date,
   format('Antes: %s | %s | %s. Después: %s | %s | %s. Motivo: %s',coalesce(r.procedencia,'—'),coalesce(r.nivel,'—'),coalesce(r.document_date::text,'—'),src,lvl,p_document_date,trim(p_observation)));
 return true;
end; $$;

create or replace function "fup-sep".v2_scan_document(
  p_batch_id uuid, p_folio text, p_procedencia text, p_nivel text, p_document_date date
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_record "fup-sep".v2_records%rowtype;
  v_actor_name text;
  v_role text;
  v_count integer;
  v_folio text := trim(coalesce(p_folio, ''));
  v_procedencia text := upper(trim(coalesce(p_procedencia, '')));
  v_nivel text := upper(trim(coalesce(p_nivel, '')));
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  select a.name, a.role into v_actor_name, v_role from "fup-sep".v3_accounts a
  where a.user_id = auth.uid() and a.role in ('operador', 'administrador');
  if v_actor_name is null then raise exception 'Cuenta sin permiso para registrar escaneos'; end if;
  if not "fup-sep".v16_view_batch(p_batch_id) then raise exception 'No tienes permiso para escanear este lote'; end if;
  if v_folio !~ '^[0-9]{1,12}$' or length(v_procedencia) not between 2 and 60
    or length(v_nivel) not between 2 and 30
    or p_document_date is null or p_document_date < date '1900-01-01'
    or p_document_date > current_date + 366 then
    raise exception 'El recuadro debe tener procedencia, nivel, folio y fecha válidos';
  end if;
  select count(*) into v_count from "fup-sep".v2_records
  where batch_id = p_batch_id and folio_digits = v_folio and digital;
  if v_count = 0 then raise exception 'El folio no existe en el Excel. Avisa a la encargada para añadirlo con observación'; end if;
  if v_count > 1 then raise exception 'Folio repetido en el Excel. La encargada debe revisar el RFC'; end if;
  select * into v_record from "fup-sep".v2_records
  where batch_id = p_batch_id and folio_digits = v_folio and digital for update;
  if v_record.checked_at is not null then
    return jsonb_build_object('status', 'already', 'folio', v_record.folio,
      'rfc', v_record.rfc, 'checkedBy', v_record.checked_by_name);
  end if;
  update "fup-sep".v2_records set checked_at = now(), checked_by = auth.uid(),
    checked_by_name = v_actor_name, source = 'scan', procedencia = v_procedencia,
    nivel = v_nivel, document_date = p_document_date where id = v_record.id;
  insert into "fup-sep".v2_events(batch_id, record_id, actor_id, actor_name, action,
    folio, rfc, procedencia, nivel, document_date)
  values (p_batch_id, v_record.id, auth.uid(), v_actor_name,
    'scan', v_record.folio, v_record.rfc, v_procedencia, v_nivel, p_document_date);
  return jsonb_build_object('status', 'new',
    'folio', v_record.folio, 'rfc', v_record.rfc, 'checkedBy', v_actor_name);
end;
$$;

create or replace function "fup-sep".v10_issue_device_pair()
returns text language plpgsql security definer set search_path = '' as $$
declare v_token text;
begin
  if auth.uid() is null or not exists (
    select 1 from "fup-sep".v3_accounts
    where user_id = auth.uid() and role in ('operador', 'administrador')
  ) then raise exception 'Inicia sesión en una cuenta FUP para abrir tu QR'; end if;
  if not "fup-sep".v16_can('list') then raise exception 'No tienes permiso para escanear'; end if;
  delete from "fup-sep".v10_device_pairs where user_id = auth.uid() or expires_at < now();
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into "fup-sep".v10_device_pairs(token_hash,user_id,expires_at)
  values (encode(extensions.digest(v_token,'sha256'),'hex'),auth.uid(),now() + interval '2 minutes');
  return v_token;
end;
$$;

create or replace function "fup-sep".v2_claim_worker(p_token text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_worker "fup-sep".v2_workers%rowtype;
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  if not exists (select 1 from "fup-sep".v3_accounts where user_id = auth.uid()) then
    raise exception 'La encargada debe crear tu cuenta antes de usar el QR';
  end if;
  select * into v_worker from "fup-sep".v2_workers where token = p_token;
  if not found then raise exception 'QR de acceso inválido'; end if;
  if lower(coalesce(auth.jwt()->>'email', '')) <> v_worker.email then
    raise exception 'Este QR corresponde a otro correo';
  end if;
  if v_worker.user_id is not null and v_worker.user_id <> auth.uid() then
    raise exception 'Este puesto ya pertenece a otra cuenta';
  end if;
  if not "fup-sep".v16_view_batch(v_worker.batch_id) then raise exception 'No tienes acceso a este lote'; end if;
  update "fup-sep".v2_workers set user_id = auth.uid() where id = v_worker.id;
  return jsonb_build_object('batchId', v_worker.batch_id, 'workerId', v_worker.id, 'name', v_worker.name);
end;
$$;

create or replace function "fup-sep".v8_transfer_batches(p_from uuid, p_to uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.role() <> 'service_role' then raise exception 'Acceso denegado'; end if;
  if p_from = p_to or not exists (
    select 1 from "fup-sep".v3_accounts where user_id = p_to and is_super_admin
  ) then raise exception 'Administrador de destino inválido'; end if;
  update "fup-sep".v2_batches set admin_id = p_to where admin_id = p_from;
end;
$$;

revoke all on function "fup-sep".v16_is_super() from public,anon; grant execute on function "fup-sep".v16_is_super() to authenticated;

revoke all on function "fup-sep".v16_can(text) from public,anon; grant execute on function "fup-sep".v16_can(text) to authenticated;

revoke all on function "fup-sep".v16_manage_batch(uuid) from public,anon; grant execute on function "fup-sep".v16_manage_batch(uuid) to authenticated;

revoke all on function "fup-sep".v16_view_batch(uuid) from public,anon; grant execute on function "fup-sep".v16_view_batch(uuid) to authenticated;

revoke all on function "fup-sep".create_room(text,jsonb) from public,anon,authenticated;

revoke all on function "fup-sep".get_room(text) from public,anon,authenticated;

revoke all on function "fup-sep".set_mark(text,integer,boolean) from public,anon,authenticated;

revoke all on function "fup-sep".clear_marks(text) from public,anon,authenticated;

commit;
notify pgrst,'reload schema';
