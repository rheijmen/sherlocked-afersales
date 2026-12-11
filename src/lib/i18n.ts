// Guest-facing texts (vouchers, terms, FAQ, room prices) switch NL/EN.
// Host-facing texts stay Dutch, as in the prototype.

export type Lang = "nl" | "en";

const nl = {
  roomPrices: "Bekijk kamerprijzen",
  roomPricesTitle: "Kamerprijzen",
  roomPricesSub: "Prijs per boeking voor de hele groep, uit Quinbook.",
  room: "Kamer",
  players: "Spelers",
  weekdays: "Doordeweeks",
  allDays: "Weekend",
  close: "Sluiten",
  tba: "volgt",
  vouchers: "Vouchers",
  voucherInfo: ["15% korting op escape room tegoed", "3 jaar geldig", "Voor The Architect, The Vault, The Alchemist en Sherlock's Brain Fog", "Een restbedrag blijft op de voucher staan tot de einddatum. Niet restitueerbaar en niet inwisselbaar voor contant geld."],
  credit: "Tegoed",
  pay: "Betaal",
  back: "‹ Terug",
  termsTitle: (credit: string) => `Jouw voucher: ${credit} tegoed`,
  terms: [
    (credit: string, years: number) => `Deze voucher is <b>${credit}</b> waard en is <b>${years} jaar</b> geldig.`,
    () => `Te gebruiken als je online boekt voor <b>The Architect, The Vault, The Alchemist of Sherlock's Brain Fog</b>. Het bedrag gaat van je boeking af.`,
    () => `Een restbedrag blijft op de voucher staan tot de einddatum. Niet restitueerbaar en niet inwisselbaar voor contant geld.`,
  ],
  clear: "Duidelijk",
  deal: "Is dat akkoord? Dan is de 15% korting voor jou!",
  agree: "Akkoord, ik wil de korting",
  questions: "Vragen?",
  chatHi: "Hoi! Tik op een vraag:",
  chatOther: "Andere vraag? Vraag het gerust aan de host.",
  faq: [
    ["Waar kan ik hem gebruiken?", "Voor The Architect, The Vault, The Alchemist en Sherlock's Brain Fog. Niet voor games of merch."],
    ["Hoe gebruik ik hem?", "Je krijgt de voucher per e-mail. Vul de code in als je online boekt; het tegoed gaat van het totaal af."],
    ["Wat als mijn boeking minder kost?", "Een restbedrag blijft op de voucher staan tot de einddatum. Niet restitueerbaar en niet inwisselbaar voor contant geld."],
    ["Wat als mijn boeking meer kost?", "Dan betaal je het verschil gewoon bij het boeken."],
    ["Kan ik vouchers combineren?", "Nee, één voucher per boeking."],
    ["Mag ik elke dag spelen?", "Ja, geen dagbeperkingen. De voucher is 3 jaar geldig."],
  ] as [string, string][],
};

const en: typeof nl = {
  roomPrices: "View room prices",
  roomPricesTitle: "Room prices",
  roomPricesSub: "Price per booking for the whole group, from Quinbook.",
  room: "Room",
  players: "Players",
  weekdays: "Weekdays",
  allDays: "Weekend",
  close: "Close",
  tba: "tba",
  vouchers: "Vouchers",
  voucherInfo: ["15% off escape room credit", "Valid for 3 years", "For The Architect, The Vault, The Alchemist and Sherlock's Brain Fog", "Any remaining balance stays on the voucher until it expires. Not refundable or exchangeable for cash."],
  credit: "Credit",
  pay: "Pay",
  back: "‹ Back",
  termsTitle: (credit) => `Your voucher: ${credit} credit`,
  terms: [
    (credit, years) => `This voucher is worth <b>${credit}</b> and is valid for <b>${years} years</b>.`,
    () => `Use it when you book online for <b>The Architect, The Vault, The Alchemist or Sherlock's Brain Fog</b>. The amount comes off your booking.`,
    () => `Any remaining balance stays on the voucher until it expires. Not refundable or exchangeable for cash.`,
  ],
  clear: "Got it",
  deal: "Sounds good? Then the 15% discount is yours!",
  agree: "Agreed, I'll take the discount",
  questions: "Questions?",
  chatHi: "Hi! Tap a question:",
  chatOther: "Something else? Just ask the host.",
  faq: [
    ["Where can I use it?", "For The Architect, The Vault, The Alchemist and Sherlock's Brain Fog. Not for games or merch."],
    ["How do I use it?", "You get the voucher by email. Enter the code when you book online; the credit comes off the total."],
    ["What if my booking costs less?", "Any remaining balance stays on the voucher until it expires. Not refundable or exchangeable for cash."],
    ["What if my booking costs more?", "You simply pay the difference when you book."],
    ["Can I combine vouchers?", "No, one voucher per booking."],
    ["Can I play any day?", "Yes, no day restrictions. The voucher is valid for 3 years."],
  ],
};

export const TEXT: Record<Lang, typeof nl> = { nl, en };
