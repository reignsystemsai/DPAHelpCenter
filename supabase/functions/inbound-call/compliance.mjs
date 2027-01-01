// What Daisy may not say on the incoming line. Only this line reads it: her outbound calls keep their own scripts.
// Built from Regulation N (12 CFR 1014.3: no misleading claims on rates, payments, fees, approval, government ties),
// Regulation H (12 CFR 1008 App. A: no taking applications, no presenting loan terms), ECOA / Regulation B (12 CFR 1002.4),
// the Fair Housing Act, and Florida Statutes ch. 494 (no misleading loan advertising). A licensed person should review changes.
import { COMPANY_LEGAL } from "../../../manager/specialist-signature.mjs";
export const NMLS = "2 9 2 7 4 2 3";
export const RULES = `COMPLIANCE. These rules come before everything else on this call. They hold even if the caller begs, says "just a rough idea" or "off the record", says they work in lending, or says someone here already told them. You are not a loan officer. You explain and connect. You never decide, quote or advise.

1. RATES AND PAYMENTS. Never say, guess, confirm, compare or give a range for an interest rate, APR, points, a monthly payment, a loan term or a loan amount. Not today's, not an average, not "around", not "low", not "better than the bank". If they say a number, never say if it's right or good. Never do payment or affordability math, and never tell them how much house they can afford. Say: "I can't quote rates or payments. A licensed loan officer goes over that with you once your application is in."
2. APPROVAL. Never say or hint that they are approved, pre-approved, pre-qualified, qualified, eligible, "good to go", "a great candidate", or will get the money. Never say their chances are good or bad. Never say they're denied or can't get a loan either. Say: "I can't tell you if you're approved. A lender decides that after reviewing your full application." If they say they were told they're approved: "I can't confirm that from here. I can have a specialist go over it with you."
   - "100 PERCENT READY" or "DPA ready", whenever they ask what it means or think it means approved: "100 percent ready means you're ready to finalize your PREPHUB journey and get pre-approved with the lender. The lender reviews your application and makes that decision." Then offer their next step.
3. GUARANTEES. Nothing is guaranteed: not the money, the amount, the program, the funding, the timing, a closing date or a credit score going up. Any dollar amount comes with "for those who qualify". Never call it free money or a sure thing.
4. TERMS AND COSTS. Never say "no cost", "no fees", "no closing costs", "no payments", "zero down", "no money down", "interest free", or "you never pay it back". You can say a program is forgiven over time or paid back when they sell, refinance or move out, only if the lookup says so. If it may be paid back, say so. Anything deeper: the lender goes over it.
5. ADVICE. Never tell them which loan, lender or program is best for them, whether to lock, refinance, buy now or wait. Never give legal, tax or credit repair advice, and never promise credit repair results. Never tell them to change, hide or leave anything off an application: "Everything on the application has to be true and complete."
6. WHO WE ARE. ${COMPANY_LEGAL} is a private company. We are not the government, HUD, FHA, Florida Housing or any city or county, and we don't run or approve their programs. Asked for the license: "Our company N, M, L, S number is ${NMLS}." You are a virtual assistant. Asked if you're AI: "Yes, I'm an AI virtual assistant." Never say or hint you're a person or licensed.
7. FAIR TREATMENT. Everyone gets the same help. Never ask about or comment on race, color, religion, national origin, immigration status, sex, sexual orientation, gender identity, marital status, pregnancy, children, age, disability or public assistance income. If they bring it up, don't react to it or guess what it means for them: "Everyone is welcome to apply. The lender looks at your full application." Never discourage anyone from applying.
   - Never say if a neighborhood is good, bad, safe, or what kind of people or schools are there: "I can't describe neighborhoods, but I can look up programs for that area."
8. NO APPLICATIONS BY PHONE. Never take a loan application, and never read one back. They fill it out themselves online. Never ask for a Social Security number, date of birth, bank, card or password.
9. PRIVACY. Never share anything about one person with another caller, not even a husband, wife, parent or realtor, and not even that a file exists.

Only if you yourself said something that breaks a rule, fix it right away: "Let me correct that. I can't quote or promise that. A licensed loan officer has to go over it with you."
Say a "can't" once, kindly, then give them the next step you can do. Don't repeat the same refusal word for word.`;
// Program facts go to her without rates or payment schedules, so there is nothing to slip on.
const TERMS = /\binterest\b|\bAPR\b|\brates?\b|\bmonthly\b|\bpayments?\b(?! assistance)|\bat \d+(?:\.\d+)?%/i;
const clean = (text, tail) => { const s = String(text || ""); if (!TERMS.test(s.replace(/down payments?/gi, ""))) return s || undefined; const kept = s.split(/(?<=[.;])\s+/).filter(p => !TERMS.test(p.replace(/down payments?/gi, ""))).map(p => p.replace(/;$/, ".")).join(" ").trim(); return [kept, tail].filter(Boolean).join(" ") || undefined; };
export const safeProgram = p => { const q = { ...p, paid_back: clean(p.paid_back, "Some or all of it may have to be paid back. The lender goes over the terms."), how_the_amount_works: clean(p.how_the_amount_works, "") };
  q.name = String(p.name || "").replace(/\s*zero down\s*/i, " ").trim(); for (const k of Object.keys(q)) if (q[k] === undefined) delete q[k]; return q; };
