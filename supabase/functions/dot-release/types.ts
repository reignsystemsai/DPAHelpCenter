export type Card = "assessment" | "portal" | "application" | "live";
export type End = "question" | "task" | "offer" | "anything_else" | "none";
export type Mode = "reply" | "repair" | "nudge" | "reconnect" | "anything_else" | "close";
export type Proposal = { step: number; bubbles: string[]; cards: Card[]; cardAfter: number; end: End;
  score: number | null; areas: string[]; name: string | null; handoff: boolean; wait: boolean };
export type Turn = {role: "user" | "assistant"; content: string; key?: string; at?: number;
  delivery?: "accepted"; step?: number; event_id?: string; quiet?: string;
  messages?: {text: string;buttons?: {caption:string}[]}[]; proposal?: Proposal; mode?: Mode};
export type Lookup = {status: "verified" | "unavailable" | "sign_in" | "unmatched"; score?: number; areas?: string[]};
export type State = {pending: string[]; lookup?: Lookup; firstName?: string; followUpEvent?: string; claim?: {key: string; at: number}; closedAt?: number};
export type Thread = {contact_id: string; revision: number; history: Turn[]; fields: Record<string, unknown> & {v3?: State};
  last_inbound_at: string | null; last_dm_at: string | null; handoff: boolean};
export type Due = {mode: Mode; key: string; inputs: string[]};
export const state = (row: Thread): State => {
  if (row.fields.v3) return row.fields.v3;
  const tail=row.history.at(-1);
  const pending=row.fields.dot_pending_inbound as {eventId?:string;delivery?:string;firstName?:string}|null;
  const last=row.fields.dot_last_inbound_context as {firstName?:string}|null;
  return {pending:tail?.role==="user"&&pending?.eventId&&!pending.delivery?[pending.eventId]:[],
    firstName:pending?.firstName??last?.firstName};
};

