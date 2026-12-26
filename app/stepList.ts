// The ten steps, built in so they show the moment the page opens. The server has the same list and fills in what's done.
export const STEPS: [string, string, string, string[]][] = [
  ["ready", "Get DPA ready", "Check your credit, income, work history and taxes. We help with whatever is missing. Many programs also ask you to take a homebuyer class.", ["credit", "tax"]],
  ["approved", "Get pre-approved", "Send your application and documents. Your loan officer reviews them and texts you a code that unlocks showings.", ["loan"]],
  ["shop", "See homes", "Pick a home and a time. Your realtor meets you there.", ["realtor"]],
  ["contract", "Make an offer", "Your realtor writes it with you. When the seller signs, you're under contract.", ["realtor"]],
  ["deposit", "Send your escrow deposit", "This money holds the home for you. Your contract says how much and when it's due, and who picks the title company. Before you send money, call the company at a number you already trust. Never use wiring steps from an email or text alone.", ["title"]],
  ["inspection", "Get a home inspection", "Pick an inspector right away, because your contract gives you a set number of days. If something big comes up, your realtor can ask the seller to fix it or change the price, or go over your right to cancel.", ["inspector"]],
  ["insurance", "Get a home insurance quote", "Inspection went well? Now get your quote. Your lender needs proof of insurance before closing.", ["insurance"]],
  ["loan", "Finish your loan", "Your lender orders the appraisal and lines up your DPA. Send documents fast. Don't open new credit, make big purchases or change jobs.", ["loan"]],
  ["walk", "Walk through the home", "Visit one last time before closing to make sure everything is as agreed.", ["realtor"]],
  ["keys", "Close and get your keys", "Sign your documents and pay what's left of your down payment / closing costs. Then you get your keys.", ["title"]],
];
