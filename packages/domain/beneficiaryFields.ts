import type {BeneficiaryAccountType} from '../contracts/transfers';
// ── Account types ────────────────────────────────────────────────────

export interface AccountTypeOption {
  value: BeneficiaryAccountType;
  label: string;
  /** One-line rail description shown under the picker. */
  description: string;
}

export const ACCOUNT_TYPE_OPTIONS: AccountTypeOption[] = [
  {
    value: 'iban',
    label: 'IBAN',
    description: 'SEPA / IBAN account — International Bank Account Number, optional BIC for cross-border routing.',
  },
  {
    value: 'sort_code',
    label: 'UK sort code',
    description: 'UK domestic account — 6-digit sort code plus local account number.',
  },
  {
    value: 'aba',
    label: 'US routing (ABA)',
    description: 'US domestic account — 9-digit ABA routing number plus account number.',
  },
  {
    value: 'ifsc',
    label: 'Indian IFSC',
    description: 'Indian domestic account — 11-character IFSC plus account number.',
  },
  {
    value: 'swift_code',
    label: 'SWIFT / BIC',
    description: 'Cross-border SWIFT account — BIC plus a local account number or reference.',
  },
  {
    value: 'local_account',
    label: 'Local account',
    description: 'Generic local bank account — account number with optional bank details.',
  },
];

export interface BeneficiaryFieldSpec {
  /** Key inside the beneficiary `fields` payload. */
  name: string;
  label: string;
  required: boolean;
  placeholder?: string;
  inputMode?: 'text' | 'numeric' | 'decimal';
  /** Uppercase + strip spaces/dashes the way the server normalises. */
  normalize?: 'upper' | 'digits';
}

/**
 * Ordered input specs per account type — required fields first, then the
 * optional set the server accepts (anything else it stores but cannot
 * validate is still persisted under fields).
 */
export const BENEFICIARY_FIELD_SPECS: Record<BeneficiaryAccountType, BeneficiaryFieldSpec[]> = {
  iban: [
    { name: 'iban', label: 'IBAN', required: true, placeholder: 'GB29 NWBK 6016 1331 9268 19', normalize: 'upper' },
    { name: 'bic', label: 'BIC / SWIFT code', required: false, placeholder: 'NWBKGB2L', normalize: 'upper' },
    { name: 'accountHolder', label: 'Account holder name', required: false },
  ],
  sort_code: [
    { name: 'sortCode', label: 'Sort code', required: true, placeholder: '04-06-75', inputMode: 'numeric', normalize: 'digits' },
    { name: 'accountNumber', label: 'Account number', required: true, placeholder: '12345678', inputMode: 'numeric', normalize: 'digits' },
    { name: 'accountHolder', label: 'Account holder name', required: false },
  ],
  aba: [
    { name: 'routingNumber', label: 'Routing number (ABA)', required: true, placeholder: '021000021', inputMode: 'numeric', normalize: 'digits' },
    { name: 'accountNumber', label: 'Account number', required: true, placeholder: '123456789', inputMode: 'numeric', normalize: 'digits' },
    { name: 'accountHolder', label: 'Account holder name', required: false },
    { name: 'accountType', label: 'Account type (e.g. checking)', required: false },
  ],
  ifsc: [
    { name: 'ifsc', label: 'IFSC', required: true, placeholder: 'SBIN0123456', normalize: 'upper' },
    { name: 'accountNumber', label: 'Account number', required: true, placeholder: '12345678901', inputMode: 'numeric', normalize: 'digits' },
    { name: 'accountHolder', label: 'Account holder name', required: false },
  ],
  swift_code: [
    { name: 'bic', label: 'BIC / SWIFT code', required: true, placeholder: 'NWBKGB2L', normalize: 'upper' },
    { name: 'accountNumber', label: 'Account number or reference', required: true },
    { name: 'accountHolder', label: 'Account holder name', required: false },
    { name: 'bankName', label: 'Bank name', required: false },
    { name: 'bankAddress', label: 'Bank address', required: false },
  ],
  local_account: [
    { name: 'accountNumber', label: 'Account number', required: true },
    { name: 'accountHolder', label: 'Account holder name', required: false },
    { name: 'bankName', label: 'Bank name', required: false },
    { name: 'bankCode', label: 'Bank code', required: false },
  ],
};

/** Human label for a `fields` key (transfer/beneficiary detail rows). */
export const FIELD_LABELS: Record<string, string> = {
  iban: 'IBAN',
  bic: 'BIC / SWIFT',
  sortCode: 'Sort code',
  accountNumber: 'Account number',
  routingNumber: 'Routing number',
  ifsc: 'IFSC',
  accountHolder: 'Account holder',
  accountType: 'Account type',
  bankName: 'Bank name',
  bankAddress: 'Bank address',
  bankCode: 'Bank code',
};

export function accountTypeLabel(accountType: string): string {
  return ACCOUNT_TYPE_OPTIONS.find((o) => o.value === accountType)?.label ?? accountType;
}

// ── Destination countries ────────────────────────────────────────────
// Corridors reachable with the supported payout currencies: GBP (GB and
// crown dependencies), EUR (Eurozone + EUR-adjacent IBAN members),
// USD, CAD, AUD, AED, INR, NGN, JPY home markets. The server only
// requires a valid ISO alpha-2 code — this list is a UX scope, not a
// fabricated capability claim.

export interface DestinationCountry {
  code: string;
  name: string;
}

export const DESTINATION_COUNTRIES: DestinationCountry[] = [
  { code: 'GB', name: 'United Kingdom' },
  { code: 'GG', name: 'Guernsey' },
  { code: 'IM', name: 'Isle of Man' },
  { code: 'JE', name: 'Jersey' },
  { code: 'GI', name: 'Gibraltar' },
  { code: 'IE', name: 'Ireland' },
  { code: 'AT', name: 'Austria' },
  { code: 'BE', name: 'Belgium' },
  { code: 'HR', name: 'Croatia' },
  { code: 'CY', name: 'Cyprus' },
  { code: 'EE', name: 'Estonia' },
  { code: 'FI', name: 'Finland' },
  { code: 'FR', name: 'France' },
  { code: 'DE', name: 'Germany' },
  { code: 'GR', name: 'Greece' },
  { code: 'IT', name: 'Italy' },
  { code: 'LV', name: 'Latvia' },
  { code: 'LT', name: 'Lithuania' },
  { code: 'LU', name: 'Luxembourg' },
  { code: 'MT', name: 'Malta' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'PT', name: 'Portugal' },
  { code: 'SK', name: 'Slovakia' },
  { code: 'SI', name: 'Slovenia' },
  { code: 'ES', name: 'Spain' },
  { code: 'US', name: 'United States' },
  { code: 'CA', name: 'Canada' },
  { code: 'AU', name: 'Australia' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'IN', name: 'India' },
  { code: 'NG', name: 'Nigeria' },
  { code: 'JP', name: 'Japan' },
  { code: 'CH', name: 'Switzerland' },
  { code: 'NO', name: 'Norway' },
  { code: 'SE', name: 'Sweden' },
  { code: 'DK', name: 'Denmark' },
  { code: 'PL', name: 'Poland' },
  { code: 'CZ', name: 'Czechia' },
  { code: 'HU', name: 'Hungary' },
  { code: 'RO', name: 'Romania' },
  { code: 'BG', name: 'Bulgaria' },
  { code: 'IS', name: 'Iceland' },
];

export function countryName(code: string): string {
  return DESTINATION_COUNTRIES.find((c) => c.code === code)?.name ?? code;
}

