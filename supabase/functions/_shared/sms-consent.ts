// 2026-12-01 is the optional box. 2026-12-30 is the line above the home page button, where the tap is the yes.
export const SMS_DISCLOSURE_VERSION = "2026-12-01";
export const SMS_DISCLOSURE_TEXT = "I agree to receive recurring automated text messages from DPA Help Center about my PrepHub preparation, account access, appointments, and requested callbacks at the number provided. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is optional and is not a condition of purchase or receiving services.";
export const SMS_BUTTON_VERSION = "2026-12-30";
export const SMS_BUTTON_TEXT = "By clicking “Yes, I want help,” you agree to be contacted by DPA Help Center by call, text and email about buying a home, including automated calls and texts and our virtual assistant, even if your number is on a do-not-call list. Reply STOP to end texts. Your consent is not required to buy.";
export function normalizeSmsConsent(input: any, phone: string, receivedAt = new Date().toISOString()) {
  const button = input?.disclosure_version === SMS_BUTTON_VERSION;
  const current = button || input?.disclosure_version === SMS_DISCLOSURE_VERSION;
  const optedIn = current && input?.opted_in === true;
  return {
    opted_in: optedIn,
    phone,
    disclosure_version: button ? SMS_BUTTON_VERSION : current ? SMS_DISCLOSURE_VERSION : null,
    disclosure_text: button ? SMS_BUTTON_TEXT : current ? SMS_DISCLOSURE_TEXT : null,
    // Where they said yes. fthomebuyers.com shows the same line and button.
    source_url: !current ? null : button && /^https:\/\/(www\.)?fthomebuyers\.com\//.test(String(input.source_url || "")) ? "https://fthomebuyers.com/" : "https://www.dpahelpcenter.com/",
    privacy_url: "https://www.dpahelpcenter.com/privacy/",
    terms_url: "https://www.dpahelpcenter.com/sms-terms/",
    received_at: receivedAt,
    client_submitted_at: current && typeof input.client_submitted_at === "string" && Number.isFinite(Date.parse(input.client_submitted_at)) ? input.client_submitted_at.slice(0,40) : null,
    capture_method: button ? "contact_button" : current ? "optional_web_checkbox" : "not_provided",
    evidence_type: "form_submission",
  };
}
