/** The return-case lifecycle statuses (mirrors the wire union — clients keep
 *  their own named type aliases; the sets below accept any status string). */
export type ReturnCaseStatus =
  | 'requested'
  | 'evidence_review'
  | 'approved'
  | 'rejected'
  | 'reverse_shipped'
  | 'received'
  | 'inspected'
  | 'remedy_proposed'
  | 'remedy_accepted'
  | 'refund_confirmed'
  | 'appealed'
  | 'closed';

/** States in which a buyer may still change return evidence. */
export declare const RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES: ReadonlySet<ReturnCaseStatus>;

/** States in which the buyer may withdraw their return request. */
export declare const RETURN_CASE_BUYER_WITHDRAWABLE_STATUSES: ReadonlySet<ReturnCaseStatus>;
