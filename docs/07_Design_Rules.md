# CRM V2: design rules (24 Dec 2026)

Source: the "FundRaiseo V2 - Complete UI/UX Design Principles Handbook (for CRM)" the user sent on 24 Dec 2026. The exact numbers live in `app/screens/src/look.css`.

## The user's own choices come first
| Topic | Handbook | Used in the CRM |
| --- | --- | --- |
| Font | Montserrat, Inter, JetBrains Mono | Montserrat only |
| Normal text | 13 to 15 px | 11 to 13.5 px |
| Page titles | 28 to 37 px | 19 px |
| Big words on the sign-in page | not given | 31 px |
| Sign-in switch "Founder / Investor" | yes | no: one card for everyone (decided 24 Dec) |

## Applied in stage 1
- Canvas #EAEAEF (night #07050d) with a quiet 64 px grid that fades at the edges.
- Glass cards, lighter glass inside them, clearer glass for pop-ups, and a plain version for old browsers.
- Brand gradients purple to gold; the last word of a page title is slanted, gold to purple.
- Menu 228 px, touching the edges, 13 px text, round tabs; glass top bar; messages on the right.
- Main buttons with a light that passes over them; glass buttons and boxes; thin purple scrollbars.
- Sign-in: two halves, three cards that take turns every 3.6 seconds, soft entrance, the card leans to the mouse, a moving line while it saves.
- "Locked" shows a countdown ring; "Request sent" shows a flowing line.
- Night colours. Calm mode: people who ask their computer for less motion see no movement.

## Small changes, on purpose
- Fonts come with the app, not from Google: it works without internet and nothing is sent to Google.
- Pop-ups are a little less see-through, because the glass turned grey or pink over dark pages.
- Some text colours are slightly darker, so they are easier to read.

## Waiting for the pages that need them
Progress bars and phase rail, "Phase A" pills, green "done" capsule, "Complete earlier phases" cover, 4-column cards, search with a clear button, gate capsule, gold and AI buttons, large pop-ups with fixed footer (stages 2 to 6).
