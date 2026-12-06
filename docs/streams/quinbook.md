# Stream: Quinbook (branch stream/quinbook)

Gate of the whole phase: step Q1. If Q1 cannot be made to work, stop, report to the orchestrator and wait for Rik.

| # | Question | How to check |
|---|----------|--------------|
| Q1 | Can a value coupon of a fixed amount (EUR 150) be created by API, not tied to one customer, valid on any day, usable only on the Beurs rooms and Brain Fog? What exactly was the earlier 403: wrong rights, wrong endpoint, wrong coupon type? | Create `TEST-VOUCHER-150` on the live API with the service account. Record the full request/response and any error. |
| Q2 | Does it behave: redeem EUR 150 or 200 on a booking of a different amount (for example 200 on 159) and see what remains. Does it work on other rooms, merch or items (it must not)? | Test booking with the coupon on a room it should work for and one it must not. |
| Q3 | Does Quinbook mail the code to the guest when the coupon is created by API? If not, is there another mail route (order confirmation, template, resend tools)? | Test with an internal email address only. |
| Q4 | Can the voucher be sold as an order with credit 150 and price 127.50? Cart, checkout, record payment (SumUp). With 9% VAT on the amount paid. | Create cart, checkout, record payment on a test order. |
| Q5 | Do Quinbook items carry stock, variants and locations, readable and writable by API? | Read the item endpoints. Note what the current connector tools do not expose. |
| Q6 | Is Brain Fog in the same Quinbook company as the Beurs rooms, so one coupon works for both? | Check companies and products. |

Output: fill the table here with result and evidence, list every test object you created and how you removed it, and end with a conclusion per option A to D from Quinbook's point of view.
