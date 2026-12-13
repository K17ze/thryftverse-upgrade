-- 405 down: remove the seeded buyer-protection policy document.
DELETE FROM policy_documents
WHERE policy_key = 'buyer_protection' AND version = 1 AND status = 'published';