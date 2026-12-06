-- Creators join a brand once, then pick its products. Run once on a database made before 6 Dec 2026.
-- (supabase/schema.sql already includes all of this: a fresh install, or a full re-run of that file, does not need this one.)
-- Additive: the site as it ran before this keeps working unchanged on top of it.

-- =====================================================================
-- 3b. Creators join a brand once, then pick the products they want to promote
-- =====================================================================
-- brand_memberships: who has been let into a brand (through an invite link).
-- memberships (above): which of that brand's products they chose to promote. A creator adds those
-- themselves with join_product(); nobody has to approve it.
create table if not exists public.brand_memberships (
  brand_id uuid not null references public.brands(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  invite_id uuid references public.invites(id) on delete set null,
  joined_at timestamptz not null default now(),
  primary key (brand_id, creator_id)
);
create index if not exists brand_memberships_creator_idx on public.brand_memberships(creator_id);

-- An invite link is for a brand (brand_id). Older links were for one product (product_id): they still
-- work, and let the creator into that product's brand as well as the product.
alter table public.invites add column if not exists brand_id uuid references public.brands(id) on delete cascade;
alter table public.invites drop constraint if exists invites_creator_needs_product;
alter table public.invites drop constraint if exists invites_creator_needs_target;
alter table public.invites add constraint invites_creator_needs_target
  check (role = 'team' or product_id is not null or brand_id is not null);
create index if not exists invites_brand_idx on public.invites(brand_id);

-- Everyone already in a product is in that product's brand.
insert into public.brand_memberships (brand_id, creator_id, joined_at)
  select p.brand_id, m.creator_id, min(m.joined_at)
  from public.memberships m join public.products p on p.id = m.product_id
  group by p.brand_id, m.creator_id
  on conflict do nothing;

-- And it stays that way: whoever is added to a product is in its brand, however they were added.
create or replace function public.memberships_join_brand()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.brand_memberships (brand_id, creator_id, invite_id)
    select p.brand_id, new.creator_id, new.invite_id from public.products p where p.id = new.product_id
    on conflict do nothing;
  return new;
end $$;
drop trigger if exists memberships_join_brand on public.memberships;
create trigger memberships_join_brand after insert on public.memberships
  for each row execute procedure public.memberships_join_brand();


create or replace function public.is_brand_member(p_brand uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.brand_memberships where brand_id = p_brand and creator_id = auth.uid());
$$;


alter table public.brand_memberships enable row level security;


drop policy if exists "brands read" on public.brands;

create policy "brands read" on public.brands for select to authenticated
  using ((select public.is_team()) or public.is_brand_member(id));

drop policy if exists "brand memberships read" on public.brand_memberships;
drop policy if exists "brand memberships write" on public.brand_memberships;

create policy "brand memberships read" on public.brand_memberships for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_team()));
create policy "brand memberships write" on public.brand_memberships for all to authenticated
  using ((select public.is_team())) with check ((select public.is_team()));


-- What the join page shows before sign-in. Gives away the brand name (and, for an older
-- one-product link, the product name) and nothing else.
create or replace function public.invite_preview(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_build_object(
      'found', true,
      'open', i.active and (i.expires_at is null or i.expires_at > now()) and (i.max_uses is null or i.uses < i.max_uses),
      'role', i.role,
      'product', p.name,
      'brand', coalesce(b.name, pb.name))
    from public.invites i
    left join public.brands b on b.id = i.brand_id
    left join public.products p on p.id = i.product_id
    left join public.brands pb on pb.id = p.brand_id
    where i.code = p_code
  ), jsonb_build_object('found', false, 'open', false));
$$;

