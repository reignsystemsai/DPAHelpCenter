export function reminderText({ piece, first_name, state, link }) {
  if (piece === "five_minutes") return `Starting in 5 minutes! Jump in here: ${link}`;

  const first = /^[\p{L}\p{M}’' -]{1,55}$/u.test(first_name || "") ? first_name : "there";
  const offer = {
    FL: "how to get up to $35,000 in Florida",
    GA: "how to get up to $12,500 in Georgia",
  }[state] || "down payment assistance";
  return `Hey ${first}! I go live in 1 hour (7 PM ET) to talk about ${offer} 😊 Here's your link: ${link}`;
}
