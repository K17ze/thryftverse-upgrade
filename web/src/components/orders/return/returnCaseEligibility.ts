import type { ReturnCaseStatus } from '@/lib/contracts/domain';

export function buyerMayChangeReturnEvidence(status: ReturnCaseStatus): boolean {
  return status === 'requested' || status === 'evidence_review';
}

export function buyerMayWithdrawReturn(status: ReturnCaseStatus): boolean {
  return status === 'requested' || status === 'evidence_review' || status === 'approved';
}
