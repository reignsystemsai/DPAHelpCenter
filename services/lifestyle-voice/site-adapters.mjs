// The Site calls this with its existing authenticated, owner-delegated Manager auth adapter.
// This module deliberately has no site service credential or browser-stored owner bearer.
export function createLifestyleVoiceEndpoints({projectUrl,publicKey,managerAccessToken,workerStatus,enqueueWorker}) {
  const origin = new URL(projectUrl);
  if (origin.protocol !== "https:" || origin.username || origin.password || !origin.hostname.endsWith(".supabase.co")) {
    throw new Error("Invalid Manager project endpoint");
  }
  if (!publicKey || typeof managerAccessToken !== "function") throw new Error("Manager sign-in adapter required");
  async function request(path, body) {
    const token = await managerAccessToken();
    if (!token) throw new Error("Manager sign-in required");
    const response = await fetch(new URL(path,origin), {method:"POST",credentials:"omit",cache:"no-store",
      headers:{apikey:publicKey,authorization:"Bearer "+token,"content-type":"application/json"},
      body:JSON.stringify(body),signal:AbortSignal.timeout(8_000)});
    if (!response.ok) throw new Error("The authenticated Manager request was rejected");
    return response.json();
  }
  return {
    startSession:()=>request("/functions/v1/lifestyle-voice-session",{}),
    approvals: {
      list:()=>request("/rest/v1/rpc/doug_approvals_list",{}),
      decide:(p_id,p_decision)=>request("/rest/v1/rpc/doug_approvals_decide",{p_id,p_decision}),
    },
    workerStatus,
    enqueue:enqueueWorker,
  };
}
