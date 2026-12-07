import { z } from "zod";
import { merchandiseDeliveryFees } from "../shared/merchandiseCheckout";

const text = (max: number) => z.string().trim().min(1).max(max);
export const onlineMerchandiseOrder = z.object({
  customerInfo: z.object({
    firstName: text(100),
    lastName: text(100),
    phone: text(32),
    email: z.string().trim().email().max(254).optional().or(z.literal("")),
    address: text(300),
    city: text(100),
  }),
  paymentMethod: z.enum(["mtn_money", "orange_money", "cash"]),
  deliveryOption: z.enum(["pickup", "tgm_delivery"]),
  cartItems: z.array(z.object({
    id: z.number().int().positive().max(2147483647),
    quantity: z.number().int().min(1).max(100),
  })).min(1).max(50),
}).refine(order => new Set(order.cartItems.map(item => item.id)).size === order.cartItems.length, {
  message: "Combine duplicate products before checkout.",
});

type Checkout = z.infer<typeof onlineMerchandiseOrder>;
type Product = { id: number; price: string; stockQuantity: number; status: string };

export class MerchandiseCheckoutError extends Error {}

export function priceMerchandiseOrder(order: Checkout, products: Product[]) {
  const catalog = new Map(products.map(product => [product.id, product]));
  const items = order.cartItems.map(({id, quantity}) => {
    const product = catalog.get(id);
    if (!product || product.status !== "active" || product.stockQuantity < quantity) {
      throw new MerchandiseCheckoutError("One or more cart items are unavailable.");
    }
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(product.price)) {
      throw new MerchandiseCheckoutError("A product price is unavailable.");
    }
    const unitCents = Math.round(Number(product.price) * 100);
    if (unitCents <= 0) throw new MerchandiseCheckoutError("A product price is unavailable.");
    return {productId: id, quantity, unitPrice: money(unitCents), totalCents: unitCents * quantity};
  });
  const subtotal = items.reduce((sum, item) => sum + item.totalCents, 0);
  const deliveryFee = merchandiseDeliveryFees[order.deliveryOption];
  if (subtotal + deliveryFee > 9_999_999_999) throw new MerchandiseCheckoutError("Order total exceeds the checkout limit.");
  return { items, subtotal: money(subtotal), deliveryFee: money(deliveryFee), total: money(subtotal + deliveryFee) };
}

export function money(cents: number) {
  return (cents / 100).toFixed(2);
}
