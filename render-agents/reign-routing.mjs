// Keep the queue key stable so assigned jobs and in-flight leases survive the rename.
export const reignAgentKey = "cody";
export const visibleAgent = id => id === reignAgentKey ? "reign" : id;
export const queueAgent = id => id === "reign" ? reignAgentKey : id;

export const isResearchJob = task => /^\s*RESEARCH:\s*/i.test(task);
export const isQuickCodeJob = task => /^\s*CODE:\s*QUICK\s+REPO:/i.test(task);


const namedOrders = /(?:^|[;\n])\s*(?:helix[\s,:]+)?(?:please\s+)?(?:assign\s+(?:this\s+)?to\s+|(?:tell|have|ask)\s+)?(cody|reign|millie)(?=\s|[:,!–-]|$)/gi;
const repoName = /^(?=.{1,100}$)[a-z0-9][a-z0-9._-]*$/i;
export function namedCodingAgent(request) {
  const agents = new Set([...request.matchAll(namedOrders)].map(match => match[1].toLowerCase() === "millie" ? "millie" : "reign"));
  return agents.size === 1 ? [...agents][0] : null;
}

export function privateRepoOrder(request) {
  if (namedCodingAgent(request) !== "reign") return null;
  const match = /^\s*(?:helix[\s,:]+)?(?:please\s+)?(?:cody|reign)[\s,:-]+(?:code(?:\s+job)?[\s,:-]+)?(?:please\s+)?create\s+(?:(?:a|the|new)\s+)*(?:private\s+)(?:github\s+)?(?:repo|repository)\s+reignsystemsai\/([a-z0-9._-]+)\s+with\s+(?:a\s+)?readme[.!]?\s*$/i.exec(request);
  return match && repoName.test(match[1]) ? match[1].toLowerCase() : null;
}

export function prepareRoute(job, requestedAgent) {
  const task = job.task.trim();
  if (job.kind === "research" || isResearchJob(task)) {
    return { ...job, agent_id: requestedAgent ?? "reign", task: "RESEARCH: " + task.replace(/^RESEARCH:\s*/i, "") };
  }
  if (job.kind === "code" || job.kind === "quick_code" || /^CODE\b/i.test(task)) {
    const agent = requestedAgent ?? (job.kind === "quick_code" && job.agent_id === "reign" ? "reign" : "millie");
    const quick = agent === "reign" && job.kind === "quick_code";
    const request = task.replace(/^CODE\s*:\s*(?:QUICK\s+)?/i, "");
    if (/^PROVISION PRIVATE REPO:/i.test(request)) return null;
    return { ...job, agent_id: agent, task: (quick ? "CODE: QUICK " : "CODE: ") + request };
  }
  return { ...job, agent_id: job.agent_id === "approvals" ? job.agent_id : requestedAgent ?? job.agent_id, task };
}
