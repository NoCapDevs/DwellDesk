-- 1.19: an ID document whose file has been deleted. Own file: a new enum value can't be used
-- in the transaction that adds it. Spec: docs/specs/2026-12-15-privacy-operations/spec.md
alter type public.id_doc_status add value if not exists 'deleted';
