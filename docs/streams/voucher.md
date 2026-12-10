# Stream: voucher (Quinbook voucher PDF and confirmation mail)

Branch `stream/voucher`. Started 2026-12-09. Files only: no Quinbook API calls, nothing changed in Quinbook, no test data created.

## Delivered

| File | What |
|---|---|
| `docs/voucher-templates/coupon-a4-print.html` | Coupon template, white page with gold accents. **Recommended.** |
| `docs/voucher-templates/voucher-confirmation-email.html` | Purchase confirmation mail for a voucher order |
| `docs/voucher-templates/README.md` | Paste instructions for Rik (Dutch) |
| `docs/voucher-templates/evidence/` | Quinbook's own preview PDF of the coupon on TEST-VOUCHER (2026-12-10) |
| `docs/voucher-templates/src/`, `scripts/voucher-templates/build.mjs` | Source of the coupon, and the build that regenerates it; sample previews go to the system temp folder, not the repo |

## Findings

| Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|
| Which placeholders may the coupon template use? | Read `input/quinbook-coupon-template-example.html` | 15 placeholders in `[NAME]` syntax | The example file; same list in `docs/streams/quinbook.md` | Used: `[DISCOUNT]` `[CODE]` `[QRIMAGE]` `[VALIDTHRU]` `[ORDER_ID]` `[ORDER_AT]`. Not used: `[PUBLIC_DESCRIPTION]` `[REC_*]` `[CREATED_AT]` `[DATE]` (a voucher is often a gift, so no buyer name or address on it). |
| Which merge tags may the mail use? | Read `input/quinbook-order-confirmation-example.html` | 10 tags in `*\|NAME\|*` syntax | The example file | Used: `FIRSTNAME` `LASTNAME` `ORDERID` `ORDERTABLE` `CUSTOMER_INFO` `VENDORNAME` `COMPANY.INFO_PHONE1` `COMPANY.INFO_EMAIL1` `ORDER.I_ORDER`. Not used: `CUSTOMER.EMAIL_ADDRESS` (only needed for the booking-portal link). |
| Is there a merge tag that carries the voucher value in the mail? | Context7 (`Quinbook`); public API docs `GET https://api3.quinbook.com/v1/doc/structure` (94 endpoints, searched for template, merge, placeholder); pages Introduction and Changelog; one web search on the tag names | Nothing found | Context7: "No libraries found"; no endpoint or page documents mail templates or tags; web search returned no Quinbook result. `quinbook.com` itself is not reachable from this session (proxy 403) | **Not proven, so not used.** The mail carries the credit as fixed text instead (see below). |
| Does `[DISCOUNT]` show the credit, and in what format? | Desk only | Unknown format | Example shows `Rabatt / Wert: <b>[DISCOUNT]</b>` with no currency sign next to it; quinbook stream noted the "Discount" variable is off on the current items | Template prints `[DISCOUNT]` bare, no hardcoded euro sign. Rik must switch on "Discount" per item. Format to be read from a test PDF. |
| Which HTML-to-PDF engine does Quinbook use? | Not testable without Quinbook | Unknown | None | Written conservatively: tables, one style block, no flex/grid/JS, sizes in mm/pt, `@page` A4 with 10 mm margin, serif stack Georgia / Times New Roman / Times / serif. Preview rendered with Chromium and Liberation Serif, which stands in for a server without Georgia. |
| Does the coupon fit one A4? | `build.mjs` renders to PDF and fails if the page count is not 1 | 1 page, about 28 mm spare at the bottom | `preview/coupon-a4-*.pdf`, `pdfinfo` Pages: 1 | Fits with room for a wider font. Confirm on the real engine. |
| Frame and corner keys of the gift card | CSS only | Double gold line (1.5 pt outer, 0.5 pt inner) from nested tables | Previews | No keys or sunburst: they need SVG, and SVG support is the least certain part of an unknown engine. Can be added once a test PDF shows the logo renders. |
| Logo | `assets/brand/LogoWithText-Gold.svg` minified with svgo (24 KB to 6 KB), viewBox cropped, embedded as a base64 data URI in an `<img>` | Renders in Chromium | Previews | Only image in the template besides the QR. If Quinbook strips or fails it, the block between `LOGO START` and `LOGO END` can be deleted; the text line "Sherlocked Escape Rooms" stays. |
| QR and code scannable | Black on white box with 5 mm white padding in both variants; code in bold monospace on white | As designed | Previews | Holds even if the engine drops background colours. What the QR encodes is Quinbook's choice; unknown. |
| Logo in the mail | Looked for a hosted logo URL in the repo and inputs | None | The current mail template has no image either | Text wordmark "SHERLOCKED ESCAPE ROOMS". No invented URL. Mail clients (Gmail, Outlook) do not show SVG, so a hosted PNG is needed if a logo is wanted. |
| Booking-portal card in the mail | Judged | Removed | A voucher order has no booking to reschedule; the portal link would lead nowhere useful | Replaced by a "How to use your Sherlocked voucher" card with a "Book your room" button. |
| Internal-reference block in the mail | Judged | Kept, smaller and greyer | It is in the current template and lets staff open the order from a guest's reply; uses a proven tag | Marked `INTERNAL REFERENCE START/END` so it is easy to delete. |
| Does the coupon render in Quinbook's PDF engine? | Rik pasted his tuned copy of `coupon-a4-print.html` on TEST-VOUCHER and sent Quinbook's preview PDF (2026-12-10) | **Works.** One A4 page; data-URI SVG logo renders; gold borders and colours print; serif font renders (Times-like). `[DISCOUNT]` prints as `1 €` (value 1.00: no decimals, euro sign after). Dates print as `dd.MM.yyyy` (`10.12.2026`). The preview fills `[CODE]` with `##CODE##`, `[VALIDTHRU]` with `01.01.0001` and `[ORDER_ID]` with `00000000`: dummy values of the preview, not of a sale. | `docs/voucher-templates/evidence/quinbook-preview-test-voucher-2026-12-10.pdf` (+ .png) | Assumptions 1 to 4 confirmed except the real code, valid-until date and order number, which need one real test sale. Rik's layout tweaks (no brand line or rules, wider plaque, 50/50 columns, italic grey conditions, Times first) are now in `src/coupon.src.html`. |

