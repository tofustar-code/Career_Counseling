-- 두부쌤 진로상담방 추가 기능 마이그레이션 (기존 데이터 및 교사 계정 보존)
create extension if not exists pgcrypto;

alter table public.counseling_bookings
  add column if not exists manage_token_hash text;
alter table public.counseling_bookings
  add column if not exists pre_answers jsonb not null default '{}'::jsonb;

-- 1) 학생용 별도 페이지(check.html)에서 예약번호 + 비밀번호로 본인 예약 확인 및 확인증 출력하는 보안 RPC
create or replace function public.get_counseling_booking_by_token(
  p_booking_id uuid,
  p_manage_token text
)
returns table(
  booking_id uuid,
  applicant_type text,
  entry_year int,
  grade text,
  class_no text,
  student_no text,
  applicant_name text,
  student_name text,
  phone text,
  topic text,
  status text,
  slot_date date,
  start_time time,
  end_time time,
  created_at timestamptz
)
language plpgsql security definer set search_path=public,extensions
as $$
begin
  return query
  select
    b.id,
    b.applicant_type,
    b.entry_year,
    b.grade,
    b.class_no,
    b.student_no,
    b.applicant_name,
    b.student_name,
    b.phone,
    b.topic,
    b.status,
    s.slot_date,
    s.start_time,
    s.end_time,
    b.created_at
  from public.counseling_bookings b
  join public.counseling_slots s on s.id = b.slot_id
  where b.id = p_booking_id
    and b.manage_token_hash is not null
    and b.manage_token_hash = encode(extensions.digest(coalesce(p_manage_token,''), 'sha256'), 'hex');
end $$;
revoke all on function public.get_counseling_booking_by_token(uuid,text) from public;
grant execute on function public.get_counseling_booking_by_token(uuid,text) to anon,authenticated;

