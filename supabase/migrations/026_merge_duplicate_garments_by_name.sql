-- Migration 026: Merge duplicate garments that were previously created per size with the same name.
-- Keeps the oldest active garment per normalized name as canonical, moves its sizes/assets/images/
-- accessories/reviews/wishlists/views/tryon_requests over, and soft-deletes redundant garment rows.
-- Wrapped in a single DO block so it executes atomically in Supabase SQL Editor / PgBouncer.

DO $$
BEGIN
  CREATE TEMP TABLE _garment_merge_map ON COMMIT DROP AS
  WITH ranked AS (
    SELECT
      id,
      lower(trim(regexp_replace(name, '\s+', ' ', 'g'))) AS norm_name,
      ROW_NUMBER() OVER (
        PARTITION BY lower(trim(regexp_replace(name, '\s+', ' ', 'g')))
        ORDER BY created_at ASC, id ASC
      ) AS rn,
      FIRST_VALUE(id) OVER (
        PARTITION BY lower(trim(regexp_replace(name, '\s+', ' ', 'g')))
        ORDER BY created_at ASC, id ASC
      ) AS canonical_id
    FROM public.garments
    WHERE deleted_at IS NULL
  )
  SELECT id AS duplicate_id, canonical_id
  FROM ranked
  WHERE rn > 1;

  -- 1. Move non-conflicting garment_sizes to canonical garment
  UPDATE public.garment_sizes gs
  SET garment_id = m.canonical_id
  FROM _garment_merge_map m
  WHERE gs.garment_id = m.duplicate_id
    AND NOT EXISTS (
      SELECT 1
      FROM public.garment_sizes existing
      WHERE existing.garment_id = m.canonical_id
        AND lower(coalesce(existing.size_label, '')) = lower(coalesce(gs.size_label, ''))
    );

  -- 2. Re-point garment_assets, booking_items, garment_images, reviews, tryon_requests, garment_views
  UPDATE public.garment_assets ga
  SET garment_id = m.canonical_id
  FROM _garment_merge_map m
  WHERE ga.garment_id = m.duplicate_id;

  UPDATE public.booking_items bi
  SET garment_id = m.canonical_id
  FROM _garment_merge_map m
  WHERE bi.garment_id = m.duplicate_id;

  UPDATE public.garment_images gi
  SET garment_id = m.canonical_id
  FROM _garment_merge_map m
  WHERE gi.garment_id = m.duplicate_id;

  UPDATE public.reviews r
  SET garment_id = m.canonical_id
  FROM _garment_merge_map m
  WHERE r.garment_id = m.duplicate_id;

  UPDATE public.tryon_requests tr
  SET garment_id = m.canonical_id
  FROM _garment_merge_map m
  WHERE tr.garment_id = m.duplicate_id;

  UPDATE public.garment_views gv
  SET garment_id = m.canonical_id
  FROM _garment_merge_map m
  WHERE gv.garment_id = m.duplicate_id;

  -- 3. Move garment_accessories without violating unique(garment_id, accessory_id)
  INSERT INTO public.garment_accessories (garment_id, accessory_id, quantity, is_included, extra_price)
  SELECT m.canonical_id, ga.accessory_id, ga.quantity, ga.is_included, ga.extra_price
  FROM public.garment_accessories ga
  JOIN _garment_merge_map m ON ga.garment_id = m.duplicate_id
  ON CONFLICT (garment_id, accessory_id) DO NOTHING;

  DELETE FROM public.garment_accessories ga
  USING _garment_merge_map m
  WHERE ga.garment_id = m.duplicate_id;

  -- 4. Move customer_wishlists without violating unique(user_id, garment_id)
  INSERT INTO public.customer_wishlists (user_id, garment_id, created_at)
  SELECT cw.user_id, m.canonical_id, cw.created_at
  FROM public.customer_wishlists cw
  JOIN _garment_merge_map m ON cw.garment_id = m.duplicate_id
  ON CONFLICT (user_id, garment_id) DO NOTHING;

  DELETE FROM public.customer_wishlists cw
  USING _garment_merge_map m
  WHERE cw.garment_id = m.duplicate_id;

  -- 5. Soft-delete duplicate garment rows
  UPDATE public.garments g
  SET is_active = false,
      deleted_at = COALESCE(g.deleted_at, NOW())
  FROM _garment_merge_map m
  WHERE g.id = m.duplicate_id;
END $$;
