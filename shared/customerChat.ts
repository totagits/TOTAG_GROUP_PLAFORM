import { z } from "zod";
import { merchandiseFeaturedOffers } from "./merchandiseOffers";
import { KITCHEN_CATALOG, KITCHEN_SIDES, kitchenMoney, type KitchenProduct } from "./kitchenCatalog";

const topics = {
  cargo: ["Cargo Handling", "/cargo", "Cargo Handling covers port operations, freight forwarding, warehousing and distribution.", /\b(?:cargo|freight|customs|clearing|warehousing|shipping|port handling|stevedoring)\b/],
  farm: ["TOTAG FARM", "/farm", "TOTAG FARM covers crop production, livestock and agricultural technology. Explore the Farm projects and market pages for current information.", /\b(?:totag farm|farm|farming|agribusiness|crop|crops|agriculture|cocoa|livestock|horticulture)\b/],
  petroleum: ["Petroleum Services", "/petroleum", "Petroleum Services covers commercial fuel supply, distribution, storage and logistics.", /\b(?:petroleum|fuel|diesel|gasoline|petrol)\b/],
  construction: ["General Construction", "/construction", "General Construction offers civil works, infrastructure development and construction project management.", /\b(?:construction|civil works|road construction|renovation|building contractor)\b/],
  merchandise: ["General Merchandise", "/general-merchandise", "Browse current retail, wholesale and quote-only products in the General Merchandise storefront. Select an offer and choose Request a quote to send your requirements and follow the conversation in My Account.", /\b(?:merchandise|armchairs?|school benches|school uniforms?|embroidery|water pumps?|dryers?|wholesale)\b/],
  catering: ["Catering & Events", "/catering", "TOCEPS offers corporate catering, social celebrations and event planning. Select Request Service Quote on the catering page and include the event date, location and guest count.", /\b(?:toceps|catering|weddings?|banquet|buffet|event planning|conference|corporate event)\b/],
  it: ["IT Services", "/it-services", "TOTAG IT Services offers custom software, cloud infrastructure, cybersecurity and technical training. The Enterprise SaaS page covers HRMIS and FIMS.", /\b(?:it services|totag it|tis|software|school erp|school management system|hrmis|fims|saas|cloud|cybersecurity|cyber security|it training)\b/],
  stationery: ["Stationery Supplies", "/stationery", "Stationery Supplies handles office and educational supplies for businesses, schools and institutions.", /\b(?:stationery|stationary|office supplies|school supplies|pens|notebooks|copy paper|printer paper|reams)\b/],
  solar: ["Solar Energy", "/solar", "Solar Energy handles solar PV and energy-storage projects, including supply, installation, commissioning and maintenance.", /\b(?:solar|inverters?|photovoltaic|battery storage|microgrids?|panels)\b/],
  kitchen: ["TOTAG Kitchen", "/catering/kitchen", "TOTAG Kitchen's menu lists meals, party trays and fresh juices. Choose your item and options there to order or request a quote where shown.", /\b(?:kitchen|food|menu|meal|meals|platter|platters|party tray|party trays|juices?|grill(?:ed)? fish|jollof|ribs)\b/],
} as const;

type Topic = keyof typeof topics;
type Link = { label: string; url: string };
export type ChatShopProduct = {
  name: string;
  description: string | null;
  quoteOnly: boolean;
  inStock: boolean;
  price?: string | null;
  usdPrice?: string | null;
  featured?: boolean;
  featureSlot?: number | null;
};
type Catalogs = {
  kitchen: () => Promise<KitchenProduct[]>;
  merchandise: () => Promise<ChatShopProduct[]>;
};
const topicNames = Object.keys(topics) as Topic[];
const contact: Link = { label: "Contact TOTAG Group", url: "/#contact" };
const link = (topic: Topic): Link => ({ label: topics[topic][0], url: topics[topic][1] });
const pathTopics = Object.fromEntries(topicNames.map(topic => [topics[topic][1], topic]));
const text = (value: string) => value.toLowerCase().normalize("NFKC").replace(/[^a-z0-9]+/g, " ").trim()
  .replace(/\b(?:bbq|barbeque)\b/g, "barbecue").replace(/\bgrilled fish\b/g, "grill fish")
  .replace(/\b(\d+)\s*(?:litres?|liters?|ltrs?|lt)\b/g, "$1l")
  .replace(/\b(\d+)\s+(ml|l)\b/g, "$1$2").replace(/\b1000ml\b/g, "1l");
