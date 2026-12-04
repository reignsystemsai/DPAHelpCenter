import {test} from "node:test";
import assert from "node:assert/strict";
import {metaRow,metaDate} from "./meta.mjs";
test("hourly Meta rows use ad-account time zone, with reach unavailable",()=>{
 const record=metaRow({date_start:"2026-12-04",ad_id:"9",campaign_id:"8",
  hourly_stats_aggregated_by_advertiser_time_zone:"09:00:00 - 09:59:59",impressions:"51",clicks:"2",reach:"40",spend:"2.86",
  actions:[{action_type:"lead",value:"1"}]},"hour",{timezone_name:"America/New_York",currency:"USD"});
 assert.equal(record.bucket_at,"2026-12-04T14:00:00.000Z");
 assert.equal(record.reach,null);
 assert.equal(record.spend,2.86);
 assert.equal(record.provider_leads,1);
 assert.equal(metaDate(Date.parse("2026-12-05T01:00:00Z"),"America/New_York"),"2026-12-04");
});
