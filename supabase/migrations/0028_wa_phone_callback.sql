-- 0028 — номер телефона в черновиках WhatsApp, «Zadzwońcie do mnie»
-- и напоминание офису о черновиках, по которым клиент так и не написал.
--
-- До этого черновик «Napisz na WhatsApp» приходил без контактов: если человек
-- передумал, WhatsApp не открылся или чат закрыли, не отправив сообщение, —
-- заявка висела в панели без единого способа связаться. Теперь сайт
-- спрашивает номер (обязательно), и:
--   • в панели у черновика номер, кнопки «Zadzwoń» и «Napisz» (WhatsApp
--     с готовым приветствием и кодом), «Przyjmij» без ручного ввода номера;
--   • «Zadzwońcie do mnie» (нет WhatsApp) — пометка `callback` и письмо
--     офису сразу;
--   • черновик с номером, который 20 минут никто не принял, — одно письмо
--     офису «klient mógł nie napisać — odezwij się». Принятый (status ≠ 'wa')
--     или удалённый черновик напоминаний не получает.

alter table public.leads add column if not exists callback boolean not null default false;
-- Когда офису ушло письмо по черновику (перезвонить / напоминание): одно на черновик
alter table public.leads add column if not exists wa_alerted_at timestamptz;

-- ── Черновики для дашборда: + номер, пометка «перезвонить» ─────────────────

create or replace function public.wa_drafts()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.is_office() then '[]'::jsonb
    else coalesce((
      select jsonb_agg(to_jsonb(x) order by x.callback desc, x.created_at desc)
        from (select id, wa_code, order_no, created_at, locale, items, totals, comment, urgent, page,
                     phone, callback, wa_alerted_at
                from public.leads
               where status = 'wa' and created_at > now() - interval '7 days') x
    ), '[]'::jsonb) end
$$;

-- ── Принять черновик: номер из черновика, если офис не вписал другой ─────

create or replace function public.wa_draft_accept(l_id uuid, p_name text, p_phone text, p_address text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare l public.leads; o public.orders; v_phone text;
begin
  if public.is_office() is not true then raise exception 'tylko biuro'; end if;

  select coalesce(nullif(trim(p_phone), ''), phone) into v_phone
    from public.leads where id = l_id and status = 'wa';
  if length(regexp_replace(coalesce(v_phone, ''), '\D', '', 'g')) < 9 then
    raise exception 'phone';
  end if;

  update public.leads set
    name = coalesce(nullif(trim(p_name), ''), 'WhatsApp'),
    phone = v_phone,
    address = coalesce(nullif(trim(p_address), ''), address),
    status = 'new'
   where id = l_id and status = 'wa'
  returning * into l;
  if l is null then raise exception 'draft_not_found'; end if;

  o := public.order_from_lead(l_id);
  update public.orders set source = case when l.callback then 'phone' else 'whatsapp' end where id = o.id;
  return o.id;
end $$;

-- ── Напоминание: черновик с номером, не принятый за 20 минут ──────────────

/** Раз в 5 минут: черновики с номером старше 20 минут (и не старше суток),
 *  которые офис ещё не принял и по которым письма не было, — одно письмо
 *  на черновик. Само письмо собирает функция `lead` (вёрстка писем живёт
 *  там), вызов подписан тем же секретом из vault, что и `lead_mail_hook`. */
create or replace function public.wa_remind_pending()
returns integer
language plpgsql
security definer
set search_path = public, extensions, vault
as $$
declare
  v_url text; v_secret text; r record; n integer := 0;
begin
  select decrypted_secret into v_url    from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'lead_mail_hook';
  if v_url is null or v_secret is null then return 0; end if;

  for r in
    update public.leads set wa_alerted_at = now()
     where status = 'wa' and phone is not null and wa_alerted_at is null
       and created_at < now() - interval '20 minutes'
       and created_at > now() - interval '1 day'
    returning id
  loop
    perform net.http_post(
      url     := v_url || '/functions/v1/lead',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hawk-mail', v_secret),
      body    := jsonb_build_object('waAlert', r.id, 'kind', 'remind'),
      timeout_milliseconds := 15000
    );
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.wa_remind_pending() from public, anon, authenticated;

select cron.unschedule('hawkfix-wa-remind') where exists (select 1 from cron.job where jobname = 'hawkfix-wa-remind');
select cron.schedule('hawkfix-wa-remind', '*/5 * * * *', $$select public.wa_remind_pending()$$);

-- ── Воронка: + «нажал WhatsApp без номера» и «попросил звонок» ───────────

create or replace function public.track_step(p_event text, p_locale text default 'pl')
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_event is null or p_event not in (
    'calc_seen', 'item_add', 'form_start', 'step_where', 'step_send',
    'lead_ok', 'lead_fail', 'wa_draft', 'wa_head', 'wa_page', 'wa_form',
    'wa_phone_miss', 'wa_callback'
  ) then return; end if;
  insert into public.site_funnel (day, event, locale, n)
  values ((now() at time zone 'Europe/Warsaw')::date, p_event,
          case when p_locale in ('pl', 'uk', 'ru', 'en') then p_locale else 'pl' end, 1)
  on conflict (day, event, locale) do update set n = public.site_funnel.n + 1;
end $$;