## The credit in the mail: options

| Option | How | Risk | Verdict |
|---|---|---|---|
| 1. Fixed text and table | Sentence "you paid 85% of its value" plus a table of all six price/value pairs, and "the exact value is printed on the voucher" | None; goes stale only if the amounts change | **In the template now.** |
| 2. Value in the item name | Name the items e.g. "Sherlocked voucher - value EUR 150"; `*\|ORDERTABLE\|*` lists the item name (seen in the 2026-12-06 test mail) | The host app reads item names; coordinate with the app stream | **Recommended on top of 1.** After that the fixed table can go (`VALUE TABLE START/END`). |
| 3. One mail per item with the value typed in | Six templates | Only works if Quinbook can attach a mail template to an item. Not known. | Ask Quinbook. |
| 4. A real merge tag | Ask Quinbook support for the full tag list | None | Ask Quinbook; swap in when proven. |

## Differences from the printed gift card

- Room order: the card says The Vault, The Architect, The Alchemist; the templates use Rik's order (2026-12-08): The Architect, The Vault, The Alchemist, Sherlock's Brain Fog. **The printed card still has the old order.**
- Conditions: added "only" and "not for games or merchandise" to match the decided facts. The rest of the wording is the card's.
- "Valid Until" is one box, not Day / Month / Year: `[VALIDTHRU]` is one value in a format Quinbook decides.
- Portrait A4 in one frame instead of two landscape panels.
- Logo added at the top; the card has only the text line.
- A small line "Order [ORDER_ID] · purchased [ORDER_AT]" at the bottom, for support.

## Assumptions only a real Quinbook test PDF or test mail can confirm

1. `[DISCOUNT]` prints the credit (not the price paid) and its format.
2. The engine honours `@page` size and margin, prints background colours (dark variant depends on it) and table borders.
3. A data-URI SVG `<img>` renders, and the template field accepts about 15 KB of HTML.
4. `[QRIMAGE]` is a URL or data URI that works in an `<img src>`, as in Quinbook's example.
5. Date format of `[VALIDTHRU]` and `[ORDER_AT]`; whether `[ORDER_ID]` is the guest-facing order number.
6. The voucher PDF reaches the guest as an attachment or as a download link (the mail says "comes with this email as a PDF").
7. Quinbook's mail editor keeps the pasted HTML intact (the current template shows the editor rewrites markup).
8. `https://sherlocked.nl/book` is the right booking link (taken from the gift card; the host is not reachable from this session).

## Answers from Rik (2026-12-09)

| Question | Answer | Effect |
|---|---|---|
| Separate mail template for voucher sales? | Yes: a separate voucher confirmation template can be made in Quinbook and attached to these sales. | The voucher mail does not touch the booking confirmation. |
| White or black coupon? | White. | `coupon-a4-print.html` is the template to paste. `coupon-a4-dark.html` stays in the repo as reference only. |
| Dutch version? | No, English is fine. | Nothing to build. |
| Rename the six items with the value in the name? | Only if really needed. | Not needed: the fixed price/value table in the mail covers it. No rename, the table stays. |
| Partly used voucher? | Rik decided (2026-12-10): the remaining balance stays on the voucher until it expires. Evidence: Quinbook voucher 926D7IS1, value 159.00, redeemed 149.00, remaining 10.00, state Active. | Both templates now say "Any remaining balance stays on the voucher until it expires. Not refundable or exchangeable for cash." The earlier single-use wording is gone. |
| QR code on the voucher? | No (2026-12-09): removed. Code and "Valid Until" now sit side by side. | `[QRIMAGE]` is no longer used; rows above that mention the QR are history. |
| Colour of the amount? | Gold `#DAA51F`, the Sherlocked gold used everywhere. | Amount and all gold lines use `#DAA51F`. |
| Which placeholders on the voucher? | Rik pasted Quinbook's own list with descriptions (2026-12-10); it matches the example file one to one. | Used: `[DISCOUNT]` (Discount / value), `[CODE]`, `[VALIDTHRU]`, `[ORDER_ID]` (Order number), `[DATE]` (Creation date, replaces the timestamp `[ORDER_AT]`). Left out: `[QRIMAGE]` (Rik), `[PUBLIC_DESCRIPTION]` (content unknown), `[REC_*]` (buyer details on what is often a gift), `[CREATED_AT]` and `[ORDER_AT]` (timestamps). |
| Sample previews and the dark variant? | Removed (Rik, 2026-12-10): files with made-up values looked like the templates and hid the placeholders. | Only the two paste files stay in `docs/voucher-templates/`. |
| Test on TEST-VOUCHER? | Yes, Rik will do it. | Waiting for the test PDF and test mail. |

## Still open

1. Test PDF and test mail from Quinbook (Rik): confirms the assumptions above, mainly the `[DISCOUNT]` format, page fit and logo.
2. If the mail template can be attached per item (not only per group of sales): six mail variants with the exact value typed in would replace the fixed table. Can be generated on request.
3. Keep the "For Internal Reference Only" link in a guest mail?
4. Is there a hosted PNG of the logo for the mail?
5. Should the printed gift card get the new room order too?
6. Ask Quinbook: the full list of mail merge tags (is there one for the voucher value?), and which PDF engine renders coupon templates.
