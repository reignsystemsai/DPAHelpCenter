# ManyChat engagement pilot for Doug

**Approval requested.** Approve one seven-day organic Georgia Reel pilot with a post-specific `START` comment trigger, two exact DM turns, and no ad spend. The proposal is ready for a YES or NO. Launch is conditional on the ManyChat UI and mobile checks below. This approval does not authorize a Story launch, a Meta connection, edits to active ads, or changes to Dot.

## Why this pilot

- The Dec 1 **START HERE** Reel has the most views among the reels with comparable view fields in the snapshot, with 39,298 views, 8,208 viewers and 61.7% non-followers. It introduced the page to new people. It recorded five comments, one save, one share and zero follows. Keep its straightforward opening and give the new Reel a specific action.
- The Oct 26 buyer story has the clearest recorded messaging outcome for a paid test. Its ad recorded 36 conversations from $71.90 spent, or $2.00 each. The snapshot reports a 67% Georgia and 33% Florida split without specifying the denominator. Start with Georgia as a test choice. The paid cost is context, not an organic forecast.
- The boosted Feb 4 Reel shows interest in the down payment problem, with 51 saves, 27 shares and 79 follows. The Nov 18 buyer story recorded nine saves and seven shares on 1,203 reported reach/viewers, giving a second reason to test a real buyer story. Use a story Doug can substantiate. Leave the Dec 1 PREPHUB explainer as a later resource. It recorded 12,410 views and one like.
- The travel Reel reached many non-followers without a homebuyer CTA. The Texas ad produced profile visits and follows at scale on a different campaign setup. The Sep 8 post shows comment engagement, but its Dec 11 ad was rejected. Leave those campaigns and posts out of the pilot. The snapshot does not tie historic reels to PREPHUB starts, so there is no reliable post-to-PREPHUB conversion ranking.

## Proposed copy and trigger

| Placement | Exact wording for approval |
| --- | --- |
| Reel opening | Buying your first home in Georgia? Start here. |
| Reel call to action | Comment START and I’ll send you the first step. |
| Private reply to first eligible comment | Hey! Want the first step for buying your first home in Georgia? |
| First DM quick reply | Send me the first step |
| Second DM, after the quick reply | Here’s where to start with PREPHUB. |
| Named website button | Start PREPHUB |

The proposed website button destination is the existing Instagram landing route, `https://dpahelpcenter.com/ig`, with an approved pilot source label if the route already supports one. Verify that it opens the correct PREPHUB entry on mobile. No URL appears in message text. Use a gray message and floating quick reply, with one message on each turn. The pilot uses a ManyChat-only flow. Leave Dot replies, the PREPHUB lookup, Default Reply, and existing lead paths as configured.

## Implementation and launch checks

1. In the authenticated ManyChat Flow Builder, record existing Instagram comment triggers, keywords, Default Reply, and any saved contact state that could collide. Build an unpublished flow for the single pilot Reel. Use the exact `START` comment rule and dedupe by contact and pilot post under the account's available controls. Keep the public auto-reply off.
2. Send the private reply once. Only the named quick reply advances the flow to the second DM. Route the final named button to the verified landing path and record a distinct pilot source. If the intercept, source label, or render test fails, leave the flow unpublished and record the specific issue. No code or account connection changes are included in this approval.
3. Use an authorized test account for a first comment, repeat comment, returning contact, unrelated DM, and comment on a different post. Expect one private reply for the first eligible turn, one reply after the quick tap, no repeats, and no pilot response on unrelated triggers. Verify the named button reaches PREPHUB, the source can be reconciled, and the live paths and lookup retain their behavior. Capture a mobile preview and the toggle state.
4. After Doug's YES and passing checks, the authorized operator can publish the scoped trigger. Disable that trigger to roll back. Disable immediately for a duplicate send, broken landing link, or interference with an existing inbox route. Preserve the results and record the reason.

## Decision after seven days

Report eligible comments, deliveries, quick-reply taps, named-button clicks and verified PREPHUB starts. Report quick-reply taps per delivered first DM and starts per tracked click. Count intent separately when it can be confirmed from a real conversation or verified PREPHUB activity, and flag unavailable attribution. Compare with the nearest organic Georgia Reel on equivalent fields. Keep paid costs and lifetime metrics out of that comparison.

Proposed decision rule for this test. With fewer than 20 eligible comments, report the result as inconclusive and review the CTA before investing more. With at least 20 comments, at least one verified PREPHUB start and no confirmed duplicate or broken-route incidents, bring Doug the results and a separate proposal for a Georgia Story reply test with its own source label. No rollout expands automatically.