const includesPhrase = (query: string, phrase: string) => !!phrase && (" " + query + " ").includes(" " + phrase + " ");
const response = (message: string, links: Link[], topic?: Topic, item?: string) => ({
  response: message, links, context: topic ? { topic, item } : null,
});

export const chatInput = z.object({
  session_id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/).optional().or(z.literal("")),
  message: z.string().trim().min(1).max(1200),
  page: z.string().max(300).startsWith("/").optional(),
  context: z.object({ topic: z.enum(topicNames as [Topic, ...Topic[]]), item: z.string().max(80).optional() }).nullish(),
});


export type CustomerChatInput = z.infer<typeof chatInput>;

export function includeDefaultMerchandiseOffers(products: ChatShopProduct[]) {
  const occupiedSlots = new Set(products.filter(product => product.featured).map(product => product.featureSlot));
  return [...products, ...merchandiseFeaturedOffers.flatMap((offer, slot) => occupiedSlots.has(slot)
    ? [] : [{ name: offer.name, description: offer.summary, quoteOnly: true, inStock: false }])];
}

const tracking = /\b(?:track(?:ing)? (?:my |an? |the )?(?:order|shipment|delivery)|track my|where is (?:my |the )?(?:order|shipment|delivery)|order status|delivery status|tracking number|(?:tot|ord) \d{4,})\b/;
const privateRequest = /\b(?:(?:my|our) (?:account|payment|invoice|quote|balance)|(?:payment|quote|refund) status|charged twice|payment failed|reset (?:my )?password|receipt|refund my)\b/;
const terms = /\b(?:warranty|guarantee|refund|returns?|policy|bank account|account number|mobile money number|send money|pay to|tax|gst|discount|opening hours|hours|address|phone|email)\b/;
const human = /\b(?:complaint|human agent|representative|speak to|contact|support ticket|escalate)\b/;
const overviewQuestion = /\b(?:what (?:does|do|is|are)\b|what .+ (?:does|do|offers?)$|(?:tell me|learn|know) about|(?:overview|company profile|what kind of work)\b)/;
const companyQuestion = /\b(?:totag group|the company|your company|company profile|about totag)\b/;
const askPermission = /\b(?:can|could|may) i ask\b.*\b(?:question|questions|about)\b/;
const customSoftware = /\b(?:custom software|bespoke software|software development|web apps?|mobile apps?|enterprise integrations?)\b/;
const services = /\b(?:services|products|solutions|offers?|supply|sell|provide|help with|do you do|what do you|what does|what is|what can)\b/;
const quote = /\b(?:quote|quotation|proforma|pricing|prices?|cost|how much|estimate)\b/;
const otherSector = /\b(?:education|healthcare|hospital|clinic|admissions)\b/;

