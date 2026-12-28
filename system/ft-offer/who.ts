// @ts-nocheck
// A realtor who is already signed in to RealtorLeve or the Manager. For now only the owner's own account opens these tools.
export const who = ({ db, take, sha }: any) => async function member(b: any) {
  if (b.manager) { const u = (await db.auth.getUser(String(b.manager))).data?.user; if (!u) return null; if (!take(await db.from("manager_members").select("user_id").eq("user_id", u.id).eq("active", true).eq("role", "owner").limit(1)).length) return null; return take(await db.from("ft_agents").select("*").eq("role", "owner").eq("sample", false).eq("active", true).eq("source", "realtorleve").limit(1))[0] || null; }
  if (b.pro_token) { const a = /^[a-f0-9]{48}$/.test(b.pro_token) ? take(await db.from("ft_agents").select("*").eq("token_hash", await sha(b.pro_token)).gt("token_expires", new Date().toISOString()).maybeSingle()) : null; return a && (a.active || a.sample) && ["agent", "owner"].includes(a.role) ? a : null; }
  const key = String(b.session || ""); if (key.length < 21) return null; const x = take(await db.from("ws_sessions").select("workspace_id,email").eq("token_hash", await sha(key)).gt("expires_at", new Date().toISOString()).maybeSingle()); if (!x) return null;
  const w = take(await db.from("ws_agents").select("id,email").eq("workspace_id", x.workspace_id).eq("active", true)).find((y: any) => String(y.email || "").toLowerCase() === String(x.email || "").toLowerCase()); return take(await db.from("ft_agents").select("*").eq("source_id", w ? w.id : x.workspace_id).eq("role", "owner").eq("active", true).maybeSingle());
};
// The client's private link. The key is made from who they are, so it can't be guessed.
export const pageOf = (sha: any, env: any) => async (c: any) => `https://www.dpahelpcenter.com/deal/?k=${c.id.replace(/-/g, "")}${(await sha(`deal:${c.id}:${c.deal?.turn || 0}:${env("SUPABASE_SERVICE_ROLE_KEY")}`)).slice(0, 32)}`;
