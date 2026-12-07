import assert from "node:assert/strict";
import test from "node:test";
import { onlineMerchandiseOrder, priceMerchandiseOrder } from "../server/merchandiseCheckout";

const input = {
  customerInfo: {firstName:"Demo", lastName:"Buyer", phone:"231770000001", address:"Test street", city:"Monrovia"},
  cartItems:[{id:1, quantity:3}],
  paymentMethod:"mtn_money",
  deliveryOption:"tgm_delivery",
};
const catalog = [{id:1, price:"10.07", stockQuantity:3, status:"active"}];

test("checkout prices from catalog and delivery rules, ignoring submitted amounts and wholesale claims", () => {
  const order = onlineMerchandiseOrder.parse({
    ...input, total:"0.01", subtotal:"0.01", deliveryFee:"0.00", paymentStatus:"paid",
    customerInfo:{...input.customerInfo,isWholesalePartner:true},
    cartItems:[{...input.cartItems[0],price:"0.01"}],
  });
  assert.equal("paymentStatus" in order,false);
  assert.equal("isWholesalePartner" in order.customerInfo,false);
  assert.deepEqual(priceMerchandiseOrder(order,catalog),{
    items:[{productId:1,quantity:3,unitPrice:"10.07",totalCents:3021}],
    subtotal:"30.21",deliveryFee:"2.50",total:"32.71",
  });
  assert.equal(priceMerchandiseOrder({...order,deliveryOption:"pickup"},catalog).total,"30.21");
});

test("checkout rejects unavailable products, invalid amounts and duplicate cart lines", () => {
  const order = onlineMerchandiseOrder.parse(input);
  assert.throws(()=>priceMerchandiseOrder(order,[]),/unavailable/);
  assert.throws(()=>priceMerchandiseOrder(order,[{...catalog[0],stockQuantity:2}]),/unavailable/);
  assert.throws(()=>priceMerchandiseOrder(order,[{...catalog[0],status:"inactive"}]),/unavailable/);
  assert.throws(()=>priceMerchandiseOrder(order,[{...catalog[0],price:"0.00"}]),/price/);
  assert.equal(onlineMerchandiseOrder.safeParse({...input,cartItems:[...input.cartItems,...input.cartItems]}).success,false);
  assert.equal(onlineMerchandiseOrder.safeParse({...input,deliveryOption:"unsupported"}).success,false);
});
