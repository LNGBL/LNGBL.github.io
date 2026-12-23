-- Pin every remaining SECURITY DEFINER function that used a writable schema
-- in its search_path. All application objects referenced by these functions
-- are schema-qualified, so an empty path prevents object-shadowing attacks.
ALTER FUNCTION public.calculate_favorite_engagement_reward(uuid, integer) SET search_path = '';
ALTER FUNCTION public.distribute_peer_learning() SET search_path = '';
ALTER FUNCTION public.get_public_landing_stats_internal(boolean) SET search_path = '';
ALTER FUNCTION public.get_public_landing_stats_internal(boolean, text) SET search_path = '';
ALTER FUNCTION public.handle_new_user() SET search_path = '';
ALTER FUNCTION public.redeem_activation_code(uuid, text, text[]) SET search_path = '';
ALTER FUNCTION public.review_subscription_payment(uuid, uuid, text, text) SET search_path = '';
