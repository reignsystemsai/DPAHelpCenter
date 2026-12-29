import { renderDpaEmail } from "../../../manager/dpa-email-brand.mjs";

export function instagramHandoff(assessment: any) {
  return Boolean(assessment?.website_readiness_submitted_at &&
    assessment?.manychat?.manychat_contact_id);
}

export function instagramMessage(firstName: string) {
  const first = /^[\p{L}\p{M}’' -]{1,55}$/u.test(firstName || "") ? firstName : "there";
  return `Hey ${first}, it's DPA Help Center. We spoke on Instagram. Here's your next step:`;
}

export function instagramEmail(firstName: string, link: string, publisher: any) {
  const subject = "We spoke on Instagram";
  const message = instagramMessage(firstName);
  return {
    subject,
    text: message + "\n" + link,
    html: renderDpaEmail({
      ...publisher, title: subject, bodyHtml: "<p>" + message + "</p>",
      actions: [{ label: "See my next step", url: link }],
    }),
  };
}
