-- MARKIO: keep the full published announcement body in each recipient's notification.
-- Announcements support up to 2,000 characters; the notification row must support
-- the same limit so the full message is available to the full-screen announcement dialog.
alter table public.markio_notifications
  drop constraint if exists markio_notifications_body_check;

alter table public.markio_notifications
  add constraint markio_notifications_body_check
  check (char_length(body) <= 2000);
