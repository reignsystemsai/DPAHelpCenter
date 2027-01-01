// The owner's back-end view of a client's PREPHUB. share is 'admin:<client id>'. Checked on every request: active, and the owner. Nobody else on the team.
export const adminId=(share:unknown)=>typeof share==='string'&&/^admin:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(share)?share.slice(6):'';
export async function adminLead(db:any,uid:string,share:unknown,fields='id,lead_id,user_id'){
 const id=adminId(share);if(!id)return null;
 const m=await db.from('manager_members').select('role,active').eq('user_id',uid).maybeSingle();if(m.error)throw m.error;
 if(!m.data?.active||m.data.role!=='owner')return null;
 const l=await db.from('prephub_leads').select(fields).eq('id',id).maybeSingle();if(l.error)throw l.error;return l.data||null;
}
// A record of what was opened or changed from the back end, and when.
export async function adminNote(db:any,uid:string,lead:string,what:string,data:unknown={}){
 const r=await db.from('prephub_workflow_events').insert({lead_id:lead,event_key:'admin:'+crypto.randomUUID(),event_type:what,data:{actor_id:uid,...(data as object)}});if(r.error)console.error('admin note',r.error.code);
}
