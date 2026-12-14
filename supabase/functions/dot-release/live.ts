export function nextLive(now: Date) {
  const zone = "America/New_York";
  const local = new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit"}).formatToParts(now);
  const year = Number(local.find(p=>p.type==="year")!.value), month = Number(local.find(p=>p.type==="month")!.value);
  for (const offset of [0,1]) {
    const last = new Date(Date.UTC(year,month+offset,0,19));
    last.setUTCDate(last.getUTCDate()-(last.getUTCDay()+5)%7);
    const tz = new Intl.DateTimeFormat("en-US",{timeZone:zone,timeZoneName:"longOffset"}).formatToParts(last);
    const match = /GMT([+-])(\d\d):(\d\d)/.exec(tz.find(p=>p.type==="timeZoneName")!.value)!;
    const at = +last - (match[1]==="-"?-1:1)*(Number(match[2])*60+Number(match[3]))*60_000;
    if (at>+now) return {at,date:new Intl.DateTimeFormat("en-US",{timeZone:zone,month:"long",day:"numeric"}).format(at)};
  }
  throw Error("live_date_unavailable");
}

