const decimal=value=>Number.isFinite(Number(value))?Math.max(0,Number(value)):0;
const integer=value=>Math.floor(decimal(value));

export function metaDate(time,zone){
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(time)
  .map(part=>[part.type,part.value]));
 return parts.year+"-"+parts.month+"-"+parts.day;
}

function localBucket(day,hour,zone){
 const inferred=Date.parse(day+"T"+String(hour).padStart(2,"0")+":00:00Z");
 const formatter=new Intl.DateTimeFormat("en-US",{timeZone:zone,timeZoneName:"longOffset"});
 let timestamp=inferred;
 for(let i=0;i<3;i++){
  const offset=formatter.formatToParts(timestamp).find(part=>part.type==="timeZoneName")?.value;
  const match=/^GMT([+-])(\d{2}):(\d{2})$/.exec(offset||"");
  const minutes=match?(Number(match[2])*60+Number(match[3]))*(match[1]==="-"?-1:1):0;
  const next=inferred-minutes*60000;
  if(next===timestamp)break;
  timestamp=next;
 }
 return new Date(timestamp).toISOString();
}

export function metaRow(row,kind,account){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(row.date_start||"")||!/^\d+$/.test(row.ad_id||"")||!/^\d+$/.test(row.campaign_id||""))return null;
 const slot=kind==="hour"?/^(\d{2}):/.exec(row.hourly_stats_aggregated_by_advertiser_time_zone||""):null;
 if(kind==="hour"&&(!slot||+slot[1]>23))return null;
 const leads=Array.isArray(row.actions)?row.actions.find(x=>x.action_type==="lead"):null;
 return {bucket_at:localBucket(row.date_start,slot?+slot[1]:0,account.timezone_name),interval_kind:kind,
  campaign_id:row.campaign_id,campaign_name:String(row.campaign_name||"").slice(0,180),
  ad_id:row.ad_id,ad_name:String(row.ad_name||"").slice(0,180),currency:account.currency,
  spend:decimal(row.spend),impressions:integer(row.impressions),clicks:integer(row.clicks),
  reach:kind==="day"&&row.reach!=null?integer(row.reach):null,provider_leads:leads?integer(leads.value):null,
  synced_at:new Date().toISOString()};
}

async function graph(url,key){
 if(url.protocol!=="https:"||url.hostname!=="graph.facebook.com")throw Error("Unexpected Meta endpoint");
 // Access tokens are sent only as an authorization header, including during pagination.
 url.searchParams.delete("access_token");
 const response=await fetch(url,{headers:{Authorization:"Bearer "+key},redirect:"error",signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw Error("Meta Insights returned HTTP "+response.status);
 return response.json();
}

export async function metaSync(config,save){
 const {account,key,version}=config;
 if(!account||!key||!version)return {connected:false,detail:"Meta Ads credentials are not configured."};
 if(!/^(?:act_)?\d+$/.test(account)||!/^v\d+\.\d+$/.test(version))return {connected:false,detail:"Meta Ads account ID or API version is invalid."};
 const endpoint=new URL("https://graph.facebook.com/"+version+"/act_"+account.replace(/^act_/,""));
 const accountUrl=new URL(endpoint);
 accountUrl.searchParams.set("fields","currency,timezone_name");
 const details=await graph(accountUrl,key);
 if(!/^[A-Z]{3}$/.test(details.currency||"")||!details.timezone_name)throw Error("Meta did not return currency and time zone");
 const until=metaDate(Date.now(),details.timezone_name),since=metaDate(Date.now()-86400000,details.timezone_name);
 let count=0,truncated=false;
 for(const kind of ["hour","day"]){
  let link=new URL(endpoint.href+"/insights");
  link.search=new URLSearchParams({level:"ad",time_range:JSON.stringify({since,until}),time_increment:"1",limit:"200",
   fields:"campaign_id,campaign_name,ad_id,ad_name,spend,impressions,clicks,actions,date_start"+(kind==="day"?",reach":"")});
  if(kind==="hour")link.searchParams.set("breakdowns","hourly_stats_aggregated_by_advertiser_time_zone");
  for(let pages=0;link&&pages<3;pages++){
   const response=await graph(link,key);
   const rows=(response.data||[]).map(row=>metaRow(row,kind,details)).filter(Boolean);
   if(rows.length){await save(rows);count+=rows.length;}
   link=response.paging?.next?new URL(response.paging.next):null;
  }
  truncated||=!!link;
 }
 return {connected:true,rows:count,truncated};
}

export async function metaDelivery(config,save){
 const {account,key,version}=config;
 if(!key)return {connected:false,detail:"Awaiting Meta ads_read token."};
 if(!/^act_\d+$/.test(account)||!/^v\d+\.\d+$/.test(version))
  return {connected:false,detail:"Meta Ads account ID or API version is invalid."};
 let link=new URL("https://graph.facebook.com/"+version+"/"+account+"/campaigns");
 link.search=new URLSearchParams({fields:"id,name,status,effective_status,issues_info",limit:"100"});
 const campaigns=[];
 for(let page=0;link&&page<3;page++){
  const response=await graph(link,key);
  for(const row of response.data||[]){
   if(!/^\d+$/.test(row.id||""))continue;
   const hasIssue=Array.isArray(row.issues_info)&&row.issues_info.length>0;
   campaigns.push({id:row.id,name:String(row.name||"").replace(/\s+/g," ").slice(0,180),
    configured:String(row.status||"UNKNOWN"),effective:String(row.effective_status||"UNKNOWN"),has_issue:hasIssue});
  }
  link=response.paging?.next?new URL(response.paging.next):null;
 }
 const on=campaigns.filter(row=>row.configured==="ACTIVE");
 const issues=on.filter(row=>row.has_issue||row.effective==="WITH_ISSUES");
 const effective=on.filter(row=>row.effective==="ACTIVE"&&!row.has_issue);
 const summary=(link?"At least ":"")+campaigns.length+" campaigns checked. "+on.length+" switched on, "+
  effective.length+" marked active without reported campaign issues, "+issues.length+" switched on with delivery issues."+
  (issues.length?" Affected: "+issues.slice(0,4).map(row=>row.name||row.id).join(", ")+".":"")+
  " An active status alone does not confirm impressions.";
 await save({account_id:account,source:"meta_api",captured_at:new Date().toISOString(),summary,campaigns});
 return {connected:true,campaigns:campaigns.length,issues:issues.length,truncated:!!link};
}
