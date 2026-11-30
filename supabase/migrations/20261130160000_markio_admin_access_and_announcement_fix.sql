-- Restore authenticated access to the protected admin RPC wrappers and
-- allow only the founder-guarded announcement RPC to write announcements.
grant usage on schema private to authenticated;

alter function public.markio_publish_announcement(text,text,text,uuid) security definer;
revoke all on function public.markio_publish_announcement(text,text,text,uuid) from public, anon;
grant execute on function public.markio_publish_announcement(text,text,text,uuid) to authenticated;
