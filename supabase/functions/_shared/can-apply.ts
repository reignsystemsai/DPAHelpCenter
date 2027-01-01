import { canBook } from "./can-book.ts";
// Who can start the loan application: the same people who can book, plus anyone the website already sent to it. Nobody who has one started is ever locked out.
// The database keeps the same rule in private.can_apply.
export const canApply = (lead: any, started = false) => started || lead?.nurture_track === "dpa" || lead?.assessment?.program_match?.apply === true || canBook(lead);
