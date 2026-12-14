// ManyChat Dynamic Block v2, Instagram channel. Native nodes own transitions.
export function instagramCardBlock(bubble, live = false) {
  const messages = [];
  const button = bubble.link && { type: "url", caption: bubble.link.label, url: bubble.link.url };
  if (live && bubble.image && button) {
    messages.push({ type: "text", text: bubble.text }, {
      type: "cards",
      image_aspect_ratio: "horizontal",
      elements: [{
        title: "PREPHUB Live",
        image_url: bubble.image,
        action_url: button.url,
        buttons: [button],
      }],
    });
  } else {
    if (bubble.header) messages.push({ type: "text", text: bubble.header });
    if (bubble.image) messages.push({ type: "image", url: bubble.image });
    const message = { type: "text", text: bubble.text };
    if (button) message.buttons = [button];
    messages.push(message);
  }
  return { version: "v2", content: { type: "instagram", messages } };
}