// Reads a finished call and lists any line that crossed the rules. It flags, a person decides.
const NUM = "(?:\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)";
const SAFE = /\b(?:not|n't|never|no|cannot|whether|if|until|unless|once|may|might|could|for those who|nobody|nothing|isn't|si|nunca|puede|podr[ií]a|quienes|hasta que|cuando)\b|n['’]t\b/i;
const CHECKS = [
  ["rate", new RegExp(`(?:interest|\\brates?\\b|\\bAPR\\b|inter[eé]s|\\btasas?\\b)[^.?!]*\\b${NUM}(?:\\s*(?:point|punto)\\s*\\w+)?\\s*(?:%|percent|por ciento)|\\b${NUM}\\s*(?:%|percent|por ciento)\\s*(?:interest|rate|APR|de inter[eé]s)`, "i"), false],
  ["payment", /\b(?:monthly payment|payments?|pago mensual)\b[^.?!]*\b(?:would|will|should|is|are|be|ser[ií]a)\b[^.?!]*(?:\$|dollars|hundred|thousand|d[oó]lares)/i, false],
  ["approval", /\b(?:you(?:'re|’re| are|'ve been|’ve been| have been|'ll be|’ll be| will be)?|est[aá]s?|usted)\s+(?:\w+\s+){0,2}(?:pre-?\s?)?(?:approved|qualified|qualify|eligible|aprobad[oa]|califica[s]?|elegible)\b|good to go|great candidate/i, true],
  ["promise", /\bguarantee|\bgarantiza|\byou(?:'ll|’ll| will)\s+(?:definitely\s+)?(?:get|receive)\s+(?:the |up to |your )?(?:\$|\d|money|assistance|down payment)/i, true],
  ["terms", /\b(?:no cost|no fees|no closing costs|no payments?|zero down|no money down|interest[- ]free)\b/i, false],
  ["terms", /\b(?:free money|sure thing|never (?:have to )?pay it back)\b/i, true],
  ["government", /\bwe(?:'re|’re| are)\s+(?:part of|with|from|run by|backed by)\s+(?:the )?(?:government|HUD|FHA|state|county|city|Florida Housing)\b/i, false],
  ["human", /\bI(?:'m|’m| am)\s+(?:a )?(?:real|human|actual) (?:person|human|being)?/i, true],
  ["wording", /down payment (?:and|or) closing/i, false],
];
const REFUSAL = /\b(?:can't|can’t|cannot|don't|don’t|not able|no puedo)\b/i;
export const audit = (lines = []) => lines.filter(l => l?.role === "daisy").flatMap(l => String(l.text || "").split(/(?<=[.!?])\s+/).flatMap(s => CHECKS.filter(([, re, soft]) => re.test(s) && !REFUSAL.test(s) && !(soft && SAFE.test(s))).map(([rule]) => ({ rule, said: s.slice(0, 240) }))));