function contextTopic(query: string, page?: string, previous?: Topic) {
  const path = (page || "").split(/[?#]/, 1)[0].replace(/\/$/, "");
  const pageTopic = pathTopics[path] ?? (path.startsWith("/it-services/") || path === "/saas" ? "it"
    : path.startsWith("/farm/") ? "farm" : path.startsWith("/catering/kitchen/") ? "kitchen"
    : path.startsWith("/catering/") ? "catering" : undefined);
  const explicit = topicNames.filter(topic => includesPhrase(query, text(topics[topic][0])) ||
    (topic === "it" && /\b(?:totag it|tis)\b/.test(query)));
  const hints = topicNames.filter(topic => topics[topic][3].test(query));
  const matches = explicit.length ? explicit : hints.filter(topic =>
    !(topic === "solar" && /\bsolar water pumps?\b/.test(query)) &&
    !(topic === "catering" && hints.includes("kitchen")) &&
    !(topic === "cargo" && hints.includes("petroleum") && /\bfuel (?:shipping|logistics)\b/.test(query)));
  if (matches.length) return matches;
  if (bestMatches(query, KITCHEN_CATALOG).length) return ["kitchen"] as Topic[];
  return [previous ?? pageTopic].filter((topic): topic is Topic => !!topic);
}

function bestMatches<T extends { name: string }>(query: string, products: T[]) {
  const queryWords = new Set(query.split(" "));
  const candidates = products.map(product => {
    const name = text(product.name);
    if (includesPhrase(query, name)) return { product, score: 100 };
    const words = name.split(" ").filter(word => !["with", "and", "tray", "juice", "locally", "made"].includes(word));
    return { product, score: words.length && words.every(word => queryWords.has(word) ||
      queryWords.has(word + "s") || (word.endsWith("s") && queryWords.has(word.slice(0, -1))))
      ? 20 + words.length : 0 };
  }).filter(candidate => candidate.score > 0).sort((a, b) => b.score - a.score);
  const best = candidates.filter(candidate => candidate.score === candidates[0]?.score);
  return best.filter(({ product }) => !best.some(({ product: other }) =>
    product !== other && text(product.name) !== text(other.name) &&
    includesPhrase(text(other.name), text(product.name)))).map(candidate => candidate.product);
}

function differsByOneEdit(expected: string, actual: string) {
  if (expected === actual || Math.abs(expected.length - actual.length) > 1) return false;
  const [shorter, longer] = expected.length > actual.length ? [actual, expected] : [expected, actual];
  let firstDifference = 0;
  while (firstDifference < shorter.length && shorter[firstDifference] === longer[firstDifference]) firstDifference++;
  if (shorter.length !== longer.length) return shorter.slice(firstDifference) === longer.slice(firstDifference + 1);
  if (shorter.slice(firstDifference + 1) === longer.slice(firstDifference + 1)) return true;
  return shorter[firstDifference] === longer[firstDifference + 1] &&
    shorter[firstDifference + 1] === longer[firstDifference] &&
    shorter.slice(firstDifference + 2) === longer.slice(firstDifference + 2);
}

// Use the live category to restrict typo matches and require the other name words to match exactly.
function kitchenTypoMatches(query: string, products: KitchenProduct[]) {
  const queryWords = new Set(query.split(" "));
  const possibleTypos = Array.from(queryWords).filter(word => /^[a-z]{4,}$/.test(word));
  return products.filter(product => {
    const words = text(product.name).split(" ").filter(word => !["juice", "tray", "with", "and"].includes(word));
    const unmatched = words.filter(word => !queryWords.has(word));
    return unmatched.length === 1 && unmatched[0].length >= 5 &&
      possibleTypos.some(word => differsByOneEdit(unmatched[0], word));
  });
}

async function kitchenAnswer(query: string, previousItem: string | undefined, load: Catalogs["kitchen"]) {
  const links = [link("kitchen")];
  if (/\b(?:allerg\w*|halal|gluten|vegan|ingredients|nutrition)\b/.test(query)) {
    return response("Please confirm ingredients or dietary requirements with the Kitchen team before ordering.", [...links, contact], "kitchen");
  }
  if (/\b(?:delivery|pickup|pick up|checkout|payment methods|how (?:can|do) i (?:order|pay))\b/.test(query)) {
    return response("Choose pickup or request a delivery quote in the Kitchen checkout. Checkout shows the payment options available for your order and confirms payment after verification.", links, "kitchen");
  }
  if (/\bsides?\b/.test(query)) {
    return response("The Kitchen lists these sides for eligible meals: " + KITCHEN_SIDES.join(", ") + ". The menu shows how to choose three sides.", links, "kitchen");
  }
  const products = await load();
  const category = /\b(?:juice|juices|flavou?rs)\b/.test(query) ? "juice"
    : /\b(?:trays?|party)\b/.test(query) ? "tray" : /\bmeals\b/.test(query) ? "meal" : undefined;
  const candidates = category ? products.filter(product => product.category === category) : products;
  const dish = /\bplatter\b/.test(query)
    ? products.find(product => product.id === "meal-platter") : undefined;
  const exact = dish ? [dish] : bestMatches(query, candidates);
  const fuzzy = exact.length === 0 && category ? kitchenTypoMatches(query, candidates) : [];
  const matched = exact.length ? exact : fuzzy;
  const followUp = /^(?:(?:and|what about|how about) )?(?:large|small|regular|1l|500ml|(?:1 )?gallon|how much|prices?|sizes?)\b/.test(query);
  const item = matched[0] ?? (followUp ? products.find(product => product.id === previousItem) : undefined);
  if (matched.length > 1) {
    return response("Which menu item do you mean? " + matched.slice(0, 6).map(product => product.name).join(", ") + ".", links, "kitchen");
  }
  if (item) {
    const variants = item.variants.filter(option => includesPhrase(query, text(option.label)) ||
      includesPhrase(query, text(option.id)) || (option.id === "gallon" && includesPhrase(query, "gal")));
    const options = (variants.length ? variants : item.variants).map(option => option.label + " — " +
      (option.priceCents === null ? "request a quote" : "US" + kitchenMoney(option.priceCents)));
    const itemName = fuzzy.length === 1 ? "If you meant " + item.name + ":" : item.name;
    return response([itemName, item.description, options.join("\n")].filter(Boolean).join("\n"), links, "kitchen", item.id);
  }
  if (category && candidates.length && !quote.test(query)) {
    return response("The current Kitchen menu lists " + candidates.slice(0, 8).map(product => product.name).join(", ") +
      (candidates.length > 8 ? ", and more." : "."), links, "kitchen");
  }
  return response("Which Kitchen item would you like me to check? The menu shows the current choices, sizes and prices.", links, "kitchen", previousItem);
}

function merchandiseAnswer(products: ChatShopProduct[]) {
  if (products.length === 1) {
    const [product] = products;
    const price = product.usdPrice ?? product.price;
    const listedPrice = !product.quoteOnly && price != null && /^\d+(\.\d{1,2})?$/.test(price)
      ? "Listed price: " + (product.usdPrice != null ? "US$" : "L$") +
        Number(price).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : undefined;
    return response([product.name, product.description, listedPrice, product.quoteOnly
      ? "Use Request a quote on the storefront to confirm pricing and availability."
      : product.inStock ? "The storefront lists this item in stock."
      : "The storefront does not currently list this item in stock."].filter(Boolean).join("\n"),
    [link("merchandise")], "merchandise");
  }
  if (products.length > 1) return response("Which product do you mean? " + products.slice(0, 6).map(product => product.name).join(", ") + ".", [link("merchandise")], "merchandise");
}

export async function answerCustomerChat(input: CustomerChatInput, catalogs: Catalogs) {
  const query = text(input.message);
  if (/^(?:hi|hello|hey|good morning|good afternoon|good evening|greetings|start)$/.test(query)) {
    return response("Hello! Ask about a TOTAG service, the Kitchen menu, merchandise quotes or order tracking.", []);
  }
  if (/\b(?:subsidiaries|business divisions|companies in the group|what does totag group do)\b/.test(query)) {
    const names = topicNames.filter(topic => topic !== "kitchen").map(topic => topics[topic][0]);
    return response("The public site lists " + names.join(", ") + ". TOTAG Kitchen is part of Catering & Events.",
      [{ label: "Explore TOTAG subsidiaries", url: "/#services" }]);
  }

  if (companyQuestion.test(query) && askPermission.test(query)) {
    return response("Yes. You can ask about TOTAG Group, its subsidiaries, public services, or where to get support. Ask your company question here.",
      [{ label: "About TOTAG Group", url: "/#about" }, contact]);
  }
  if (companyQuestion.test(query) && overviewQuestion.test(query) && !topicNames.some(name => topics[name][3].test(query))) {
    return response("TOTAG Group of Companies Ltd is a Liberian business group. Its subsidiaries cover cargo, farming, petroleum, construction, merchandise, catering, IT, stationery and solar energy.",
      [{ label: "About TOTAG Group", url: "/#about" }, { label: "Explore TOTAG subsidiaries", url: "/#services" }]);
  }

  const matches = contextTopic(query, input.page, input.context?.topic);
  const [topic] = matches;
  if (otherSector.test(query) && !topics.it[3].test(query) && !topicNames.some(name => topics[name][3].test(query))) {
    return response("Please share the school, healthcare project or service name with TOTAG Group so the team can direct your inquiry.", [contact]);
  }
  if (matches.length > 1) {
    return response("Which service do you mean: " + matches.map(match => topics[match][0]).join(" or ") + "?", matches.map(link));
  }
  if (tracking.test(query) || query === "track" || query === "tracking") {
    if (topic === "kitchen") return response("Open Kitchen tracking and use the tracking link or code from your order confirmation.",
      [{ label: "Track a Kitchen order", url: "/catering/kitchen/track" }], topic);
    if (topic === "cargo" || /\bshipment\b/.test(query)) {
      return response("For a cargo shipment update, contact the Cargo team with your shipment reference.", [link("cargo"), contact], "cargo");
    }
    if (topic === "merchandise") return response("Use the order number from your purchase confirmation on the Merchandise tracking page.",
      [{ label: "Track a Merchandise order", url: "/order-tracking" }], topic);
    return response("Are you tracking a Kitchen order, a Merchandise order, or a cargo shipment?", [
      { label: "Kitchen order tracking", url: "/catering/kitchen/track" },
      { label: "Merchandise order tracking", url: "/order-tracking" }, link("cargo"),
    ]);
  }
  if (privateRequest.test(query) && topic === "merchandise" && /\bquote\b/.test(query)) {
    return response("Open My Account to see your quote requests and replies from Sales.",
      [{ label: "Open My Account quotes", url: "/general-merchandise?view=quotes" }], topic);
  }
  if (privateRequest.test(query) || terms.test(query) || human.test(query)) {
    return response("The TOTAG team can confirm the details for your inquiry. Use the official contact form and mention the service involved. Keep passwords and payment credentials out of chat.",
      topic ? [link(topic), contact] : [contact], topic);
  }
  if (!topic && /\b(?:price|prices|how much|sell|in stock|stock|buy|availability|available)\b/.test(query)) {
    try {
      const kitchenItems = bestMatches(query, await catalogs.kitchen());
      if (kitchenItems.length) return await kitchenAnswer(query, undefined, async () => kitchenItems);
      const productAnswer = merchandiseAnswer(bestMatches(query, await catalogs.merchandise()));
      if (productAnswer) return productAnswer;
    } catch {
      return response("I could not verify the current catalog. Check the Kitchen menu or the Merchandise storefront.", [link("kitchen"), link("merchandise"), contact]);
    }
  }
  if (!topic) {
    return response("Which TOTAG service or product are you asking about? You can name the subsidiary, menu item, or product.",
      [{ label: "Explore TOTAG subsidiaries", url: "/#services" }, contact]);
  }
  try {
    if (topic === "kitchen") {
      if (services.test(query) && !quote.test(query) && /\b(?:kitchen|menu)\b/.test(query) && !/\b(?:tray|trays|meal|meals|juice|juices)\b/.test(query)) {
        return response(topics.kitchen[2], [link(topic)], topic);
      }
      return await kitchenAnswer(query, input.context?.topic === topic ? input.context.item : undefined, catalogs.kitchen);
    }
    if (topic === "merchandise") {
      const productAnswer = merchandiseAnswer(bestMatches(query, await catalogs.merchandise()));
      if (productAnswer) return productAnswer;
      return response(topics.merchandise[2], [link(topic)], topic);
    }
  } catch {
    return response("The live catalog is temporarily unavailable. Try again or check the official page for current information.", [link(topic), contact], topic);
  }

  if (topic === "solar" && /\b(?:quote|sizing|size|battery|backup|cost|price|estimate|how much)\b/.test(query)) {
    return response("For a solar assessment, share the site location, equipment you need to power, typical running hours and any backup requirements. The Solar team can confirm the system size and quote.", [link(topic), contact], topic);
  }
  if (topic === "cargo" && quote.test(query)) {
    return response("For a freight quote, share the origin, destination, cargo type, approximate weight and dimensions, and target shipping date.", [link(topic), contact], topic);
  }
  if (topic === "petroleum" && quote.test(query)) {
    return response("For a bulk fuel quote, share the fuel type, volume in litres, destination and requested delivery date.", [link(topic), contact], topic);
  }
  if (topic === "construction" && quote.test(query)) {
    return response("For a construction estimate, provide the project location, scope, timeline and any drawings or bill of quantities you have.", [link(topic), contact], topic);
  }
  if (topic === "stationery" && /\b(?:bulk|quote|procurement|buy|order|printing|supplies|supply|paper|toner)\b/.test(query)) {
    return response("The Stationery page lists office and school supplies and bulk procurement options. For a quote, send the item descriptions, quantities and delivery location.", [link(topic), contact], topic);
  }
  if (topic === "it" && customSoftware.test(query) && !quote.test(query)) {
    return response("Yes. TOTAG IT Services (TIS) builds custom web and mobile applications, enterprise software, and integrations with existing systems.",
      [{ label: "Custom Software Development", url: "/it-services/custom-software" }, link(topic)], topic);
  }
  if (topic === "it" && /\b(?:hrmis|fims|saas)\b/.test(query)) {
    return response("HRMIS covers human resources and FIMS covers financial management. See Enterprise SaaS for modules and subscription details.",
      [{ label: "Enterprise SaaS", url: "/saas" }, link(topic)], topic);
  }
  if (topic === "farm" && /\b(?:buy|sell|produce|market)\b/.test(query)) {
    return response("See the Farm Market for produce and use Farm Contact to confirm current availability or discuss supply.",
      [{ label: "Farm Market", url: "/farm/market" }, { label: "Farm Contact", url: "/farm/contact" }], topic);
  }
  if (quote.test(query) && topic !== "catering") {
    return response("For pricing or a project quotation, use the official service page or send your requirements through the contact form.", [link(topic), contact], topic);
  }
  if (topic === "catering" || overviewQuestion.test(query) || services.test(query) || query.split(" ").length <= 3) {
    return response(topics[topic][2], [link(topic)], topic);
  }
  return response("I can help with " + topics[topic][0] + " services and point you to the right place. What service or detail would you like to check?", [link(topic), contact], topic);
}

