export const PREPHUB_TIME_ZONE = "America/New_York";
const HOUR = 3600000;
const localMonth = new Intl.DateTimeFormat("en-US", {timeZone:PREPHUB_TIME_ZONE,year:"numeric",month:"numeric"});
const offset = new Intl.DateTimeFormat("en-US", {timeZone:PREPHUB_TIME_ZONE,timeZoneName:"longOffset"});

export const webinarReminders = [
  {key:"7d",hours:7*24,label:"7 days before"},
  {key:"1d",hours:24,label:"1 day before"},
  {key:"1h",hours:1,label:"1 hour before"}
];

export function nextPrepHubWebinar(now = Date.now()) {
  const local = Object.fromEntries(localMonth.formatToParts(now).map(({type,value})=>[type,value]));
  const event = month => {
    const last = new Date(Date.UTC(Number(local.year), month+1, 0, 19));
    last.setUTCDate(last.getUTCDate()-(last.getUTCDay()+5)%7);
    const name=offset.formatToParts(last).find(part=>part.type==="timeZoneName").value;
    const [,sign,hours,minutes]=name.match(/^GMT([+-])(\d{2}):(\d{2})$/);
    return last.getTime()-(sign==="-"?-1:1)*(Number(hours)*HOUR+Number(minutes)*60000);
  };
  const month=Number(local.month)-1;
  const thisMonth=event(month);
  return thisMonth>now?thisMonth:event(month+1);
}

export function webinarLabel(timestamp) {
  return new Intl.DateTimeFormat("en-US",{
    timeZone:PREPHUB_TIME_ZONE,weekday:"long",month:"long",day:"numeric",year:"numeric",
    hour:"numeric",minute:"2-digit"
  }).format(timestamp)+" Eastern";
}

export function webinarCallNote(timestamp) {
  return "Tell the lead: The next monthly live PREPHUB webinar is "+webinarLabel(timestamp)+
    ". Doug will answer questions about preparing for your first home and down payment assistance.";
}

export function dueWebinarReminder(now, enrolledAt) {
  const event=nextPrepHubWebinar(now);
  const schedule=webinarReminders.map(item=>({...item,due:event-item.hours*HOUR}));
  const index=schedule.findLastIndex(item=>item.due<=now);
  if(index<0||enrolledAt>schedule[index].due)return null;
  return {event,...schedule[index],expires:schedule[index+1]?.due??event};
}


export const webinarBuildup = [
  {key:"28d",days:28,label:"4 weeks before"},
  {key:"21d",days:21,label:"3 weeks before"},
  {key:"14d",days:14,label:"2 weeks before"},
  {key:"7d",days:7,label:"1 week before"}
];

export function dueWebinarBuildup(now,enrolledAt) {
  const event=nextPrepHubWebinar(now);
  const schedule=webinarBuildup.map(item=>({...item,due:event-item.days*24*HOUR}));
  const index=schedule.findLastIndex(item=>item.due<=now);
  if(index<0||enrolledAt>schedule[index].due)return null;
  const expires=schedule[index+1]?.due??event-24*HOUR;
  return now<expires?{...schedule[index],event,expires}:null;
}
