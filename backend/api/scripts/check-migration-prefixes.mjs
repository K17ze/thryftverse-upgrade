import { readdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(__dirname, "..", "src", "db", "migrations");

const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql"));

// Rollback files (`NNN_name_down.sql`) pair with their forward migration —
// they are not independent migrations and must not count as duplicate
// prefixes (F03).
const forwardFiles = files.filter((f) => !f.endsWith("_down.sql"));
const rollbackFiles = files.filter((f) => f.endsWith("_down.sql"));

// Only these exact, pre-existing filename groups are tolerated. A prefix
// allowlist would also bless any new migration added with that prefix.
const KNOWN_DUPLICATE_FILE_GROUPS = new Map([
  ["081", ["081_policy_protection_versioning.sql", "081_shipping_quotes_multi_currency.sql"]],
  ["082", ["082_coown_asset_trust_profile.sql", "082_regional_policy_tables.sql"]],
  ["100", ["100_poster_product_tags.sql", "100_seller_risk_tiers.sql"]],
  ["153", ["153_support_procedures_seed.sql", "153_support_vendor_sync.sql"]],
  ["169", ["169_money_journal_kernel.sql", "169_three_way_reconciliation.sql"]],
  ["170", ["170_ai_usage_events_cascade.sql", "170_ledger_account_codes_provider_clearing.sql", "170_look_media_carousel.sql"]],
  ["171", ["171_order_parcel_events_handoff_asserted.sql", "171_taxonomy.sql"]],
  ["173", ["173_emissions_factors.sql", "173_moderation_results_evidence.sql", "173_seller_rights_snapshot.sql"]],
  ["175", ["175_refund_execution.sql", "175_retention_policy.sql"]],
  ["186", ["186_live_bidding_idempotency.sql", "186_moodboard_collaboration_domain.sql"]],
  ["203", ["203_backfill_analytics_v1_to_v2.sql", "203_creator_publications.sql"]],
  ["217", ["217_atpar_pricing_engine.sql", "217_coown_oneze_only_settlement.sql", "217_oneze_neutral_unit_terminology.sql"]],
  ["325", ["325_order_parcel_events_lost_damaged.sql", "325b_media_embeddings_pgvector_prefill.sql"]],
]);

const prefixMap = new Map();

for (const file of forwardFiles) {
  const match = file.match(/^(\d+)/);
  if (!match) continue;
  const prefix = match[1];
  if (!prefixMap.has(prefix)) {
    prefixMap.set(prefix, []);
  }
  prefixMap.get(prefix).push(file);
}

let hasFailures = false;

for (const [prefix, fileList] of prefixMap) {
  const knownFiles = KNOWN_DUPLICATE_FILE_GROUPS.get(prefix);
  const isExactKnownGroup = knownFiles
    && fileList.length === knownFiles.length
    && [...fileList].sort().every((file, index) => file === [...knownFiles].sort()[index]);
  if (fileList.length > 1 && !isExactKnownGroup) {
    hasFailures = true;
    console.error(
      `Duplicate migration prefix ${prefix} found: ${fileList.join(", ")}. Use a unique sequential number for new migrations.`
    );
  } else if (fileList.length > 1) {
    console.warn(
      `Known duplicate migration prefix ${prefix}: ${fileList.join(", ")}. (pre-existing, not blocking)`
    );
  }
}

// Rollback pairing: every `_down.sql` must correspond to a forward
// migration with the same stem (`206_x_down.sql` ↔ `206_x.sql`).
const forwardStems = new Set(forwardFiles.map((f) => f.replace(/\.sql$/, "")));
for (const file of rollbackFiles) {
  const stem = file.replace(/_down\.sql$/, "");
  if (!forwardStems.has(stem)) {
    hasFailures = true;
    console.error(
      `Orphaned rollback migration ${file}: no forward migration ${stem}.sql exists.`
    );
  }
}

if (hasFailures) {
  process.exit(1);
}
