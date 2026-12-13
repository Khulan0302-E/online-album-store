-- =====================================================================
-- Хөвөө — Хуучин бараа: төлбөргүй, зарагчтай мессежээр холбогдоно
--   1) Хуучин барааг сагсанд нэмэх, захиалах боломжгүй
--   2) conversations / messages хүснэгт, RLS
--   3) start_conversation, mark_conversation_read RPC
-- Дахин ажиллуулж болно (idempotent).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Хуучин бараа сагсанд орохгүй
-- ---------------------------------------------------------------------
create or replace function public.block_used_in_cart()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1
    from public.product_variants v
    join public.products p on p.id = v.product_id
    where v.id = new.variant_id and p.condition = 'used'
  ) then
    raise exception 'Хуучин барааг сагсанд нэмэх боломжгүй. Зарагчид мессеж бичиж тохиролцоно уу.';
  end if;
  return new;
end;
$$;

drop trigger if exists cart_items_block_used on public.cart_items;
create trigger cart_items_block_used
  before insert or update of variant_id on public.cart_items
  for each row execute function public.block_used_in_cart();

-- Өмнө нь сагсанд орчихсон хуучин барааг цэвэрлэнэ
delete from public.cart_items c
using public.product_variants v, public.products p
where v.id = c.variant_id and p.id = v.product_id and p.condition = 'used';

-- ---------------------------------------------------------------------
-- 2) Яриа, мессеж
-- ---------------------------------------------------------------------
create table if not exists public.conversations (
  id               uuid primary key default gen_random_uuid(),
  product_id       uuid references public.products (id) on delete set null,
  product_title    text not null,
  product_cover    text,
  buyer_id         uuid not null references public.profiles (id) on delete cascade,
  seller_id        uuid not null references public.profiles (id) on delete cascade,
  buyer_name       text,
  seller_name      text,
  created_at       timestamptz not null default now(),
  last_message_at  timestamptz not null default now(),
  constraint conversations_not_self check (buyer_id <> seller_id),
  constraint conversations_unique unique (product_id, buyer_id)
);

create index if not exists conversations_buyer_idx  on public.conversations (buyer_id, last_message_at desc);
create index if not exists conversations_seller_idx on public.conversations (seller_id, last_message_at desc);

create table if not exists public.messages (
  id               bigint generated always as identity primary key,
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  sender_id        uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body             text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at       timestamptz not null default now(),
  read_at          timestamptz
);

create index if not exists messages_conversation_idx on public.messages (conversation_id, created_at);
create index if not exists messages_unread_idx on public.messages (conversation_id) where read_at is null;

alter table public.conversations enable row level security;
alter table public.messages      enable row level security;

create or replace function public.is_participant(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.conversations
    where id = p_conversation_id and auth.uid() in (buyer_id, seller_id)
  );
$$;

drop policy if exists "conversations: participants read" on public.conversations;
create policy "conversations: participants read" on public.conversations
  for select to authenticated
  using (auth.uid() in (buyer_id, seller_id));
-- Яриаг зөвхөн start_conversation RPC-ээр үүсгэнэ (шууд insert/update/delete эрхгүй)

drop policy if exists "messages: participants read" on public.messages;
create policy "messages: participants read" on public.messages
  for select to authenticated
  using (public.is_participant(conversation_id));

drop policy if exists "messages: participants send" on public.messages;
create policy "messages: participants send" on public.messages
  for insert to authenticated
  with check (sender_id = auth.uid() and public.is_participant(conversation_id) and read_at is null);

-- Шинэ мессеж ирэхэд яриаг жагсаалтын дээр гаргана
create or replace function public.touch_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists messages_touch_conversation on public.messages;
create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation();

-- ---------------------------------------------------------------------
-- 3) RPC
-- ---------------------------------------------------------------------
-- Хуучин барааны зарагчтай яриа эхлүүлэх (байвал хуучныг нь буцаана)
create or replace function public.start_conversation(p_product_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user    uuid := auth.uid();
  v_product public.products%rowtype;
  v_id      uuid;
begin
  if v_user is null then
    raise exception 'Нэвтэрнэ үү';
  end if;

  select * into v_product from public.products where id = p_product_id;
  if not found or v_product.condition <> 'used' or not v_product.is_active then
    raise exception 'Зар олдсонгүй';
  end if;
  if v_product.seller_id is null then
    raise exception 'Энэ зарын зарагч бүртгэлгүй байна';
  end if;
  if v_product.seller_id = v_user then
    raise exception 'Энэ бол таны өөрийн зар';
  end if;

  select id into v_id from public.conversations
  where product_id = p_product_id and buyer_id = v_user;
  if v_id is not null then
    return v_id;
  end if;

  insert into public.conversations (product_id, product_title, product_cover, buyer_id, seller_id, buyer_name, seller_name)
  values (
    v_product.id,
    v_product.title,
    v_product.cover_url,
    v_user,
    v_product.seller_id,
    (select coalesce(nullif(full_name, ''), split_part(email, '@', 1)) from public.profiles where id = v_user),
    coalesce(v_product.seller_name, (select coalesce(nullif(full_name, ''), split_part(email, '@', 1)) from public.profiles where id = v_product.seller_id))
  )
  on conflict (product_id, buyer_id) do update set product_title = excluded.product_title
  returning id into v_id;

  return v_id;
end;
$$;

-- Нөгөө хүний илгээсэн мессежүүдийг уншсан болгоно
create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_participant(p_conversation_id) then
    raise exception 'Яриа олдсонгүй';
  end if;
  update public.messages
  set read_at = now()
  where conversation_id = p_conversation_id
    and sender_id <> auth.uid()
    and read_at is null;
end;
$$;

-- ---------------------------------------------------------------------
-- Эрх
-- ---------------------------------------------------------------------
revoke all on public.conversations, public.messages from anon;
grant select on public.conversations to authenticated;
grant select, insert on public.messages to authenticated;
grant all on public.conversations, public.messages to service_role;

revoke all on function public.start_conversation(uuid) from public, anon;
revoke all on function public.mark_conversation_read(uuid) from public, anon;
revoke all on function public.is_participant(uuid) from public, anon;
grant execute on function public.start_conversation(uuid) to authenticated;
grant execute on function public.mark_conversation_read(uuid) to authenticated;
grant execute on function public.is_participant(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Realtime: шинэ мессеж шууд гарч ирнэ
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
     ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;

notify pgrst, 'reload schema';
