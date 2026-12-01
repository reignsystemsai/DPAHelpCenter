export class InvalidAction extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

type Message = { id: string; name: string; text: string; type: "chat" | "question"; at: number; sender: string; answer?: string; dismissed?: boolean };
type Stroke = { color: string; points: number[][] };
type Poll = { title: string; type: "poll" | "survey"; options: string[]; open: boolean; votes: Record<string, number | string> };

export type Activity = {
  messages: Message[]; strokes: Stroke[]; filters: string[]; blocked: string[];
  offer: { id: string; headline: string; label: string; url: string } | null;
  poll: Poll | null;
  spotlight: { identity: string; accepted: boolean } | null;
};

export const emptyActivity = (): Activity => ({
  messages: [], strokes: [], filters: [], blocked: [], offer: null, poll: null, spotlight: null,
});

const allowedColors = ["#081f5c", "#d22630", "#087b61"];
const basicFilter = ["fuck", "fucking", "shit", "bitch", "asshole", "cunt"];
export const clean = (value: unknown, max: number) => typeof value === "string" ? value.normalize("NFKC").trim().slice(0,max) : "";
function moderate(value: string, words: string[]) {
  return value.replace(/[\p{L}\p{N}]+/gu, (word) =>
    words.includes(word.toLowerCase()) ? "•".repeat(word.length) : word
  );
}

export function publicActivity(activity: Activity, identity: string, host: boolean) {
  const poll = activity.poll;
  return {
    messages: activity.messages.filter(item=>host || !item.dismissed).map(({sender, ...item}) => host ? { ...item, sender } : item),
    strokes: activity.strokes,
    offer: activity.offer,
    poll: poll ? {
      title: poll.title, type: poll.type, options: poll.options, open: poll.open,
      submitted: Object.hasOwn(poll.votes, identity), count: Object.keys(poll.votes).length,
      ...((host || !poll.open) && poll.type === "poll" ? {
        totals: poll.options.map((_, index) => Object.values(poll.votes).filter(value => value === index).length)
      } : {}),
      ...(host && poll.type === "survey" ? { responses: Object.values(poll.votes) } : {}),
    } : null,
    ...(host ? { filters: activity.filters, spotlight: activity.spotlight } : {}),
    invited: activity.spotlight?.identity === identity && !activity.spotlight.accepted,
    onStage: activity.spotlight?.identity === identity && !!activity.spotlight.accepted,
  };
}

export function updateActivity(a: Activity, command: string, payload: Record<string, unknown>, identity: string, host: boolean) {
  const text = (key: string, max: number) => clean(payload[key], max);
  if (!host && a.blocked.includes(identity)) throw new InvalidAction("The host has restricted your participation.", 403);

  if (command === "chat" || command === "question") {
    const words = [...basicFilter, ...a.filters];
    const message = moderate(text("text", 400), words);
    if (!message) throw new InvalidAction("Enter your message.");
    const at = Date.now();
    if (!host && a.messages.some(item => item.sender === identity && at-item.at<2000)) throw new InvalidAction("Please wait before posting again.", 429);
    const guestName=moderate(text("name",35),words);
    const name=host?"Host":guestName&&!/^host$/i.test(guestName)?guestName:"Attendee";
    const entry: Message = { id:crypto.randomUUID(), name, text:message, type:command, at, sender:identity };
    a.messages = [...a.messages, entry].slice(-80);
    return;
  }
  if (command === "vote") {
    const p = a.poll;
    if (!p?.open || Object.hasOwn(p.votes, identity)) throw new InvalidAction("This response can’t be submitted.", 409);
    if (Object.keys(p.votes).length >= 500) throw new InvalidAction("This poll has reached its response limit.", 409);
    if (p.type === "survey") {
      const answer = moderate(text("answer", 280), [...basicFilter,...a.filters]);
      if (!answer) throw new InvalidAction("Enter your response.");
      p.votes[identity] = answer;
    } else {
      const index = payload.index;
      if (typeof index !== "number" || !Number.isInteger(index) || index<0 || index>=p.options.length) throw new InvalidAction("Choose a poll answer.");
      p.votes[identity] = index;
    }
    return;
  }
  if (!host) throw new InvalidAction("Host privileges are required.", 403);
  switch (command) {
    case "mark-question": {
      const message=a.messages.find(item=>item.id===payload.id && item.type==="chat" && item.sender!==identity);
      if(!message)throw new InvalidAction("That message is unavailable.",409);
      message.type="question";
      break;
    }
    case "answer-question":
    case "dismiss-question": {
      const question=a.messages.find(item=>item.id===payload.id && item.type==="question");
      if(!question)throw new InvalidAction("That question is unavailable.",409);
      if(command==="dismiss-question")question.dismissed=true;
      else{
        const answer=text("answer",400);
        if(!answer)throw new InvalidAction("Enter an answer.");
        question.answer=answer;
        question.dismissed=false;
      }
      break;
    }
    case "delete-message":
      a.messages = a.messages.filter(item => item.id !== payload.id);
      break;
    case "block-sender": {
      const sender = a.messages.find(item => item.id === payload.id)?.sender;
      if (!sender || sender === identity) throw new InvalidAction("That attendee can’t be blocked.");
      a.messages = a.messages.filter(item => item.sender !== sender);
      a.blocked = [...new Set([...a.blocked,sender])].slice(-100);
      break;
    }
    case "filter":
      a.filters = [...new Set((text("words",500).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []))].slice(0,50);
      break;
    case "open-poll": {
      const title = text("title",200);
      const type = payload.type === "survey" ? "survey" : "poll";
      const options = type === "survey" ? [] : [...new Set(text("options",500).split("\n").map(x=>x.trim().slice(0,80)).filter(Boolean))].slice(0,6);
      if (!title || (type === "poll" && options.length<2)) throw new InvalidAction("Enter a question and, for a poll, two or more answers.");
      a.poll = { title, type, options, open:true, votes:{} };
      break;
    }
    case "close-poll":
      if (a.poll) a.poll.open = false;
      break;
    case "offer": {
      const headline=text("headline",140);
      const label = text("label",100);
      let url: URL;
      try { url = new URL(text("url",500)); } catch { throw new InvalidAction("Enter a valid offer link."); }
      if (!headline || !label || url.protocol!=="https:" || url.username || url.password) throw new InvalidAction("Enter a headline, button text, and a secure link.");
      a.offer = { id:crypto.randomUUID(),headline,label,url:url.href };
      break;
    }
    case "hide-offer":
      a.offer = null;
      break;
    case "stroke": {
      const points = payload.points;
      if (!Array.isArray(points) || points.length<2 || points.length>45 || !points.every(p=>Array.isArray(p)&&p.length===2&&p.every(x=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=1))) {
        throw new InvalidAction("Invalid whiteboard stroke.");
      }
      const color = text("color",10);
      if (!allowedColors.includes(color)) throw new InvalidAction("Invalid whiteboard color.");
      if (a.strokes.length >= 100) throw new InvalidAction("Clear the whiteboard before continuing.",409);
      a.strokes.push({color,points});
      break;
    }
    case "clear-board":
      a.strokes = [];
      break;
    default: throw new InvalidAction("Unknown room action.");
  }
}
