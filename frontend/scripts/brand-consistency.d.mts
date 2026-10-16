export declare const DISPLAY: string;
export declare const IDENTIFIER: string;
export declare const LOCKUP: string;

export interface BrandContractResult {
  filesScanned: number;
  acceptedCounts: Record<string, number>;
  violations: Array<{ file: string; line: number; form: string; rule: string; text: string }>;
  staleExceptions: Array<{ file: string; reason: string }>;
  unallowedLockup: string[];
  configFindings: Array<{ field: string; found: unknown; expected: unknown; rule: string }>;
  lockupSites: Array<[string, { count: number; examples: Array<{ line: number; text: string }> }]>;
}

export declare const LOCKUP_EXCEPTIONS: Array<{ file: string; reason: string }>;

export declare function scanBrandConsistency(): BrandContractResult;
