// Voice-over script for the host instruction video. One cue = one stretch of speech.
// The recorder (record.js) shows each cue as subtitles and holds the picture for its length;
// when audio/<id>.mp3 exists, that file's length is used instead of the estimate.
module.exports = [
  { id: "c0-title", chapter: "", text: "Sales should be easy. We tried to make that happen." },
  { id: "c0-open", chapter: "One sale, real time", text: "One sweater. Sold and paid in under twenty seconds. Here is how it works." },

  { id: "c1-why", chapter: "1 · Open the shop", text: "Your guests are finished, happy and full of stories. This is the moment to share the Sherlocked shop. And the iPad is right there to pick up." },
  { id: "c1-home", chapter: "1 · Open the shop", text: "Press the home button." },
  { id: "c1-keys", chapter: "1 · Open the shop", text: "Then tap the crossed keys." },

  { id: "c2-letter", chapter: "2 · Log in on your own name", text: "First, pick your own name. Tap the first letter of your last name." },
  { id: "c2-name", chapter: "2 · Log in on your own name", text: "Then tap your name. Every sale you make will be registered in your name, and you'll automatically receive your commission on all voucher sales." },

  { id: "c3-share", chapter: "3 · Share the screen", text: "The screen is made to share. Turn the iPad towards your guest. They may see everything you see, so let the screen do part of the selling." },
  { id: "c3-lang", chapter: "3 · Share the screen", text: "Dutch or English for your guest? One tap." },

  { id: "c4-cards", chapter: "4 · The voucher", text: "The shop opens on the voucher page: four different credit values. Your guests can buy credit for their next visit, for fifteen percent less. So they buy one euro for eighty-five cents." },
  { id: "c4-line", chapter: "4 · The voucher", text: "The line under each card suggests what the value will cover, but the exact price of a room can differ. If the room's price is higher, they may need to pay a little extra at checkout." },
  { id: "c4-terms", chapter: "4 · The voucher", text: "Tap a card and walk your guest through three short points: what it is worth, where it is valid, and what happens with the rest of the balance." },
  { id: "c4-agree", chapter: "4 · The voucher", text: "Your guest agrees, and the voucher is in the cart." },
  { id: "c4-guest", chapter: "4 · The voucher", text: "Now choose the guest. The list comes straight from Quinbook, so give it a few seconds." },
  { id: "c4-room", chapter: "4 · The voucher", text: "Pick the room they just played, and there they are. No typing." },
  { id: "c4-pay", chapter: "4 · The voucher", text: "Check, and tap Checkout. The amount appears on the Solo, the SumUp card reader, and your guest taps their card." },
  { id: "c4-done", chapter: "4 · The voucher", text: "Paid. The voucher goes to your guest by email. And you just earned ten euros commission." },
  { id: "c4-card", chapter: "4 · The voucher", text: "Would your guests like something physical to take home with them? Write down the code, the value and the date on the gift card, and put it in an envelope." },
  { id: "c4-logout", chapter: "4 · The voucher", text: "Tap Done, log out. The app goes back to the names, so the next sale lands on the right host." },

  { id: "c5-clothing", chapter: "5 · Quick sales", text: "Everything else is even quicker. Clothing: tap the item, tap the size. You see the stock for every size." },
  { id: "c5-shop", chapter: "5 · Quick sales", text: "Shop. Games, books and other items." },
  { id: "c5-tip", chapter: "5 · Quick sales", text: "A guest who wants to thank you? Tip. Every tip goes straight to the hosts." },
  { id: "c5-pay", chapter: "5 · Quick sales", text: "Open the cart and tap Checkout. Your guest pays on the Solo, the SumUp card reader." },

  { id: "c6-find", chapter: "6 · Extra players", text: "One more player joins at the last minute? Tap Players and find the group. The bookings also come from Quinbook, so again: a few seconds." },
  { id: "c6-add", chapter: "6 · Extra players", text: "Add the extra player. The app works out the right price for that room and that group size." },
  { id: "c6-pay", chapter: "6 · Extra players", text: "Checkout, and it is paid on the Solo, the SumUp card reader, right away. The booking is updated." },

  { id: "c7-solo", chapter: "7 · The Solo", text: "The Solo is the SumUp card reader that takes the customer's card. You see its light. Green means it's ready. If it lights up red, first reconnect the Solo, just by tapping the correct one." },

  { id: "c8-settings", chapter: "8 · Settings", text: "Settings sits right under your name. Language: Dutch or English. Theme: dark or light." },
  { id: "c8-help", chapter: "8 · Settings", text: "Questions? Open Help in the app. Short answers for when something goes wrong, or if you have any other questions." },
  { id: "c8-logout", chapter: "8 · Settings", text: "Finished? Log out. The app also logs you out after every sale, and after nine minutes without a touch." },

  { id: "c9-end", chapter: "", text: "Fast for you, clear for your guest." },
];
