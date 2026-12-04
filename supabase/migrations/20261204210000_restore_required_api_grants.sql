-- Restore the least-privilege API grants required by EquipMarket's existing RLS policies.
-- Applied to the production Supabase database on 2026-12-04.
-- Public reads intentionally exclude profiles.email, profiles.phone, profiles.role,
-- and legacy listings.postal_code / listings.location_address.

GRANT SELECT (id,business_name,seller_type,country,state,city,website,bio,avatar_url)
ON public.profiles TO anon, authenticated;
GRANT INSERT (id,business_name,seller_type,country,state,city,website,bio,avatar_url)
ON public.profiles TO authenticated;
GRANT UPDATE (business_name,seller_type,country,state,city,website,bio,avatar_url)
ON public.profiles TO authenticated;

GRANT SELECT (id,seller_id,title,description,category,price,currency,country,city,condition,status,created_at,image_urls,available_for_sale,available_for_rent,rental_daily_price,rental_weekly_price,rental_monthly_price,state)
ON public.listings TO anon, authenticated;
GRANT INSERT (seller_id,title,description,category,price,currency,country,city,condition,image_urls,available_for_sale,available_for_rent,rental_daily_price,rental_weekly_price,rental_monthly_price,state)
ON public.listings TO authenticated;
GRANT UPDATE (title,description,category,price,currency,country,city,condition,status,image_urls,available_for_sale,available_for_rent,rental_daily_price,rental_weekly_price,rental_monthly_price,state)
ON public.listings TO authenticated;

GRANT INSERT (buyer_id,full_name,country,phone,document_path,document_name,status)
ON public.buyer_verification_requests TO authenticated;
GRANT UPDATE (status,admin_notes,reviewed_by,reviewed_at,updated_at)
ON public.buyer_verification_requests TO authenticated;

GRANT INSERT (seller_id,business_name,seller_type,country,city,phone,website,document_path,document_name,status)
ON public.seller_verifications TO authenticated;
GRANT UPDATE (business_name,seller_type,country,city,phone,website,document_path,document_name,status,admin_notes,reviewed_by,reviewed_at,updated_at)
ON public.seller_verifications TO authenticated;

GRANT INSERT (listing_id,caller_id,callee_id,call_type,status,offer)
ON public.call_sessions TO authenticated;
GRANT UPDATE (status,answer)
ON public.call_sessions TO authenticated;

GRANT INSERT (call_id,sender_id,signal_type,payload)
ON public.call_signals TO authenticated;

GRANT INSERT (listing_id,reporter_id,reason,details,status)
ON public.listing_reports TO authenticated;
GRANT UPDATE (status)
ON public.listing_reports TO authenticated;

GRANT INSERT (listing_id,sender_id,recipient_id,message)
ON public.messages TO authenticated;

GRANT INSERT (message_id,listing_id,sender_id,recipient_id,storage_path,mime_type,duration_seconds)
ON public.message_attachments TO authenticated;

GRANT INSERT (listing_id,owner_id,recipient_id,latitude,longitude,accuracy,expires_at)
ON public.location_shares TO authenticated;
GRANT UPDATE (listing_id,owner_id,recipient_id,latitude,longitude,accuracy,expires_at)
ON public.location_shares TO authenticated;
