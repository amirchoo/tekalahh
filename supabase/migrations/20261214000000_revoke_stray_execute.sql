-- Security tidy-up (2026-12-14). These functions were executable by PUBLIC (every role, anon
-- included) from Postgres defaults. None are exploitable today (trigger functions can't be called
-- over the API), but players have no reason to reach them, so close them.
-- Player-facing RPCs are untouched: log_answer, send_feedback, player_count.

-- trigger functions: triggers don't need EXECUTE for the user who fires them
revoke execute on function public.log_revision() from public, anon, authenticated;
revoke execute on function public.stamp() from public, anon, authenticated;
revoke execute on function public.touch_prompt() from public, anon, authenticated;

-- keys_ok (answers check constraint) and game_day (prompts.since default): only roles that write content
revoke execute on function public.keys_ok(text[]) from public, anon;
grant execute on function public.keys_ok(text[]) to authenticated, service_role;
revoke execute on function public.game_day() from public, anon;
grant execute on function public.game_day() to authenticated, service_role;

-- is_admin(): RLS policies and api/_admin.js call it as the signed-in user
revoke execute on function public.is_admin() from public, anon;
