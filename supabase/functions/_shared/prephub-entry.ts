export async function prephubEntry(client:any,lead:string,destination:"prephub"|"application"="prephub"){
 const {data,error}=await client.rpc("prephub_issue_entry_link",{p_lead:lead,p_destination:destination});
 if(error||!data)throw Error("Personal sign-in link unavailable");
 const path=destination==="application"?"/application/#entry=":"/prephub/open.html#";
 return "https://www.dpahelpcenter.com"+path+encodeURIComponent(data);
}
