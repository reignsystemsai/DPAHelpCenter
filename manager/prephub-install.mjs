let promptEvent;
window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  promptEvent=event;
});
export async function installPrepHub() {
  if (!promptEvent) return false;
  const current=promptEvent;
  promptEvent=undefined;
  await current.prompt();
  return true;
}
