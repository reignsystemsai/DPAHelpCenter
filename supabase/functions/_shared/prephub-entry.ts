export async function prephubEntry(client:any,lead:string,destination:"prephub"|"application"="prephub"){
 const {data,error}=await client.rpc("prephub_issue_entry_link",{p_lead:lead,p_destination:destination});
 if(error||!data)throw Error("Personal sign-in link unavailable");
 const path=destination==="application"?"/application/#entry=":"/prephub/open.html#";
 return "https://www.dpahelpcenter.com"+path+encodeURIComponent(data);
}
// Signed in, straight to Savings & Fees. For people who told us they have $0 saved.
export const noSavings=(assessment:any)=>String(assessment?.savings_range??"")==="0";
export async function savingsPage(client:any,lead:string){const url=new URL(await prephubEntry(client,lead));url.searchParams.set("view","savings");return url.href;}
