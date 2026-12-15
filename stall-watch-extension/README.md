# Stall Watch by ChatGPT

This Chrome extension watches ChatGPT and Claude tabs locally and sends status events to the ChatGPT Stall Watch endpoint from DPA Help Center PR #540. It does not send draft text or conversation messages. Event metadata includes the page title and path, site, stall type, timing and status.

1. Download and extract the extension folder. Open Chrome at `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, then choose the folder that contains `manifest.json`.
2. Open **Stall Watch by ChatGPT** from Chrome's Extensions menu and save the access key issued for this version.
3. Reload any ChatGPT or Claude tabs already open. Leave Chrome running for monitoring.
4. View open events in Lifestyle 6 Business Alerts, or ask Lifestyle 6 Helix **stall report**. An unsent draft opens an alert after 60 seconds without editing. Sending it or removing the draft clears that alert. A stall still open at ten minutes can request one owner text. The server caps text attempts at six per Eastern day.

The watcher checks supported page controls. A site redesign can change what it detects. Approval and question alerts use visible controls and the last visible assistant turn. This extension is separate from the Claude-built Stall Watch.
