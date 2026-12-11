-- Assign the gold badge to the two existing LangBlue brand profiles and Power 👨.
update public.community_profiles
set gold_verified=true
where lower(username) in ('langblue','langblueofficial')
   or lower(display_name) in ('power 👨','power');
