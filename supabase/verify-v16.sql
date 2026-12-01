-- Run after v16. All test changes are rolled back, including temporary batches.
begin;
do $$
declare general_id uuid; area_admin uuid; operator_id uuid; gerardo uuid; b1 uuid; b2 uuid; result jsonb;
begin
 select user_id into general_id from "fup-sep".v3_accounts where email='nomina@fup.com' and is_super_admin and area is null;
 select user_id into area_admin from "fup-sep".v3_accounts where username='stehpania morales';
 select user_id into operator_id from "fup-sep".v3_accounts where username='dulce rocha';
 select user_id into gerardo from "fup-sep".v3_accounts where username='gerardo yen';
 if general_id is null or area_admin is null or operator_id is null or gerardo is null then raise exception 'Missing verification accounts'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',general_id,'role','authenticated')::text,true);
 result := "fup-sep".v2_create_batch('PRUEBA TRANSACCIONAL','202624','[{"folio":"999990001","rfc":"AAAA900101AA1"}]',jsonb_build_array(jsonb_build_object('userId',operator_id)),'Nómina');
 b1 := (result->>'batchId')::uuid;
 update "fup-sep".v3_accounts set area='Trámites' where user_id=operator_id;
 result := "fup-sep".v2_create_batch('PRUEBA TRANSACCIONAL','202624','[{"folio":"999990002","rfc":"BBBB900101BB2"}]',jsonb_build_array(jsonb_build_object('userId',operator_id)),'Trámites');
 b2 := (result->>'batchId')::uuid;
 if not "fup-sep".v16_manage_batch(b1) or not "fup-sep".v16_manage_batch(b2) then raise exception 'General scope failed'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',area_admin,'role','authenticated')::text,true);
 if not "fup-sep".v16_manage_batch(b1) or "fup-sep".v16_view_batch(b2) or "fup-sep".v16_can('users') then raise exception 'Area admin isolation failed'; end if;
 begin perform "fup-sep".v2_get_batch(b2); raise exception 'Cross area read allowed'; exception when others then if sqlerrm='Cross area read allowed' then raise; end if; end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',operator_id,'role','authenticated')::text,true);
 if "fup-sep".v16_view_batch(b1) or not "fup-sep".v16_view_batch(b2) or "fup-sep".v16_manage_batch(b2) then raise exception 'Operator isolation failed'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',gerardo,'role','authenticated')::text,true);
 if "fup-sep".v16_can('list') or not "fup-sep".v16_can('files') or "fup-sep".v2_list_batches()<>'[]'::jsonb then raise exception 'Files only access failed'; end if;
end; $$;
rollback;
select 'Permisos por área y secciones verificados; cambios de prueba revertidos' as resultado;
