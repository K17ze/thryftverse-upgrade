/**
 * Notifications view-model — pure derivations for the /notifications feed.
 * Normalises the NotificationEntry feed into one row model, aggregates
 * same-subject events into group cards, and buckets rows into the mobile
 * section grammar: a "Needs attention" bucket of action-required events
 * ahead of the day sections (Today / Yesterday / Earlier), newest-first
 * inside each. Kind filtering lives in the filter chips and overflow
 * sheet, not in the sectioning. No React, no theme — safe to unit-test.
 *
 * Decomposed into modular domain units:
 * - model/notificationTypes.ts: Row model, filters, accents, event types
 * - model/notificationAdapters.ts: Legacy and entry adapters, deep links
 * - model/notificationAggregation.ts: 24h social and item group cards
 * - model/notificationSections.ts: Day bucketing and attention ordering
 * - model/notificationFiltering.ts: Filter predicates, count mapping, empty states
 */

export * from './model/notificationTypes';
export * from './model/notificationAdapters';
export * from './model/notificationAggregation';
export * from './model/notificationSections';
export * from './model/notificationFiltering';