-- Signed-in person uses an invite. A creator invite lets them into the brand (an older one-product
-- link also adds that product). A team invite makes them team.
create or replace function public.redeem_invite(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  inv public.invites;
  me uuid := auth.uid();
  mine text;
  b uuid;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  select role into mine from public.profiles where id = me;
  if mine is null then
    return jsonb_build_object('ok', false, 'reason', 'no_profile');
  end if;
  select * into inv from public.invites where code = p_code for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if inv.role = 'team' then
    -- already in: let them through even if the link has since been switched off
    if mine in ('owner', 'team') then
      return jsonb_build_object('ok', true, 'role', 'team', 'already', true);
    end if;
  else
    b := coalesce(inv.brand_id, (select p.brand_id from public.products p where p.id = inv.product_id));
    -- the team already sees every brand: opening a creator link (to test it, say) changes nothing
    if mine in ('owner', 'team') then
      return jsonb_build_object('ok', true, 'role', 'creator', 'brand_id', b, 'product_id', inv.product_id, 'already', true);
    end if;
    -- already in: let them through even if the link has since been switched off
    if exists (select 1 from public.brand_memberships where brand_id = b and creator_id = me)
       and (inv.product_id is null or exists (select 1 from public.memberships where product_id = inv.product_id and creator_id = me)) then
      return jsonb_build_object('ok', true, 'role', 'creator', 'brand_id', b, 'product_id', inv.product_id, 'already', true);
    end if;
  end if;

  if not inv.active then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if inv.expires_at is not null and inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if inv.max_uses is not null and inv.uses >= inv.max_uses then
    return jsonb_build_object('ok', false, 'reason', 'full');
  end if;

  if inv.role = 'team' then
    update public.profiles set role = 'team' where id = me;
  else
    insert into public.brand_memberships (brand_id, creator_id, invite_id) values (b, me, inv.id) on conflict do nothing;
    if inv.product_id is not null then
      insert into public.memberships (product_id, creator_id, invite_id) values (inv.product_id, me, inv.id) on conflict do nothing;
    end if;
  end if;
  update public.invites set uses = uses + 1 where id = inv.id;
  return jsonb_build_object('ok', true, 'role', inv.role, 'brand_id', b, 'product_id', inv.product_id, 'already', false);
end $$;

-- The live products of every brand the signed-in creator is in, and whether they have picked each one.
-- This is how a creator sees what else they could promote: the products table itself only shows them
-- the ones they picked.
create or replace function public.my_catalog()
returns table (product_id uuid, brand_id uuid, name text, joined boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.brand_id, p.name,
         exists (select 1 from public.memberships m where m.product_id = p.id and m.creator_id = auth.uid())
  from public.products p
  join public.brand_memberships bm on bm.brand_id = p.brand_id and bm.creator_id = auth.uid()
  where p.status = 'active';
$$;

-- A creator picks a product to promote. It has to be a live product of a brand they are in.
create or replace function public.join_product(p_product uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  b uuid;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  select p.brand_id into b from public.products p
    where p.id = p_product and p.status = 'active'
      and exists (select 1 from public.brand_memberships bm where bm.brand_id = p.brand_id and bm.creator_id = me);
  if b is null then
    return jsonb_build_object('ok', false, 'reason', 'not_available');
  end if;
  insert into public.memberships (product_id, creator_id) values (p_product, me) on conflict do nothing;
  return jsonb_build_object('ok', true, 'product_id', p_product, 'brand_id', b);
end $$;


-- access for the app's database roles
revoke all on public.brand_memberships from public, anon;
grant select, insert, update, delete on public.brand_memberships to authenticated, service_role;
revoke truncate, references, trigger on public.brand_memberships from authenticated;
revoke execute on function
  public.is_brand_member(uuid), public.my_catalog(), public.join_product(uuid), public.memberships_join_brand(),
  public.invite_preview(text), public.redeem_invite(text)
  from public, anon;
-- Trigger functions are run by the database itself. Nobody needs to call them directly.
revoke execute on function public.memberships_join_brand() from authenticated;
grant execute on function public.is_brand_member(uuid), public.my_catalog(), public.join_product(uuid), public.redeem_invite(text)
  to authenticated, service_role;
grant execute on function public.invite_preview(text) to anon, authenticated, service_role;
