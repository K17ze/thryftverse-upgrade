-- 405: Seed the published buyer-protection policy document the PDP projection reads.
-- The commerce projection is fail-closed (charter §37.5): protectionPolicy renders
-- only when a published 'buyer_protection' row exists; no row, no claim. Before this
-- migration the projection hardcoded the claim, which asserted a trust signal with
-- no backend row behind it.
INSERT INTO policy_documents (
  policy_key,
  version,
  status,
  title,
  summary,
  body,
  published_at
)
VALUES (
  'buyer_protection',
  1,
  'published',
  'Buyer Protection',
  'Items covered by Thryftverse Buyer Protection. If your item doesn’t arrive or doesn’t match the description, you may be eligible for a refund.',
  'Thryftverse Buyer Protection covers eligible purchases end to end. Funds are reserved when an order is placed and released to the seller only after delivery is confirmed. If an item does not arrive, or does not match its description, open a claim inside the coverage window; Thryftverse reviews the claim against the order record and carrier evidence. Coverage terms may vary by jurisdiction; the published version in force at order time governs.',
  NOW()
)
ON CONFLICT (policy_key) WHERE status = 'published' DO NOTHING;