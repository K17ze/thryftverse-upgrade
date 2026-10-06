-- 345: Support knowledge truth corrections.
--
-- Migration 152 seeded articles whose claims contradict what the backend
-- enforces. Support knowledge is a published surface — a wrong article is a
-- live policy lie, not a typo.
--
--   * artv_fees_v1 claimed "ThryftVerse charges a 5% service fee on each
--     sale, plus a fixed transaction fee of £0.70" deducted from the
--     seller's payout. Ledger truth is the inverse: the platform charge
--     (COMMERCE_PLATFORM_CHARGE_RATE 5% + COMMERCE_PLATFORM_CHARGE_FIXED_GBP
--     £0.70, floor 2%, src/index.ts) is the BUYER-side
--     buyer_protection_fee_gbp added to the checkout total. Escrow release
--     credits the seller's seller_payable with the full subtotal
--     (releaseCommerceOrderEscrowToSeller) — no commission is deducted.
--   * artv_platform_charge_v1 and artv_cancellation_v1 claimed a 2-day
--     claim window. returns.ts enforces RETURN_WINDOW_DAYS = 14 measured
--     from delivery (gated at returns.ts:523-528).
--
-- The schema is versioned for governance: v1 rows are closed with
-- effective_to and replaced by corrected v2 bodies, and stale chunks are
-- deleted so the tsvector search surface stops ranking the wrong claims.
-- Idempotent throughout.

-- ── Close out the superseded versions ──
UPDATE support_article_versions
SET effective_to = NOW()
WHERE id IN ('artv_fees_v1', 'artv_platform_charge_v1', 'artv_cancellation_v1')
  AND effective_to IS NULL;

-- Chunks join straight to versions in search — a superseded version must
-- not remain findable.
DELETE FROM support_article_chunks
WHERE article_version_id IN ('artv_fees_v1', 'artv_platform_charge_v1', 'artv_cancellation_v1');

-- ── v2: Fees and pricing ──
INSERT INTO support_article_versions (id, article_id, version, title, body_markdown, jurisdiction, effective_from, effective_to, approved_by, approved_at, checksum, created_at)
SELECT 'artv_fees_v2', 'art_fees_and_pricing', 2,
  'Fees and pricing',
  'There is no selling fee. Sellers keep 100% of the item price — nothing is deducted from the sale.

Buyers pay a Buyer Protection fee at checkout: 5% of the item price plus £0.70, never less than 2% of the item price. It is included in the total shown before payment.

The fee funds secure payment handling, delivery-issue investigation and full refunds when an item does not arrive or is not as described. There is no separate payment-processing charge.

For auction listings, the same Buyer Protection fee applies to the winning bid.

Promoted listings are an optional flat daily fee chosen by the seller — they never come out of a sale.',
  NULL, NOW(), NULL, NULL, NOW(),
  encode(sha256('artv_fees_v2'::bytea), 'hex'), NOW()
WHERE NOT EXISTS (SELECT 1 FROM support_article_versions WHERE id = 'artv_fees_v2');

-- ── v2: Platform charge and buyer protection (14-day claim window) ──
INSERT INTO support_article_versions (id, article_id, version, title, body_markdown, jurisdiction, effective_from, effective_to, approved_by, approved_at, checksum, created_at)
SELECT 'artv_platform_charge_v2', 'art_platform_charge', 2,
  'Platform charge and buyer protection',
  'ThryftVerse applies a platform charge to each checkout, paid by the buyer. This funds secure payments, delivery issue handling, and buyer support if an item does not arrive or is significantly misdescribed.

If your item does not arrive or does not match the description, you can file a buyer protection claim within 14 days of delivery. The platform charge covers:
- Secure payment processing
- Delivery issue investigation
- Refund processing for eligible claims
- Seller dispute resolution

To file a claim, go to the order detail page, tap "Buyer Protection", and select "File a claim".',
  NULL, NOW(), NULL, NULL, NOW(),
  encode(sha256('artv_platform_charge_v2'::bytea), 'hex'), NOW()
WHERE NOT EXISTS (SELECT 1 FROM support_article_versions WHERE id = 'artv_platform_charge_v2');

-- ── v2: Cancellation and returns (14-day claim window) ──
INSERT INTO support_article_versions (id, article_id, version, title, body_markdown, jurisdiction, effective_from, effective_to, approved_by, approved_at, checksum, created_at)
SELECT 'artv_cancellation_v2', 'art_cancellation_returns', 2,
  'Cancellation and returns',
  'Buyers can request a cancellation within 1 hour of purchase. After that, the order may have been accepted and paid for by the seller.

Returns and issue handling are covered under our platform charge support policy when items do not match the description. To request a return:
1. Go to the order detail page
2. Tap "Support" or "Buyer Protection"
3. Select "Not as described" or "Item arrived damaged"
4. Provide details and evidence photos

You must file a claim within 14 days of delivery.',
  NULL, NOW(), NULL, NULL, NOW(),
  encode(sha256('artv_cancellation_v2'::bytea), 'hex'), NOW()
WHERE NOT EXISTS (SELECT 1 FROM support_article_versions WHERE id = 'artv_cancellation_v2');

-- ── Repopulate chunks for the new versions ──
INSERT INTO support_article_chunks (id, article_version_id, ordinal, text)
SELECT 'chunk_' || v.id || '_0', v.id, 0, v.title || E'\n\n' || v.body_markdown
FROM support_article_versions v
WHERE v.id IN ('artv_fees_v2', 'artv_platform_charge_v2', 'artv_cancellation_v2')
  AND NOT EXISTS (SELECT 1 FROM support_article_chunks c WHERE c.article_version_id = v.id);
