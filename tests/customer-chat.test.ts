import assert from "node:assert/strict";
import test from "node:test";
import { KITCHEN_CATALOG } from "../shared/kitchenCatalog";
import { answerCustomerChat, chatInput } from "../shared/customerChat";

const catalogs = {
  kitchen: async () => KITCHEN_CATALOG,
  merchandise: async () => [
    { name: "Solar water pumps", description: "Sized to your water demand.", quoteOnly: true, inStock: false },
    { name: "Desk organizer", description: null, quoteOnly: false, inStock: true },
  ],
};

test("routes questions to every public subsidiary and distinguishes Kitchen from Catering", async () => {
  const cases = [
    ["Do you provide customs clearing?", "/cargo"],
    ["Where can I buy farm produce?", "/farm/market"],
    ["Quote for bulk diesel", "/petroleum"],
    ["What construction services do you offer?", "/construction"],
    ["How much are solar water pumps?", "/general-merchandise"],
    ["Can you cater a wedding?", "/catering"],
    ["Do you provide cybersecurity?", "/it-services"],
    ["Do you sell copy paper?", "/stationery"],
    ["Can you provide solar installation?", "/solar"],
    ["Hello, how much is the Smoked Ribs Tray?", "/catering/kitchen"],
  ];
  for (const [message, path] of cases) {
    const reply = await answerCustomerChat({ message }, catalogs);
    assert.ok(reply.links.some(link => link.url === path), message + ": " + reply.response);
  }
});

test("uses current Kitchen prices and remembers an item for size follow-ups", async () => {
  const updated = {
    ...catalogs,
    kitchen: async () => KITCHEN_CATALOG.filter(item => item.id === "grill-fish").map(item => ({
      ...item, variants: [{ id: "regular", label: "Regular", priceCents: 1700 }, { id: "large", label: "Large", priceCents: 2800 }],
    })),
  };
  const first = await answerCustomerChat({ message: "How much is regular grilled fish?" }, updated);
  assert.match(first.response, /US\$17\.00/);
  assert.doesNotMatch(first.response, /28\.00/);
  const next = await answerCustomerChat({ message: "What about large?", page: "/", context: first.context }, updated);
  assert.match(next.response, /US\$28\.00/);
  assert.doesNotMatch(next.response, /17\.00/);
});

test("stays honest about unavailable items, unverified policies and private lookups", async () => {
  const missing = await answerCustomerChat({ message: "Smoked Ribs Tray price" }, { ...catalogs, kitchen: async () => [] });
  assert.doesNotMatch(missing.response, /\$|in stock/i);
  const badCatalog = await answerCustomerChat({ message: "Smoked Ribs Tray price" }, { ...catalogs, kitchen: async () => { throw new Error(); } });
  assert.match(badCatalog.response, /temporarily unavailable/);
  const track = await answerCustomerChat({ message: "track order TOT-8891" }, catalogs);
  assert.match(track.response, /tracking a Kitchen order/);
  assert.doesNotMatch(track.response, /In Transit|TOT-8891/);
  const warranty = await answerCustomerChat({ message: "What is your solar warranty?" }, catalogs);
  assert.ok(warranty.links.some(link => link.url === "/#contact"));
  assert.doesNotMatch(warranty.response, /12-month/);
  const quote = await answerCustomerChat({ message: "Where is my quote?", page: "/general-merchandise" }, catalogs);
  assert.equal(quote.links[0].url, "/general-merchandise?view=quotes");
});

test("keeps service choices separate and validates malformed input", async () => {
  const ambiguous = await answerCustomerChat({ message: "solar and construction quote" }, catalogs);
  assert.deepEqual(new Set(ambiguous.links.map(link => link.url)), new Set(["/solar", "/construction"]));
  assert.equal(chatInput.safeParse({ message: 123 }).success, false);
  assert.equal(chatInput.safeParse({ message: " ".repeat(4) }).success, false);
  assert.equal(chatInput.safeParse({ message: "a".repeat(1201) }).success, false);
  assert.equal(chatInput.safeParse({ message: "Hi", context: { topic: "internal-admin" } }).success, false);
});


test("answers the homepage watermelon question with the requested bottle price", async () => {
  for (const size of ["1lt", "1 lt", "1L", "1 litre", "1000 ml"]) {
    const reply = await answerCustomerChat({ message: "what is the price for " + size + " watermelon juice?", page: "/" }, catalogs);
    assert.match(reply.response, /Watermelon Juice/);
    assert.match(reply.response, /1 litre bottle . US\$10\.00/);
    assert.doesNotMatch(reply.response, /US\$(?:5|35)\.00/);
    assert.equal(reply.links[0].url, "/catering/kitchen");
  }
});

test("answers the reported company and IT questions from the homepage", async () => {
  const reply = (message: string) => answerCustomerChat({ message, page: "/" }, catalogs);
  const company = await reply("Can I ask any question about the company too?");
  assert.match(company.response, /^Yes/);
  assert.ok(company.links.some(link => link.url === "/#about"));
  const overview = await reply("what TOTAG IT does?");
  assert.match(overview.response, /custom software.*cloud infrastructure.*cybersecurity/);
  const software = await reply("does TIS build custom software?");
  assert.match(software.response, /^Yes.*builds custom/);
  assert.equal(software.links[0].url, "/it-services/custom-software");
});

test("handles the reported juice typo using the current catalog and the requested size", async () => {
  const message = "what is the price of 500ml of Oranfe juice?";
  const orange = KITCHEN_CATALOG.find(product => product.id === "juice-orange")!;
  const answer = await answerCustomerChat({ message, page: "/", context: { topic: "it" } }, {
    ...catalogs,
    kitchen: async () => [orange],
  });
  assert.match(answer.response, /If you meant Orange Juice/);
  assert.match(answer.response, /500ml bottle . US\$5\.00/);
  assert.doesNotMatch(answer.response, /US\$(?:10|35)\.00/);

  const ambiguous = await answerCustomerChat({ message }, {
    ...catalogs,
    kitchen: async () => [orange, { ...orange, id: "oranve", name: "Oranve Juice" }],
  });
  assert.match(ambiguous.response, /^Which menu item/);
  assert.doesNotMatch(ambiguous.response, /US\$/);
  const missing = await answerCustomerChat({ message }, { ...catalogs, kitchen: async () => [] });
  assert.doesNotMatch(missing.response, /US\$/);
});
