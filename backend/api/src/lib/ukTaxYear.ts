export interface UkTaxYearPeriod {
  taxYear:string;
  startDate:string;
  endDate:string;
  startInclusive:string;
  endExclusive:string;
  timezone:'Europe/London';
}

/** Convert a London civil midnight to UTC without assuming the server's TZ.
 * April 6 falls in British Summer Time for current UK tax years, so its UTC
 * boundary is 23:00Z on the previous calendar day. */
function londonMidnightUtc(date:string):string {
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if(!match)throw new TypeError('Invalid UK tax-year date');
  const [,yearText,monthText,dayText]=match;
  const target=Date.UTC(Number(yearText),Number(monthText)-1,Number(dayText));
  const local=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(target));
  const parts=Object.fromEntries(local.map(part=>[part.type,part.value]));
  const representedAsUtc=Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day),Number(parts.hour),Number(parts.minute),Number(parts.second));
  return new Date(target-(representedAsUtc-target)).toISOString();
}

export function ukTaxYearPeriod(startYear:number):UkTaxYearPeriod {
  if(!Number.isInteger(startYear)||startYear<1900||startYear>9998)throw new RangeError('Invalid UK tax year');
  const startDate=`${startYear}-04-06`,endDate=`${startYear+1}-04-06`;
  return {taxYear:`${startYear}-${startYear+1}`,startDate,endDate,startInclusive:londonMidnightUtc(startDate),endExclusive:londonMidnightUtc(endDate),timezone:'Europe/London'};
}

export function currentUkTaxYear(now=new Date()):number {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(part=>[part.type,part.value]));
  const year=Number(parts.year),month=Number(parts.month),day=Number(parts.day);
  return month<4||(month===4&&day<6)?year-1:year;
}
