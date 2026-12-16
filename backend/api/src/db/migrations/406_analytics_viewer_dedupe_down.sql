-- Rollback: drop the dedupe anchors. Engagement counters simply lose their
-- server-side window; no other table references this one.
DROP TABLE IF EXISTS analytics_viewer_dedupe;