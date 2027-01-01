// Who can book a call with a specialist: 100% in PREPHUB, or 100% ready for another program. Everyone else goes to PREPHUB.
export const canBook = (lead: any) => (Number(lead?.current_readiness_score) || 0) >= 100 || Number(lead?.assessment?.program_match?.now) > 0;
