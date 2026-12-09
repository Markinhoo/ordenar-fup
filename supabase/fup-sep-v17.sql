-- Area administrators can receive assignments and record manual reviews.
begin;
create or replace function "fup-sep".v7_link_worker()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 select a.user_id into new.user_id from "fup-sep".v3_accounts a
 join "fup-sep".v2_batches b on b.id=new.batch_id
 where a.email=lower(new.email) and a.role in ('operador','administrador') and a.area=b.area and 'list'=any(a.permissions);
 if new.user_id is null then raise exception 'Selecciona una persona del área con permiso de listado'; end if;
 return new;
end; $$;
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
  if v_count > v_record_count then raise exception 'Hay más personas que registros'; end if;
  insert into "fup-sep".v2_batches(admin_id, file_name, qna, area)
  values (auth.uid(), trim(p_file_name), p_qna, v_area) returning id into v_batch;
  for v_worker in select value from jsonb_array_elements(p_workers) as x(value) loop
    v_order := v_order + 1;
    v_user_id := nullif(v_worker->>'userId', '')::uuid;
    select a.name, a.email into v_name, v_email from "fup-sep".v3_accounts a
    where a.user_id = v_user_id and a.role in ('operador','administrador') and a.area=v_area and 'list'=any(a.permissions);
    if v_user_id is null or v_name is null or v_user_id = any(v_user_ids) then
      raise exception 'Selecciona personas diferentes creados en Usuarios';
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
create or replace function "fup-sep".v2_admin_set_status(
  p_batch_id uuid, p_record_id bigint, p_checked boolean, p_observation text
) returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_record "fup-sep".v2_records%rowtype; v_name text;
begin
  if not exists (select 1 from "fup-sep".v2_batches where id = p_batch_id and "fup-sep".v16_manage_batch(p_batch_id)) then
    raise exception 'Solo la encargada puede cambiar la casilla manualmente';
  end if;
  if p_checked is null or length(trim(coalesce(p_observation, ''))) not between 1 and 500 then
    raise exception 'Escribe una observación de 1 a 500 caracteres';
  end if;
  select * into v_record from "fup-sep".v2_records
  where id = p_record_id and batch_id = p_batch_id for update;
  if not found then raise exception 'Folio inexistente'; end if;
  select name into v_name from "fup-sep".v3_accounts where user_id=auth.uid();
  if p_checked then
    update "fup-sep".v2_records set checked_at = now(), checked_by = auth.uid(),
      checked_by_name = coalesce(v_name, 'Administrador'), source = 'manual', observation = trim(p_observation)
    where id = p_record_id;
  else
    update "fup-sep".v2_records set checked_at = null, checked_by = null,
      checked_by_name = null, source = null, procedencia = null, nivel = null,
      document_date = null, observation = trim(p_observation) where id = p_record_id;
  end if;
  insert into "fup-sep".v2_events(batch_id, record_id, actor_id, actor_name, action,
    folio, rfc, procedencia, nivel, document_date, observation)
  values (p_batch_id, p_record_id, auth.uid(), coalesce(v_name, 'Administrador'),
    case when p_checked then 'manual_mark' else 'manual_unmark' end,
    v_record.folio, v_record.rfc, v_record.procedencia, v_record.nivel,
    v_record.document_date, trim(p_observation));
  return true;
end;
$$;
create or replace function "fup-sep".v17_set_observation(p_batch_id uuid, p_record_id bigint, p_observation text)
returns boolean language plpgsql security definer set search_path='' as $$
declare r "fup-sep".v2_records%rowtype; v_name text;
begin
 if not "fup-sep".v16_manage_batch(p_batch_id) then raise exception 'Sin permiso para modificar este lote'; end if;
 if length(trim(coalesce(p_observation,''))) not between 1 and 500 then raise exception 'Escribe una observación de 1 a 500 caracteres'; end if;
 select * into r from "fup-sep".v2_records where id=p_record_id and batch_id=p_batch_id for update;
 if not found then raise exception 'Folio inexistente'; end if;
 select name into v_name from "fup-sep".v3_accounts where user_id=auth.uid();
 update "fup-sep".v2_records set observation=trim(p_observation) where id=r.id;
 insert into "fup-sep".v2_events(batch_id,record_id,actor_id,actor_name,action,folio,rfc,observation)
 values(p_batch_id,r.id,auth.uid(),v_name,'correction',r.folio,r.rfc,'Observación: '||trim(p_observation));
 return true;
end; $$;
revoke all on function "fup-sep".v17_set_observation(uuid,bigint,text) from public,anon;
grant execute on function "fup-sep".v17_set_observation(uuid,bigint,text) to authenticated;
notify pgrst, 'reload schema';
commit;
