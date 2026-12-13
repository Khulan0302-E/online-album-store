-- =====================================================================
--  2026-12-12: Захиалгын төлөв цэгцлэх + Хэрэглэгчийн хуучин бараа
--  Supabase → SQL Editor дээр нэг удаа бүхэлд нь ажиллуулна.
-- =====================================================================


-- =====================================================================
-- 1. ЗАХИАЛГЫН ТӨЛӨВ
--    Хүлээгдэж буй → Төлөгдсөн → Хүргэгдсэн
--           ↘ Цуцлагдсан ↙
--    «Илгээсэн» (shipped) төлвийг ашиглахаа больсон.
-- =====================================================================

alter table public.orders add column if not exists delivered_at timestamptz;
alter table public.orders add column if not exists cancelled_at timestamptz;

-- Хуучин «Илгээсэн» захиалгуудыг «Хүргэгдсэн» болгоно
update public.orders set status = 'delivered', delivered_at = coalesce(delivered_at, updated_at)
where status = 'shipped';

-- Зөвшөөрөгдсөн шилжилтийг database өөрөө шалгана.
-- Хэн ч (админ ч) жишээ нь Хүргэгдсэн → Хүлээгдэж буй гэж буцааж чадахгүй.
create or replace function public.check_order_status()
returns trigger
language plpgsql
as $$
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  if not (
       (old.status = 'pending' and new.status in ('paid', 'cancelled'))
    or (old.status = 'paid'    and new.status in ('delivered', 'cancelled'))
  ) then
    raise exception 'Захиалгын төлвийг "%"-с "%" болгох боломжгүй', old.status, new.status;
  end if;

  if new.status = 'delivered' then new.delivered_at = now(); end if;
  if new.status = 'cancelled' then new.cancelled_at = now(); end if;
  return new;
end;
$$;

drop trigger if exists orders_check_status on public.orders;
create trigger orders_check_status
  before update of status on public.orders
  for each row execute function public.check_order_status();

-- Админ төлвийг шууд UPDATE-ээр биш, зөвхөн функцээр солино
drop policy if exists "orders: admin update status" on public.orders;

