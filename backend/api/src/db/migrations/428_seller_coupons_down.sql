-- 428 down: drop the seller-coupon table and its indexes.
DROP INDEX IF EXISTS seller_coupons_seller_idx;
DROP INDEX IF EXISTS seller_coupons_code_key;
DROP TABLE IF EXISTS seller_coupons;