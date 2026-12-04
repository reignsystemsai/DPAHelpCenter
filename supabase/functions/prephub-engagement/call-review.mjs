const trim = value => String(value??"").replace(/\s+/g," ").trim().slice(0,390);
const redact = value => trim(value)
  .replace(/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g,"[email]")
  .replace(/(?:\+1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}\b/g,"[phone]")
  .replace(/\b\d{3}-\d{2}-\d{4}\b/g,"[redacted]");

export const transcriptTurns = input => (Array.isArray(input)?input:[])
  .map((turn,index)=>({number:index+1,role:trim(turn.role),text:redact(turn.text??turn.content??turn.transcript)}))
  .filter(turn=>turn.text);

export function reviewEvidence(result,turns,outcome){
 const observed=turns.find(t=>t.number===Number(result?.turn));
 if(observed&&typeof result?.issue==="string"&&trim(result.issue))
  return {issue:redact(result.issue),turn_number:observed.number,quote:observed.text,evidence_mode:"ai"};
 if(!turns.length)return {issue:"No transcript was available.",turn_number:null,quote:null,evidence_mode:"no_transcript"};
 const last=turns.at(-1);
 if(outcome==="voicemail")return {issue:"Voicemail. No live conversation was observed.",turn_number:last.number,quote:last.text,evidence_mode:"rule"};
 const confused=turns.find(turn=>/\b(?:what do you mean|don.t understand|who is this|why are you calling|can you repeat)\b/i.test(turn.text));
 const selected=confused||last;
 return {issue:confused?"Caller asked for clarification.":"Last recorded turn. The reason the call ended is unknown.",
  turn_number:selected.number,quote:selected.text,evidence_mode:"rule"};
}
