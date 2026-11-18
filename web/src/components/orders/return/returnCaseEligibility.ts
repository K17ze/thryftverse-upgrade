import type { ReturnCaseStatus } from '@/lib/contracts/domain';
import {
  RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES,
  RETURN_CASE_BUYER_WITHDRAWABLE_STATUSES,
} from '../../../../../packages/domain/returnCaseStatus';

export function buyerMayChangeReturnEvidence(status: ReturnCaseStatus): boolean {
  return RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES.has(status);
}

export function buyerMayWithdrawReturn(status: ReturnCaseStatus): boolean {
  return RETURN_CASE_BUYER_WITHDRAWABLE_STATUSES.has(status);
}
