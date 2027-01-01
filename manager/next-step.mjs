// How a person's next step and score are said in plain words, in emails and texts.
const WORDS = { credit: "your credit", dti: "your income and debts", income: "your income and debts", job: "your work history", employment: "your work history", taxes: "your taxes", documents: "your documents", savings: "your savings" };
const PAGES = { credit: "credit", dti: "income", income: "income", job: "employment", employment: "employment", taxes: "taxes", documents: "documents", savings: "savings" };
// The first email's subject leads with the score, unless the score is very low.
export const planSubject = (first, score) => first + ", your " + (Number(score) >= 25 ? Math.min(100, Math.round(Number(score))) + "% " : "") + "PREPHUB plan is ready";
export const nextWords = key => WORDS[key] || "your checklist";
export const nextPage = key => PAGES[key] || "overview";
// A very low score is no way to say hello.
const low = score => score == null || !(Number(score) >= 25);
export const scoreLine = score => low(score) ? "Your PREPHUB plan is ready." : "Your readiness score is " + Math.min(100, Math.round(Number(score))) + "%. That’s how ready you are to get pre-approved with the lender.";
export const scoreText = score => low(score) ? "your PREPHUB plan is ready" : "your readiness score is " + Math.min(100, Math.round(Number(score))) + "%";
