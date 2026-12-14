import {state,type Card,type Proposal,type Thread} from "./types.ts";
const cardNames: Record<string,Card> = {"Start assessment":"assessment","Log in to PREPHUB":"portal",
  "Start application":"application","Save my live spot":"live"};

// Import old evidence in memory, without promoting a recorded callback into a provider receipt.
export function legacy(row: Thread): Thread {
  const pending=state(row).pending[0];
  const quiet=row.fields.dot_quiet_sequence as {inboundAt?:string;status?:string;acceptedAt?:number}|undefined;
  const closed=quiet?.status==="closed" && quiet.inboundAt===row.last_inbound_at;
  const parsedLastDm=Date.parse(row.last_dm_at??"");
  const lastUser=row.history.findLastIndex(turn=>turn.role==="user");
  return {...row,fields:{...row.fields,v3:{...state(row),...(closed?{closedAt:quiet?.acceptedAt??parsedLastDm}:{})}},
    history:row.history.map((turn,index)=>{
      if (turn.role==="user" && !turn.key && pending && index===lastUser) return {...turn,key:pending};
      if (turn.role!=="assistant" || turn.proposal || turn.delivery!=="accepted" || !turn.step || turn.quiet) return turn;
      const cards=(turn.messages??[]).flatMap(item=>item.buttons??[]).flatMap(button=>cardNames[button.caption]?[cardNames[button.caption]]:[]);
      const score=turn.step===7||turn.step===8?Number(row.fields.readiness_score??row.fields.score):NaN;
      const proposal:Proposal={step:turn.step,bubbles:[turn.content],cards,cardAfter:1,
        end:turn.step===10?"none":turn.step===9?"anything_else":cards.includes("assessment")?"task":"question",
        score:Number.isInteger(score)?score:null,areas:Array.isArray(row.fields.prep_gaps)?row.fields.prep_gaps:[],
        name:null,handoff:false,wait:false};
      return {...turn,key:turn.event_id??"prior:"+index,proposal,at:turn.at??(index===row.history.length-1?parsedLastDm:undefined)};
    })};
}

