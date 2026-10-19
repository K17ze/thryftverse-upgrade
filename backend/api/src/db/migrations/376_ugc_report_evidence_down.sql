-- Rollback for 376_ugc_report_evidence.

DROP INDEX IF EXISTS ugc_report_evidence_asset_idx;
DROP INDEX IF EXISTS ugc_report_evidence_report_idx;
DROP TABLE IF EXISTS ugc_report_evidence;
