const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const CODE = /^[a-z0-9]{3,12}$/i;
const CHALLENGE_LIFETIME = 60_000;
const digits = new Map(["zero","one","two","three","four","five","six","seven","eight","nine"].map((name,index)=>[name,String(index)]));

function normalizeSpoken(text) {
  if (typeof text !== "string" || text.length > 80) return [];
  return text.toLowerCase().trim().replace(/[.?!,]$/,"").split(/[\s,-]+/).filter(Boolean);
}

function exactConfirmation(transcript, type, challenge) {
  const [word,...parts] = normalizeSpoken(transcript);
  if (type === "approval" && word !== "yes" && word !== "no") return null;
  if (type === "task" && word !== "confirm") return null;
  const spoken = parts.map(part => digits.get(part) ?? part).join("");
  return /^\d{4}$/.test(spoken) && spoken === challenge ? word.toUpperCase() : null;
}

function newChallenge() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), byte => String(byte % 10)).join("");
}

function isPending(row, now) {
  return row && UUID.test(row.id) && CODE.test(row.code) && (row.decision === "PENDING" || row.decision == null)
    && typeof row.summary === "string" && row.summary.length > 0 && row.summary.length <= 400
    && Number.isFinite(Date.parse(row.expires_at)) && Date.parse(row.expires_at) > now();
}

export function createOwnerVoiceBridge({agentIdentity, approvals, status, enqueue, presentation, now = Date.now, challenge = newChallenge}) {
  if (!agentIdentity || !approvals?.list || !approvals?.decide) throw new Error("Owner approval adapter required");
  let pending = null;
  let closed = false;
  let generation = 0;

  function reset() {
    pending = null;
    generation++;
  }

  function close() {
    reset();
    closed = true;
  }

  async function handle({callerIdentity,payload}) {
    if (closed || callerIdentity !== agentIdentity || typeof payload !== "string" || payload.length > 1600) {
      throw new Error("Voice action rejected");
    }
    const input = JSON.parse(payload);
    if (input.op === "status") return JSON.stringify({available:Boolean(status),status:status ? await status() : null});
    if (input.op === "list") {
      const rows = (await approvals.list()).filter(row => isPending(row,now)).slice(0,6);
      return JSON.stringify({approvals:rows.map(({code,summary,worker})=>({code,summary,worker}))});
    }
    if (input.op === "prepare_approval" || input.op === "prepare_task") {
      reset();
      const version = generation;
      const code = challenge();
      if (!/^\d{4}$/.test(code)) throw new Error("Voice challenge unavailable");
      if (input.op === "prepare_approval") {
        if (!CODE.test(input.approvalCode ?? "")) throw new Error("Approval code required");
        const matches = (await approvals.list()).filter(row => isPending(row,now)
          && row.code.toLowerCase() === input.approvalCode.toLowerCase());
        if (closed || generation !== version || matches.length !== 1) throw new Error("Approval is no longer pending");
        const row = matches[0];
        pending = {type:"approval",id:row.id,summary:row.summary,code,expires:now()+CHALLENGE_LIFETIME,requestId:crypto.randomUUID()};
      } else {
        if (!enqueue) return JSON.stringify({available:false});
        const task = typeof input.task === "string" ? input.task.trim() : "";
        if (!task || task.length > 400 || /[\r\n]/.test(task)) throw new Error("Task description is required");
        pending = {type:"task",summary:task,code,expires:now()+CHALLENGE_LIFETIME,requestId:crypto.randomUUID()};
      }
      presentation?.({type:pending.type,summary:pending.summary});
      return JSON.stringify({available:true,type:pending.type,summary:pending.summary,
        challenge:pending.code,requestId:pending.requestId,...(pending.type === "approval" ? {approvalId:pending.id} : {})});
    }
    if (input.op !== "confirm" || !pending || pending.expires <= now() || pending.requestId !== input.requestId) {
      throw new Error("No current voice confirmation");
    }
    const decision = exactConfirmation(input.transcript,pending.type,pending.code);
    if (!decision) throw new Error("The spoken confirmation did not match");
    const action = pending;
    reset();
    const result = action.type === "approval" ? await approvals.decide(action.id,decision)
      : await enqueue({task:action.summary,requestId:action.requestId});
    return JSON.stringify({decision,result});
  }
  return {handle,reset,close};
}
