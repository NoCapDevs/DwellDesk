-- Approval (roadmap 1.9) creates a "Security deposit" bill. New enum values in their own
-- migration so they are committed before anything uses them.
alter type public.invoice_kind add value if not exists 'deposit';
alter type public.invoice_line_kind add value if not exists 'deposit';
