-- The website lets an owner undo a payment that was already confirmed: a wrong amount, or a mistaken
-- approval (docs/specs/2026-12-26-wa-task-14-release/spec.md). decide_payment already allowed it; new
-- here: money taken from the deposit at move-out can't be undone, because the settlement counts on it.
create or replace function public.decide_payment(p_payment_id uuid, p_confirm boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.payments;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v from public.payments where id = p_payment_id for update;
  if v.id is null then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v.org_id);
  if p_confirm then
    if v.status <> 'pending' then
      raise exception 'This payment is already decided' using errcode = '22023';
    end if;
    update public.payments
       set status = 'confirmed', decided_by = auth.uid(), decided_at = now()
     where id = v.id;
    perform public.write_audit(v.org_id, 'payment.confirmed', 'payments', v.id);
  else
    if v.status = 'rejected' then
      raise exception 'This payment is already marked as not received' using errcode = '22023';
    end if;
    if v.method = 'deposit' then
      raise exception 'Money taken from the deposit at move-out can''t be undone' using errcode = '22023';
    end if;
    if v_reason is null then
      raise exception 'Say why it isn''t accepted' using errcode = '22023';
    end if;
    update public.payments
       set status = 'rejected', decided_by = auth.uid(), decided_at = now(), reject_reason = left(v_reason, 200)
     where id = v.id;
    perform public.write_audit(v.org_id, 'payment.rejected', 'payments', v.id,
      jsonb_build_object('was', v.status));
  end if;
end;
$$;
