// Keep the queue key stable so assigned jobs and in-flight leases survive the rename.
export const reignAgentKey = "cody";
export const visibleAgent = id => id === reignAgentKey ? "reign" : id;
export const queueAgent = id => id === "reign" ? reignAgentKey : id;

export const isResearchJob = task => /^\s*RESEARCH:\s*/i.test(task);
export const isQuickCodeJob = task => /^\s*CODE:\s*QUICK\s+REPO:/i.test(task);

export function prepareRoute(job) {
  const task = job.task.trim();
  if (job.kind === "research" || isResearchJob(task)) {
    return { ...job, agent_id: "reign", task: "RESEARCH: " + task.replace(/^RESEARCH:\s*/i, "") };
  }
  if (job.kind === "code" || job.kind === "quick_code" || /^CODE\b/i.test(task)) {
    const quick = job.kind === "quick_code" && job.agent_id === "reign";
    const request = task.replace(/^CODE\s*:\s*(?:QUICK\s+)?/i, "");
    return { ...job, agent_id: quick ? "reign" : "millie", task: (quick ? "CODE: QUICK " : "CODE: ") + request };
  }
  return { ...job, task };
}
