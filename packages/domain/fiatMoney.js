'use strict';
const exponents={BIF:0,CLP:0,DJF:0,GNF:0,ISK:0,JPY:0,KMF:0,KRW:0,PYG:0,RWF:0,UGX:0,VND:0,VUV:0,XAF:0,XOF:0,XPF:0,BHD:3,IQD:3,JOD:3,KWD:3,LYD:3,OMR:3,TND:3};
function currencyMinorExponent(currency){return exponents[currency.toUpperCase()]??2;}
function decimalToMinor(value,currency){
  const digits=currencyMinorExponent(currency);
  const text=String(value).trim();
  if(!/^\d+(?:\.\d+)?$/.test(text))throw new Error('Enter a positive decimal amount.');
  const [whole,fraction='']=text.split('.');
  if(fraction.length>digits)throw new Error(`${currency} supports ${digits} decimal places.`);
  return (BigInt(whole)*10n**BigInt(digits)+BigInt(fraction.padEnd(digits,'0')||'0')).toString();
}
exports.currencyMinorExponent=currencyMinorExponent;
exports.decimalToMinor=decimalToMinor;
