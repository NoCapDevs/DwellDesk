-- Move-out (roadmap 1.17): the deposit paying the last dues is recorded as a confirmed payment
-- with method 'deposit', so bills clear the usual way. It never counts as money collected.
-- Its own migration so the new value is committed before anything uses it.
alter type public.payment_method add value if not exists 'deposit';
