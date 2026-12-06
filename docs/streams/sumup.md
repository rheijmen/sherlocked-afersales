# Stream: SumUp (branch stream/sumup)

| # | Question | How to check |
|---|----------|--------------|
| S1 | Which reader models are in use (hostdesk downstairs, The Alchemist)? Can a Solo reader be driven by the Cloud API with an Affiliate Key? | Ask Rik for models. Push a EUR 1 checkout, receive the webhook (solo.transaction.updated or what the docs say), refund it. |
| S2 | What does a sale made in the SumUp POS expose by API or webhook: items, seller, receipt email? | SumUp docs and a EUR 1 test sale in the POS if Rik allows it. |
| S3 | Can SumUp profiles per person tie a sale to a host, both for a POS sale and for a sale started from our own app? | Docs first; then test with Rik. |
| S4 | Does SumUp inventory expose stock by API, does it count down per sale, and can it be linked to Quinbook? | SumUp docs. |
| S5 | Does the tip option work on an app-initiated payment? | Test with the tip option on. Low priority. |
| S6 | What does a reader-only plan cost, and what happens to the POS Lite tablet? | Cannot be answered from code: put on docs/OPEN-FOR-RIK.md. |

Output: fill the table here with result and evidence and end with a conclusion per option A to D from SumUp's point of view.