-- 2) 담임 교사 개별 링크: 원문 토큰은 저장하지 않고 SHA-256 해시만 저장합니다.
create table if not exists public.homeroom_share_links (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.counseling_bookings(id) on delete cascade,
  token_hash text not null unique,
  teacher_label text not null,
  expires_at timestamptz not null default (now() + interval '30 days'),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create table if not exists public.homeroom_messages (
  id uuid primary key default gen_random_uuid(),
  share_link_id uuid not null references public.homeroom_share_links(id) on delete cascade,
  sender_role text not null check(sender_role in ('counselor','homeroom')),
  message text not null check(length(trim(message)) between 1 and 4000),
  created_at timestamptz not null default now()
);

alter table public.homeroom_share_links enable row level security;
alter table public.homeroom_messages enable row level security;

drop policy if exists "teacher manage homeroom links" on public.homeroom_share_links;
create policy "teacher manage homeroom links" on public.homeroom_share_links
  for all to authenticated using (public.is_teacher()) with check (public.is_teacher());

drop policy if exists "teacher read homeroom messages" on public.homeroom_messages;
create policy "teacher read homeroom messages" on public.homeroom_messages
  for select to authenticated using (public.is_teacher());

drop policy if exists "teacher insert homeroom messages" on public.homeroom_messages;
create policy "teacher insert homeroom messages" on public.homeroom_messages
  for insert to authenticated
  with check (public.is_teacher() and sender_role = 'counselor');

grant select, insert, update, delete on public.homeroom_share_links to authenticated;
grant select, insert on public.homeroom_messages to authenticated;

create or replace function public.create_homeroom_share_link(
  p_booking_id uuid,
  p_teacher_label text,
  p_token text
) returns uuid
language plpgsql security definer set search_path=public,extensions
as $$
declare v_id uuid;
begin
  if not public.is_teacher() then raise exception 'TEACHER_ONLY'; end if;
  if length(coalesce(p_token,'')) < 40 then raise exception 'TOKEN_TOO_SHORT'; end if;
  if length(trim(coalesce(p_teacher_label,''))) = 0 then raise exception 'TEACHER_LABEL_REQUIRED'; end if;
  insert into public.homeroom_share_links(booking_id, token_hash, teacher_label)
  values(p_booking_id, encode(extensions.digest(p_token,'sha256'),'hex'), trim(p_teacher_label))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.create_homeroom_share_link(uuid,text,text) from public;
grant execute on function public.create_homeroom_share_link(uuid,text,text) to authenticated;

create or replace function public.get_homeroom_share(p_token text)
returns table(link_id uuid, teacher_label text, student_name text, grade text, class_no text, student_no text, topic text, booking_date date, booking_time time, status text, message text)
language plpgsql security definer set search_path=public,extensions
as $$
begin
 return query
 select l.id,l.teacher_label,coalesce(b.student_name,b.applicant_name),b.grade,b.class_no,b.student_no,b.topic,s.slot_date,s.start_time,b.status,b.message
 from public.homeroom_share_links l
 join public.counseling_bookings b on b.id=l.booking_id
 join public.counseling_slots s on s.id=b.slot_id
 where l.token_hash=encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex')
   and l.revoked_at is null and l.expires_at>now();
 update public.homeroom_share_links set last_used_at=now()
 where token_hash=encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex')
   and revoked_at is null and expires_at>now();
end $$;
revoke all on function public.get_homeroom_share(text) from public;
grant execute on function public.get_homeroom_share(text) to anon,authenticated;

create or replace function public.send_homeroom_message(p_token text,p_message text)
returns uuid language plpgsql security definer set search_path=public,extensions
as $$
declare v_link uuid; v_id uuid;
begin
 select id into v_link from public.homeroom_share_links
 where token_hash=encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex')
   and revoked_at is null and expires_at>now();
 if v_link is null then raise exception 'LINK_INVALID_OR_EXPIRED'; end if;
 insert into public.homeroom_messages(share_link_id,sender_role,message)
 values(v_link,'homeroom',trim(p_message)) returning id into v_id;
 return v_id;
end $$;
revoke all on function public.send_homeroom_message(text,text) from public;
grant execute on function public.send_homeroom_message(text,text) to anon,authenticated;

create or replace function public.list_homeroom_messages(p_token text)
returns table(sender_role text,message text,created_at timestamptz)
language sql security definer set search_path=public,extensions
as $$
 select m.sender_role,m.message,m.created_at
 from public.homeroom_messages m
 join public.homeroom_share_links l on l.id=m.share_link_id
 where l.token_hash=encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex')
   and l.revoked_at is null and l.expires_at>now()
 order by m.created_at;
$$;
revoke all on function public.list_homeroom_messages(text) from public;
grant execute on function public.list_homeroom_messages(text) to anon,authenticated;


-- 3) 이름 + 변경 비밀번호로 예약 조회
-- 내부 UUID는 DB 관계 및 일정 변경 처리에만 사용하고 학생에게 예약번호로 요구하지 않습니다.
-- 동명이인은 학년/반/번호 선택값으로 좁힐 수 있으며, 미입력 시 일치하는 예약을 목록으로 반환합니다.
create or replace function public.get_counseling_booking_by_name_token(
  p_name text,
  p_grade text default null,
  p_class_no text default null,
  p_student_no text default null,
  p_manage_token text default ''
)
returns table(
  booking_id uuid,
  applicant_type text,
  entry_year int,
  grade text,
  class_no text,
  student_no text,
  applicant_name text,
  student_name text,
  phone text,
  topic text,
  status text,
  slot_date date,
  start_time time,
  end_time time,
  created_at timestamptz
)
language sql
security definer
set search_path=public,extensions
as $$
  select
    b.id,
    b.applicant_type,
    b.entry_year,
    b.grade,
    b.class_no,
    b.student_no,
    b.applicant_name,
    b.student_name,
    b.phone,
    b.topic,
    b.status,
    s.slot_date,
    s.start_time,
    s.end_time,
    b.created_at
  from public.counseling_bookings b
  join public.counseling_slots s on s.id=b.slot_id
  where nullif(trim(coalesce(p_name,'')),'') is not null
    and lower(trim(coalesce(nullif(trim(b.student_name),''),b.applicant_name)))=lower(trim(p_name))
    and b.manage_token_hash is not null
    and b.manage_token_hash=encode(extensions.digest(coalesce(p_manage_token,''),'sha256'),'hex')
    and (nullif(trim(coalesce(p_grade,'')),'') is null or coalesce(b.grade,'')=trim(p_grade))
    and (nullif(trim(coalesce(p_class_no,'')),'') is null or coalesce(b.class_no,'')=trim(p_class_no))
    and (nullif(trim(coalesce(p_student_no,'')),'') is null or coalesce(b.student_no,'')=trim(p_student_no))
  order by s.slot_date desc,s.start_time desc;
