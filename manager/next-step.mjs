// How a person's next step and score are said in plain words, in emails and texts.
const WORDS = { credit: "your credit", dti: "your income and debts", income: "your income and debts", job: "your work history", employment: "your work history", taxes: "your taxes", documents: "your documents", savings: "your savings" };
const PAGES = { credit: "credit", dti: "income", income: "income", job: "employment", employment: "employment", taxes: "taxes", documents: "documents", savings: "savings" };
export const nextWords = key => WORDS[key] || "your checklist";
export const nextPage = key => PAGES[key] || "overview";
// A very low score is no way to say hello.
const low = score => score == null || !(Number(score) >= 25);
export const scoreLine = score => low(score) ? "Your match plan is ready." : "You’re " + Math.min(100, Math.round(Number(score))) + "% prepared to be matched to a program.";
export const scoreText = score => low(score) ? "your PREPHUB plan is ready" : "you're " + Math.min(100, Math.round(Number(score))) + "% prepared to be matched to a program";
