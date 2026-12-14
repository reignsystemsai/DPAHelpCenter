export const smsSender = "+16892681400";
export const shortDomain = "sms.dpahelpcenter.com";

const gsm = new Set("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà");
const gsmExtended = new Set("^{}\\[~]|€\f");

export function shortSmsFits(text) {
  // Twilio replaces each URL with the verified domain plus a ten-character slug.
  const shortened = text.replace(/https:\/\/[^\s]+/g, "https://" + shortDomain + "/0123456789");
  let units = 0;
  for (const character of shortened) {
    if (gsm.has(character)) units++;
    else if (gsmExtended.has(character)) units += 2;
    else return shortened.length <= 134;
  }
  return units <= 306;
}