$$;
revoke all on function public.get_counseling_booking_by_name_token(text,text,text,text,text) from public;
grant execute on function public.get_counseling_booking_by_name_token(text,text,text,text,text) to anon,authenticated;


-- 4) 교사용 종 모양 알림: 신규 신청, 예약 변경/취소, 담임 메시지
create table if not exists public.counseling_notifications (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (event_type in (
    'booking_created','booking_changed','booking_cancelled','homeroom_message'
  )),
  booking_id uuid references public.counseling_bookings(id) on delete cascade,
  share_link_id uuid references public.homeroom_share_links(id) on delete cascade,
  message text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

alter table public.counseling_notifications enable row level security;
drop policy if exists "teacher read counseling notifications" on public.counseling_notifications;
create policy "teacher read counseling notifications"
  on public.counseling_notifications for select to authenticated
  using (public.is_teacher());
drop policy if exists "teacher update counseling notifications" on public.counseling_notifications;
create policy "teacher update counseling notifications"
  on public.counseling_notifications for update to authenticated
  using (public.is_teacher()) with check (public.is_teacher());
grant select, update on public.counseling_notifications to authenticated;

create index if not exists counseling_notifications_created_idx
  on public.counseling_notifications(created_at desc);
create index if not exists counseling_notifications_unread_idx
  on public.counseling_notifications(read_at) where read_at is null;

create or replace function public.notify_counseling_booking_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event text;
  v_message text;
  v_student text;
begin
  v_student := coalesce(nullif(new.student_name,''), new.applicant_name, '학생');
  if tg_op = 'INSERT' then
    v_event := 'booking_created';
    v_message := v_student || ' 학생의 새 상담 신청이 접수되었습니다.';
  elsif new.status is distinct from old.status and new.status = 'cancelled' then
    v_event := 'booking_cancelled';
    v_message := v_student || ' 학생의 상담 신청이 취소되었습니다.';
  elsif new.status is distinct from old.status or new.slot_id is distinct from old.slot_id then
    v_event := 'booking_changed';
    v_message := v_student || ' 학생의 상담 예약 상태 또는 일정이 변경되었습니다.';
  else
    return new;
  end if;

  insert into public.counseling_notifications(event_type, booking_id, message)
  values (v_event, new.id, v_message);
  return new;
end;
$$;

drop trigger if exists trg_notify_counseling_booking_event on public.counseling_bookings;
create trigger trg_notify_counseling_booking_event
after insert or update of status, slot_id on public.counseling_bookings
for each row execute function public.notify_counseling_booking_event();

create or replace function public.notify_homeroom_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking_id uuid;
  v_student text;
begin
  if new.sender_role <> 'homeroom' then return new; end if;
  select b.id, coalesce(nullif(b.student_name,''), b.applicant_name, '학생')
    into v_booking_id, v_student
  from public.homeroom_share_links l
  join public.counseling_bookings b on b.id = l.booking_id
  where l.id = new.share_link_id;

  if v_booking_id is not null then
    insert into public.counseling_notifications(
      event_type, booking_id, share_link_id, message
    ) values (
      'homeroom_message', v_booking_id, new.share_link_id,
      v_student || ' 학생 관련 담임 소통 메시지가 도착했습니다.'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_notify_homeroom_message on public.homeroom_messages;
create trigger trg_notify_homeroom_message
after insert on public.homeroom_messages
for each row execute function public.notify_homeroom_message();
