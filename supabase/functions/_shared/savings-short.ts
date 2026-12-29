import {prephubEntry} from "./prephub-entry.ts";
// Signed in, straight to Savings & Fees. For people whose savings fall short of the upfront costs on their home price.
export {savingsShort,loanMatch,priceHigh} from "../../../manager/dpa-readiness-templates.mjs";
export async function savingsPage(client:any,lead:string){const url=new URL(await prephubEntry(client,lead));url.searchParams.set("view","savings");return url.href;}
