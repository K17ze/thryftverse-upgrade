'use strict';
function isRecord(value){return !!value&&typeof value==='object'&&!Array.isArray(value);}
function parseFxDomainErrorResponse(value){
  if(!isRecord(value)||value.ok!==false||typeof value.error!=='string'||!value.error.trim()||typeof value.code!=='string'||!value.code.trim())throw new TypeError('Invalid FX domain error response');
  return {...value};
}
function parseBeneficiaryPayload(value){
  if(!isRecord(value))throw new TypeError('Invalid beneficiary response');
  for(const key of ['id','userId','displayName','countryCode','currency','accountType','status'])if(typeof value[key]!=='string'||!value[key])throw new TypeError(`Invalid beneficiary response: ${key}`);
  if(!/^[A-Z]{2}$/.test(value.countryCode)||!/^[A-Z]{3}$/.test(value.currency))throw new TypeError('Invalid beneficiary response: country or currency');
  if(value.legalName!==null&&typeof value.legalName!=='string')throw new TypeError('Invalid beneficiary response: legalName');
  if(!isRecord(value.fields)||!isRecord(value.validation))throw new TypeError('Invalid beneficiary response: fields or validation');
  for(const key of ['createdAt','updatedAt'])if(value[key]!==null&&typeof value[key]!=='string')throw new TypeError(`Invalid beneficiary response: ${key}`);
  return {...value};
}
function parseBeneficiaryResponse(value){
  if(!isRecord(value)||value.ok!==true)throw new TypeError('Invalid beneficiary response envelope');
  return {...value,beneficiary:parseBeneficiaryPayload(value.beneficiary)};
}
function parseBeneficiariesResponse(value){
  if(!isRecord(value)||value.ok!==true||!Array.isArray(value.beneficiaries))throw new TypeError('Invalid beneficiaries response envelope');
  return {...value,beneficiaries:value.beneficiaries.map(parseBeneficiaryPayload)};
}
function parseTransferPayload(value){
  if(!isRecord(value))throw new TypeError('Invalid transfer response');
  for(const key of ['sourceAmountMinor','targetAmountMinor'])if(typeof value[key]!=='string'||!/^\d+$/.test(value[key]))throw new TypeError('Invalid transfer response: minor units must be decimal strings');
  const requiredStrings=['id','userId','walletId','sourceCurrency','sourceAmountMinor','targetCurrency','targetAmountMinor','state','createdAt','updatedAt'];
  for(const key of requiredStrings)if(typeof value[key]!=='string'||!value[key])throw new TypeError(`Invalid transfer response: ${key}`);
  if(!/^\d+$/.test(value.sourceAmountMinor)||!/^\d+$/.test(value.targetAmountMinor))throw new TypeError('Invalid transfer response: minor units');
  if(!/^[A-Z]{3}$/.test(value.sourceCurrency)||!/^[A-Z]{3}$/.test(value.targetCurrency))throw new TypeError('Invalid transfer response: currency');
  for(const key of ['fxQuoteId','beneficiaryId','rail','railRef','uetr','failureCode','failureMessage','idempotencyKey','txId','fundedAt','completedAt'])if(value[key]!==null&&typeof value[key]!=='string')throw new TypeError(`Invalid transfer response: ${key}`);
  return {...value};
}
function parseCreateTransferResponse(value){
  if(!isRecord(value)||value.ok!==true||typeof value.replayed!=='boolean')throw new TypeError('Invalid transfer response envelope');
  return {...value,transfer:parseTransferPayload(value.transfer)};
}
function parseTransfersResponse(value){
  if(!isRecord(value)||value.ok!==true||!Array.isArray(value.transfers))throw new TypeError('Invalid transfers response envelope');
  return {...value,transfers:value.transfers.map(parseTransferPayload)};
}
function parseTransferResponse(value){
  if(!isRecord(value)||value.ok!==true)throw new TypeError('Invalid transfer response envelope');
  return {...value,transfer:parseTransferPayload(value.transfer)};
}
function parseOrFxError(value, parser){
  if(isRecord(value)&&value.ok===false)return parseFxDomainErrorResponse(value);
  return parser(value);
}
function parseBeneficiaryOrFxError(value){
  return parseOrFxError(value,parseBeneficiaryResponse);
}
function parseBeneficiariesOrFxError(value){
  return parseOrFxError(value,parseBeneficiariesResponse);
}
function parseTransferOrFxError(value){return parseOrFxError(value,parseTransferResponse);}
function parseCreateTransferOrFxError(value){return parseOrFxError(value,parseCreateTransferResponse);}
function parseTransfersOrFxError(value){return parseOrFxError(value,parseTransfersResponse);}
exports.parseTransferPayload=parseTransferPayload;
exports.parseCreateTransferResponse=parseCreateTransferResponse;
exports.parseTransfersResponse=parseTransfersResponse;
exports.parseTransferResponse=parseTransferResponse;
exports.parseBeneficiaryPayload=parseBeneficiaryPayload;
exports.parseBeneficiaryResponse=parseBeneficiaryResponse;
exports.parseBeneficiariesResponse=parseBeneficiariesResponse;
exports.parseBeneficiaryOrFxError=parseBeneficiaryOrFxError;
exports.parseBeneficiariesOrFxError=parseBeneficiariesOrFxError;
exports.parseFxDomainErrorResponse=parseFxDomainErrorResponse;
exports.parseTransferOrFxError=parseTransferOrFxError;
exports.parseCreateTransferOrFxError=parseCreateTransferOrFxError;
exports.parseTransfersOrFxError=parseTransfersOrFxError;
