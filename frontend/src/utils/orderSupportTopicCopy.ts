const TOPIC_LABEL_KEYS: Record<string, string> = {
  not_received: 'support:orderSupport.topicNotReceived',
  not_as_described: 'support:orderSupport.topicNotAsDescribed',
  damaged: 'support:orderSupport.topicDamaged',
  wrong_item: 'support:orderSupport.topicWrongItem',
  counterfeit: 'orders:issue.counterfeit.label',
  parcel_issue: 'orders:issue.parcelIssue.label',
  missing_contents: 'orders:issue.missingContents.label',
  carrier_not_scanned: 'orders:issue.carrierNotScanned.label',
  delivery_delayed: 'orders:issue.deliveryDelayed.label',
  parcel_not_found: 'orders:issue.parcelNotFound.label',
  item_problem: 'orders:issue.itemProblem.label',
  return: 'support:orderSupport.topicReturn',
  payment_issue: 'support:orderSupport.topicPayment',
  other: 'support:orderSupport.topicOther',
};

export function orderSupportTopicLabelKey(topicId: string): string | undefined {
  return Object.hasOwn(TOPIC_LABEL_KEYS, topicId) ? TOPIC_LABEL_KEYS[topicId] : undefined;
}
