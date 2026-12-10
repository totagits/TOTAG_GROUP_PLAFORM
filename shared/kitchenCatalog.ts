/** TOTAG Kitchen single source of truth for public prices (USD cents). */
export type KitchenProduct = {
  id: string;
  name: string;
  category: "meal" | "tray" | "juice";
  description: string;
  variants: { id: string; label: string; priceCents: number | null }[];
  emoji: string;
  sidesEligible?: boolean;
  imageUrl?: string;
};
export const KITCHEN_MENU_ROLES = ["account_manager", "operations_supervisor"] as const;
export const canManageKitchenMenu = (role: string) => KITCHEN_MENU_ROLES.some(allowed => allowed === role);
const tray = (id: string, name: string, description: string, priceCents: number, label = "Tray"): KitchenProduct => ({
  id, name, description, category: "tray", emoji: "", variants: [{ id: "tray", label, priceCents }],
});
const trayPhotos = new Set([
  "fried-rice-tray", "barbecue-chicken-tray", "barbecue-pork-tray", "fishball-tray",
  "meatball-tray", "barbecue-spare-ribs-tray", "jolly-rice-tray", "dry-rice-fried-fish",
  "vegetable-rice-tray", "smoked-chicken-tray", "smoked-ribs-tray",
]);

const products: KitchenProduct[] = [
  { id: "snail", name: "Snail", category: "meal", description: "Liberian-style savory pepper-seasoned snail", emoji: "🐚", sidesEligible: true, variants: [{ id:"regular",label:"Regular",priceCents:1500 }] },
  { id: "spare-ribs", name: "Spare Ribs", category: "meal", description: "Slow-cooked, richly glazed ribs", emoji: "🍖", sidesEligible: true, variants: [{id:"regular",label:"Regular",priceCents:1000}] },
  { id: "grill-chicken", name: "Grilled Chicken Wings", category: "meal", description: "A full serving of seasoned, flame-grilled chicken wings", emoji: "🍗", sidesEligible: true, variants: [{id:"regular",label:"Regular",priceCents:1000}] },
  { id: "grill-fish", name: "Grill Fish", category: "meal", description: "Fresh grilled fish, two sizes", emoji: "🐟", sidesEligible: true, variants: [{id:"regular",label:"Regular",priceCents:1500},{id:"large",label:"Large",priceCents:2500}] },
  { id: "gizzard", name: "Gizzard", category: "meal", description: "Savory seasoned gizzards", emoji: "🥘", sidesEligible: true, variants: [{id:"regular",label:"Regular",priceCents:500}] },
  { id: "meal-platter", name: "Any Meal Platter", category: "meal", description: "Select snail, spare ribs, grilled chicken wings, grill fish, or gizzard at the same platter price", emoji: "🍽️", sidesEligible: true, variants: ["Snail","Spare Ribs","Grill Chicken","Grill Fish","Gizzard"].map((name)=>({id:name.toLowerCase().replace(/ /g,"-"),label:name==="Grill Chicken"?"Grilled Chicken Wings":name,priceCents:2500})) },
  { id: "fried-rice-tray", name: "Fried Rice Tray", category:"tray",description:"Fried rice for gatherings",emoji:"🍚",variants:[{id:"small",label:"Small tray",priceCents:3500},{id:"large",label:"Large tray",priceCents:7000}] },
  { id: "jolly-rice-tray", name: "Jollof Rice Tray", category:"tray",description:"Seasoned jollof rice for gatherings",emoji:"🍚",variants:[{id:"small",label:"Small tray",priceCents:3500},{id:"large",label:"Large tray",priceCents:7000}] },
  { id: "vegetable-rice-tray", name: "Vegetable Rice Tray",category:"tray",description:"Colorful vegetable rice",emoji:"🥦",variants:[{id:"small",label:"Small tray",priceCents:3500},{id:"large",label:"Large tray",priceCents:7000}] },
  { id: "meatball-tray",name:"Meat Ball Tray",category:"tray",description:"Seasoned meatballs for sharing",emoji:"🥘",variants:[{id:"tray",label:"Tray",priceCents:4000}] },
  { id: "fishball-tray",name:"Fish Ball Tray",category:"tray",description:"Savory fish balls for sharing",emoji:"🐟",variants:[{id:"tray",label:"Tray",priceCents:4500}] },
  tray("barbecue-chicken-tray", "Barbecue Chicken Tray", "Twenty pieces of barbecue chicken for sharing", 3000, "20 pieces"),
  tray("barbecue-pork-tray", "Barbecue Pork Tray", "Seasoned barbecue pork for sharing", 3000),
  tray("barbecue-spare-ribs-tray", "Barbecue Spare Ribs Tray", "Twenty pieces of barbecue spare ribs", 3000, "20 pieces"),
  tray("smoked-chicken-tray", "Smoked Chicken Tray", "Twenty pieces of smoked chicken", 3000, "20 pieces"),
  tray("smoked-ribs-tray", "Smoked Ribs Tray", "Twenty pieces of smoked ribs", 3000, "20 pieces"),
  { id: "dry-rice-fried-fish",name:"Regular Dry Rice",category:"meal",description:"Liberian dry rice served with fried fish",emoji:"🍚",variants:[{id:"regular",label:"Regular",priceCents:1000}] },
  { id: "spaghetti-meatball",name:"Spaghetti with Meat Ball",category:"meal",description:"Spaghetti topped with savory meatballs",emoji:"🍝",variants:[{id:"regular",label:"Regular",priceCents:700}] },
  ...[
    ["watermelon","Watermelon","🍉"], ["pineapple","Pineapple","🍍"],["orange","Orange","🍊"],
    ["mix-any-two","Mix Any Two","🍹"],["tropical-fusion","Tropical Fusion","🥭"]
  ].map(([id,name,emoji])=>({
    id: `juice-${id}`,name: `${name} Juice`,category:"juice" as const,
    description:"Fresh natural juice, prepared with TOTAG Kitchen branding",emoji,
    variants:[{id:"500ml",label:"500ml bottle",priceCents:500},{id:"1l",label:"1 litre bottle",priceCents:1000},{id:"gallon",label:"1 gallon",priceCents:3500}],
  }))
];
export const KITCHEN_CATALOG = products.map(product => trayPhotos.has(product.id)
  ? { ...product, imageUrl: "/images/kitchen/" + product.id + ".webp" }
  : product);

export const KITCHEN_SIDES = ["Plantain","Fries","Cuscus","Ajika","Vegetable Salad"] as const;
export const kitchenMoney = (cents:number)=>`$${(cents/100).toFixed(2)}`;