-- Хүргэгдсэн болгох: зөвхөн админ, зөвхөн Төлөгдсөн захиалга
create or replace function public.mark_order_delivered(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.order_status;
begin
  if not public.is_admin() then
    raise exception 'Зөвхөн админ';
  end if;

  select status into v_status from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Захиалга олдсонгүй';
  end if;
  if v_status <> 'paid' then
    raise exception 'Зөвхөн төлөгдсөн захиалгыг хүргэгдсэн болгоно';
  end if;

  update public.orders set status = 'delivered' where id = p_order_id;
end;
$$;

revoke execute on function public.mark_order_delivered(uuid) from public, anon;
grant  execute on function public.mark_order_delivered(uuid) to authenticated, service_role;


-- =====================================================================
-- 2. ХЭРЭГЛЭГЧИЙН ХУУЧИН БАРАА (пянз, мерч)
-- =====================================================================

alter table public.products add column if not exists condition text not null default 'new';
alter table public.products add column if not exists grade text;
alter table public.products add column if not exists seller_id uuid references public.profiles (id) on delete set null;
alter table public.products add column if not exists seller_name text;
alter table public.products add column if not exists artist_name text;

alter table public.products drop constraint if exists products_condition_check;
alter table public.products add constraint products_condition_check check (condition in ('new', 'used'));

alter table public.products drop constraint if exists products_grade_check;
alter table public.products add constraint products_grade_check check (grade is null or grade in ('like_new', 'good', 'fair'));

-- Хуучин бараанд уран бүтээлч манай жагсаалтад байхгүй байж болно → нэрийг нь текстээр
alter table public.products alter column artist_id drop not null;
alter table public.products drop constraint if exists products_artist_check;
alter table public.products add constraint products_artist_check
  check (artist_id is not null or coalesce(trim(artist_name), '') <> '');

create index if not exists products_condition_idx on public.products (condition, type);
create index if not exists products_seller_idx on public.products (seller_id);

-- Энгийн хэрэглэгчийн оруулсан бараа үргэлж «хуучин», зарагч нь өөрөө байна.
-- Хэрэглэгч зарагч, төлвөө өөрчилж чадахгүй.
create or replace function public.products_set_seller()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.seller_id := auth.uid();
    new.condition := 'used';
    new.seller_name := (select full_name from public.profiles where id = auth.uid());
  else
    new.seller_id := old.seller_id;
    new.seller_name := old.seller_name;
    new.condition := old.condition;
  end if;
  return new;
end;
$$;

drop trigger if exists products_set_seller on public.products;
create trigger products_set_seller
  before insert or update on public.products
  for each row execute function public.products_set_seller();

-- products: идэвхтэйг бүгд, өөрийн зарыг зарагч, бүгдийг админ уншина
drop policy if exists "products: public read active" on public.products;
drop policy if exists "products: read active or own" on public.products;
create policy "products: read active or own" on public.products
  for select to anon, authenticated
  using (is_active or seller_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "products: seller insert used" on public.products;
create policy "products: seller insert used" on public.products
  for insert to authenticated
  with check (condition = 'used' and seller_id = (select auth.uid()));

drop policy if exists "products: seller update own" on public.products;
create policy "products: seller update own" on public.products
  for update to authenticated
  using (seller_id = (select auth.uid()))
  with check (condition = 'used' and seller_id = (select auth.uid()));

drop policy if exists "products: seller delete own" on public.products;
create policy "products: seller delete own" on public.products
  for delete to authenticated
  using (seller_id = (select auth.uid()));

-- Тухайн бүтээгдэхүүн нэвтэрсэн хэрэглэгчийнх эсэх
create or replace function public.owns_product(p_product_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.products
    where id = p_product_id and seller_id = auth.uid()
  );
$$;

grant execute on function public.owns_product(uuid) to anon, authenticated, service_role;

drop policy if exists "variants: public read active" on public.product_variants;
drop policy if exists "variants: read active or own" on public.product_variants;
create policy "variants: read active or own" on public.product_variants
  for select to anon, authenticated
  using (is_active or (select public.is_admin()) or public.owns_product(product_id));

drop policy if exists "variants: seller write own" on public.product_variants;
create policy "variants: seller write own" on public.product_variants
  for all to authenticated
  using (public.owns_product(product_id))
  with check (public.owns_product(product_id));

drop policy if exists "images: seller write own" on public.product_images;
create policy "images: seller write own" on public.product_images
  for all to authenticated
  using (public.owns_product(product_id))
  with check (public.owns_product(product_id));

-- Storage: хэрэглэгч зөвхөн images/used/<өөрийн id>/ хавтас руу зураг оруулна
drop policy if exists "storage: user upload used images" on storage.objects;
create policy "storage: user upload used images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'images'
    and (storage.foldername(name))[1] = 'used'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

drop policy if exists "storage: user delete used images" on storage.objects;
create policy "storage: user delete used images" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'images'
    and (storage.foldername(name))[1] = 'used'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

-- Захиалга үүсгэх функц: өөрийн зарыг өөрөө худалдаж авахыг хориглоно
create or replace function public.create_order_from_cart(
  p_shipping_name    text default null,
  p_shipping_phone   text default null,
  p_shipping_address text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user           uuid := auth.uid();
  v_order          uuid;
  v_total          numeric(12, 2);
  v_needs_shipping boolean;
  r                record;
begin
  if v_user is null then
    raise exception 'Нэвтэрсэн байх шаардлагатай';
  end if;

  if not exists (select 1 from public.cart_items where user_id = v_user) then
    raise exception 'Сагс хоосон байна';
  end if;

  for r in
    select c.variant_id, c.qty, v.stock, p.title, p.seller_id,
           (p.is_active and v.is_active) as active
    from public.cart_items c
    join public.product_variants v on v.id = c.variant_id
    join public.products p         on p.id = v.product_id
    where c.user_id = v_user
    for update of v
  loop
    if not r.active then
      raise exception '"%" худалдаанд байхгүй байна', r.title;
    end if;
    if r.seller_id = v_user then
      raise exception '"%" бол таны өөрийн зар тул худалдаж авах боломжгүй', r.title;
    end if;
    if r.stock is not null and r.stock < r.qty then
      raise exception '"%" барааны нөөц хүрэлцэхгүй байна (үлдэгдэл: %)', r.title, r.stock;
    end if;
    if r.stock is not null then
      update public.product_variants set stock = stock - r.qty where id = r.variant_id;
    end if;
  end loop;

  select sum(c.qty * coalesce(v.price_override, p.price)),
         bool_or(v.format is distinct from 'digital')
    into v_total, v_needs_shipping
  from public.cart_items c
  join public.product_variants v on v.id = c.variant_id
  join public.products p         on p.id = v.product_id
  where c.user_id = v_user;

  if v_needs_shipping and (
       coalesce(trim(p_shipping_address), '') = ''
    or coalesce(trim(p_shipping_phone), '') = ''
  ) then
    raise exception 'Хүргэлтийн хаяг болон утасны дугаар шаардлагатай';
  end if;

  insert into public.orders (user_id, total, needs_shipping,
                             shipping_name, shipping_phone, shipping_address)
  values (v_user, v_total, v_needs_shipping,
          p_shipping_name, p_shipping_phone, p_shipping_address)
  returning id into v_order;

  insert into public.order_items (order_id, variant_id, product_title, variant_label, qty, unit_price)
  select v_order, v.id,
         case when p.condition = 'used' then p.title || ' (хуучин)' else p.title end,
         concat_ws(' / ', v.format::text, v.size, v.color),
         c.qty, coalesce(v.price_override, p.price)
  from public.cart_items c
  join public.product_variants v on v.id = c.variant_id
  join public.products p         on p.id = v.product_id
  where c.user_id = v_user;

  delete from public.cart_items where user_id = v_user;

  return v_order;
end;
$$;
