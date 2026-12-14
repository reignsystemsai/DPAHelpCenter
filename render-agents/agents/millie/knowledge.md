# ManyChat and @douglasrthompson research memory

Initial evidence collected December 14, 2026. Update this file with dated sources, verified account capabilities and experiments. Do not store lead data, credentials, or invented engagement figures.

| Capability | Behavior and how to use it |
| --- | --- |
| [Instagram features](https://help.manychat.com/en/collections/19797083-instagram) | Verify account connection, conversation routing, starters, ads, custom audiences, post/reel and Live comments, Story replies and mentions, Ref URL, Share to DM, and Follow to DM. Check availability in Doug's workspace. Follow to DM is beta. |
| [Post and Reel comments](https://help.manychat.com/en/articles/17741897-instagram-post-and-reel-comments-trigger) | Scope to selected posts and one specific keyword. A private reply can prompt the person to interact before the automated follow-up. Preserve the existing Dot handoff. |
| [Keywords](https://help.manychat.com/en/articles/17742064-how-to-use-keywords-trigger-in-manychat) | Use precise matching to avoid catching normal conversation. Check priority against existing keywords and Default Reply. |
| [Flow Builder](https://help.manychat.com/en/articles/17741989-how-to-build-a-manychat-automation) | Map trigger, message, named button, condition, action and handoff. Inventory tags, fields, waits, opt-in/opt-out behavior, channel constraints, and reporting before enabling an automation. |
| [External Request](https://help.manychat.com/en/articles/17742126-dev-tools-external-request) | Send an event at a specific automation step to a controlled endpoint. Use stable event IDs and avoid collecting more fields than needed. This does not expose all inbox messages. |
| [Share to DM](https://help.manychat.com/en/articles/17741919-share-to-dm-trigger) | Requires the enhanced Instagram connection. Test the private reply and repeat-trigger behavior before considering it for broad use. |
| [API](https://api.manychat.com/swagger) | Published contact, field, tag, and send/flow execution methods do not provide general Flow Builder editing or a full Inbox transcript export. Check the actual token and channel before relying on an endpoint. |
| [Instagram Conversations](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/conversations-api) | Account authorization and message permission required. Requests inactive for 30 days are excluded. Use webhooks for forward coverage and an authorized inbox review for gaps. |
| [Instagram Insights](https://developers.facebook.com/docs/insights/references/) | Obtain authorized professional-account media insights or a Meta Business Suite export. Record metric availability per media object and separate unavailable metrics from zero. |

## Account snapshot · December 14, 2026

Source is the one-time snapshot Doug supplied from Claude's review of Doug's signed-in Instagram Insights. The snapshot covers the 12 reels shown on [@douglasrthompson](https://www.instagram.com/douglasrthompson/) and is sufficient for the first recommendation. No permanent Meta connection is needed. Account totals and ad statuses refer to the snapshot date.

- 56.6K followers and 12 posts, all reels.
- Highlights are PREPHUB, FLORIDA, GEORGIA, UPDATES, TESTIMONIES, and SCAM V. REAL.
- Bio link is `https://dpahelpcenter.com/ig`.

### Reel metrics as supplied

A dash means unavailable or not supplied. Zero means reported zero. Reach and viewers retain the source's labels where known. Metrics from different reporting surfaces and windows should be kept separate.

| # | Date | Caption hook | Views | Reach / viewers | Likes | Comments | Saves | Shares | Follows | Notes |
| --- | --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | Dec 1, 2026 | START HERE - New to my page? This is your first step | 39,298 | 8,208 viewers | 431 | 5 | 1 | 1 | 0 | 61.7% non-followers and 1,382 accounts engaged |
| 2 | Dec 1, 2026 | 02 Invited to PREPHUB? Here's what that means | 12,410 | 2,531 | 1 | 0 | 0 | 0 | 0 | |
| 3 | Dec 2, 2026 | 03 WATCH. WORK. WIN. | 12,148 | 2,593 | 5 | 0 | 1 | 1 | 0 | |
| 4 | Sep 22, 2026 | In the comments, let me know the order and if I missed anything | 11,120 | 619 reached | 223 | 5 | 2 | 0 | 0 | Greece reel, 97.8% non-followers |
| 5 | Feb 4, 2026 | What's it going to be? #Downpaymentdoug or using your last for the #downpayment? Link in bio | 11,201 | 8,161 reach | 191 | 16 | 51 | 27 | 79 | Boosted. Claude flagged the saves, shares and follows ratio. |
| 6 | Nov 18, 2024 | First-time homebuyer awarded $22,000 toward down payment / closing cost. Why not you? | 5,863 | 1,203 | 111 | 3 | 9 | 7 | 2 | Historical buyer outcome |
| 7 | Oct 26, 2024 | Not enough money & not enough credit. Walked away with a $500,000 home | — | — | 1,042 | 57 | — | 104 | — | Lifetime reactions. See current ad snapshot below. |
| 8 | Oct 21, 2024 | Firefighter Ryan... from hoping and saving to success | — | — | 443 | 5 | — | — | — | Completed ad recorded separately below. |
| 9 | Oct 14, 2024 | $500 is something most people don't have saved | — | — | 2,669 | 92 | — | — | — | Paused ad recorded separately below. |
| 10 | Sep 8, 2024 | Trust, I do this. You're next, put clapping hands in the comments if you're next | — | — | 2,193 | 211 | — | 106 | — | Rejected ad recorded separately below. |
| 11 | Sep 7, 2024 | I took a lot of L's trying to build this business just to see these families win | 2,073 | 178 viewers | 279 | 2 | 6 | 0 | 1 | Likes exceed supplied viewers. Keep both figures and omit that rate. |
| 12 | Aug 9, 2024 | Wait, these homebuyers got what??? | 2,431 | 955 reached | 42 | 1 | 3 | 0 | 2 | |

### Ads as supplied

| Reel | Status and setup | Spend | Views | Reach | Results |
| --- | --- | ---: | ---: | ---: | --- |
| 7 | Active as of snapshot. Started Dec 11, seven days, $126 budget, Houston/Atlanta audience, messaging goal. | $71.90 | 1,411 | 986 | 36 messaging conversations at $2.00 each, 17 follows. Reported split 67% Georgia and 33% Florida. The snapshot does not specify the denominator for that split. |
| 8 | Completed older ad | — | 286 | — | 6 profile visits at $0.94 per visit |
| 9 | Paused. Texas, $75/day. | $2,125 | 99,082 | 55,977 | 2,810 profile visits at $0.76 per visit, 1,447 follows, 33 messaging conversations, 488 shares |
| 10 | Rejected Dec 11. Houston/Atlanta audience. | $45.44 | 1,469 | — | 114 profile visits at $0.40 per visit, 41 follows, 2 conversations |

Use the [approval plan](first-plan.md) for the recommended next test. Use these numbers as a dated baseline, not a feed. For later comparisons, record a new one-time Insights snapshot with dates, reach definitions, ad objective and source-specific PREPHUB activity.
