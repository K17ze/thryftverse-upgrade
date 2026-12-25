-- 430 down: drop the coupon-use release trigger and function.
DROP TRIGGER IF EXISTS orders_coupon_release_on_cancel_trigger ON orders;
DROP FUNCTION IF EXISTS release_coupon_use_on_cancel();