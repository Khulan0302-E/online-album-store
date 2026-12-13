-- Хөвөө — «Зарагдсан» хуучин барааг зочдод харуулахгүй
-- Хуучин бараа (condition = 'used') нөөц нь 0 болмогц зөвхөн зарагч болон админд харагдана.
-- Шинэ бараа өмнөх шигээ дууссан ч харагдсаар байна («Дууссан» гэж).
-- Дахин ажиллуулж болно.

create or replace function public.product_in_stock(p_product_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.product_variants
    where product_id = p_product_id
      and is_active
      and (stock is null or stock > 0)
  );
$$;

revoke all on function public.product_in_stock(uuid) from public;
grant execute on function public.product_in_stock(uuid) to anon, authenticated, service_role;

drop policy if exists "products: read active or own" on public.products;
create policy "products: read active or own" on public.products
  for select to anon, authenticated
  using (
    (is_active and (condition = 'new' or public.product_in_stock(id)))
    or seller_id = (select auth.uid())
    or (select public.is_admin())
  );

notify pgrst, 'reload schema';
