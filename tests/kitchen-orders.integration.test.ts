import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import { createHmac } from "node:crypto";
import { storage } from "../server/storage";
import kitchenRoutes, { kitchenSoxaraTestWebhook } from "../server/kitchenRoutes";
import { pool } from "../server/db";
import { EmailService } from "../server/emailService";
import { createDriverInvite, driverDetails, redeemDriverInvite, resendDriverInvite } from "../server/kitchenDriverInvites";

test("TOTAG Kitchen PostgreSQL public order/quote/tracking security smoke", async () => {
  assert.ok(process.env.DATABASE_URL, "A disposable test PostgreSQL database is required");
  const app=express();
  app.post("/api/kitchen/soxara-test", express.raw({ type:"application/json" }), kitchenSoxaraTestWebhook);
  app.use(express.json());
  app.use("/api/kitchen", kitchenRoutes);
  const server=app.listen(0,"127.0.0.1");
  await new Promise<void>(resolve=>server.once("listening",resolve));
  const info=server.address();
  assert.ok(info && typeof info!=="string");
  const base="http://127.0.0.1:"+info.port+"/api/kitchen";
  async function request(url:string, init?:RequestInit){
    const res=await fetch(base+url,{...init,headers:{"Content-Type":"application/json",...init?.headers}});
    const body:any=await res.json();
    return {status:res.status,body};
  }
  try{
    const catalog=await request("/catalog");
    assert.equal(catalog.status,200);
    assert.equal(catalog.body.products.find((p:any)=>p.id==="fried-rice-tray").variants[0].priceCents,3500);
    assert.equal(catalog.body.payments.mtn,false);
    const order=await request("/orders",{method:"POST",body:JSON.stringify({
      customerName:"Test Buyer",phone:"231777000000",fulfillment:"pickup",
      items:[{productId:"fried-rice-tray",variantId:"small",quantity:2}]
    })});
    assert.equal(order.status,201,JSON.stringify(order.body));
    assert.equal(order.body.order.subtotalCents,7000);
    assert.equal(order.body.order.totalCents,7000);
    assert.equal(order.body.order.status,"awaiting_payment");
    assert.match(order.body.trackingToken,/^[a-f0-9]{64}$/);
    const id=order.body.id, token=order.body.trackingToken;
    const valid=await request("/orders/"+id+"/track?token="+token);
    assert.equal(valid.status,200);
    assert.equal(valid.body.order.totalCents,7000);
    const wrong=await request("/orders/"+id+"/track?token="+"0".repeat(64));
    assert.equal(wrong.status,404);
    const unpaid=await request("/orders/"+id+"/pay",{method:"POST",body:JSON.stringify({token,method:"mtn"})});
    assert.equal(unpaid.status,503);
    const still=await request("/orders/"+id+"/track?token="+token);
    assert.equal(still.body.order.paymentStatus,"unpaid");
    const anonymous=await request("/staff/orders");
    assert.ok([401,503].includes(anonymous.status));
    const anonymousRoster=await request("/staff/team/shifts");
    assert.ok([401,503].includes(anonymousRoster.status),"Kitchen staff rosters require a staff session");
    const anonymousInventory=await request("/staff/inventory/overview");
    assert.ok([401,503].includes(anonymousInventory.status),"Kitchen inventory requires a staff session");
    const delivery=await request("/orders",{method:"POST",body:JSON.stringify({
      customerName:"Test Delivery",phone:"231777000001",address:"Test Street, Paynesville",
      fulfillment:"delivery",items:[{productId:"grill-chicken",variantId:"regular",quantity:1,
        sides:["Plantain","Cuscus","Vegetable Salad"]}]
    })});
    assert.equal(delivery.status,201);
    assert.equal(delivery.body.order.status,"awaiting_quote");
    assert.equal(delivery.body.order.totalCents,null);
    // Pending delivery quotes must not be charged, even with a valid customer token.
    const prematurePayment=await request("/orders/"+delivery.body.id+"/pay",{method:"POST",body:JSON.stringify({
      token:delivery.body.trackingToken,method:"mtn"
    })});
    assert.equal(prematurePayment.status,409,"Payment is blocked until a manager confirms the delivery fee");
    // Future PWA customers and riders must never access internal order queues without staff authorization.
    const privateOrder=await request("/orders/"+delivery.body.id+"/track");
    assert.equal(privateOrder.status,404,"Public tracking requires the secret customer token");
    for(const [action,method,body] of [
      ["quote","PATCH",{deliveryFeeCents:0}],
      ["status","PATCH",{status:"ready"}],
      ["driver","PATCH",{name:"Unauthorised Rider",phone:"231777000004"}],
      ["reconcile","POST",{}]
    ] as const){
      const route=action==="reconcile"?"/staff/orders/"+delivery.body.id+"/reconcile":"/staff/orders/"+delivery.body.id+"/"+action;
      const response=await request(route,{method,body:JSON.stringify(body)});
      assert.equal(response.status,401,action+" must reject unauthenticated access");
    }
    const juice=await request("/orders",{method:"POST",body:JSON.stringify({
      customerName:"Test Juice",phone:"231777000002",fulfillment:"pickup",
      items:[{productId:"juice-watermelon",variantId:"500ml",quantity:1}]
    })});
    assert.equal(juice.status,201);
    assert.equal(juice.body.order.status,"awaiting_payment");
    assert.equal(juice.body.order.subtotalCents,500);
    assert.equal(juice.body.order.totalCents,500,"Published 500ml juice is US$5.00 and requires no quote for pickup");
    const forged=await request("/orders",{method:"POST",body:JSON.stringify({
      customerName:"Malicious Tester",phone:"231777000003",fulfillment:"pickup",
      items:[{productId:"snail",variantId:"regular",quantity:1,unitPriceCents:1}]
    })});
    assert.equal(forged.status,201);
    assert.equal(forged.body.order.totalCents,1500,"Server must ignore client-supplied prices");
    // Use synthetic accounts while exercising the real staff JWT and role gates.
    const jwtSecret = process.env.JWT_SECRET!;
    const originalLookup = storage.getCateringStaffById;
    storage.getCateringStaffById = async staffId => ({
      id:staffId, isActive:true, role:staffId===1?"account_manager":staffId===3?"kitchen_finance":"head_chef",
    }) as Awaited<ReturnType<typeof originalLookup>>;
    process.env.KITCHEN_MANUAL_MTN_NUMBER="231770000001";
    process.env.KITCHEN_MANUAL_MTN_NAME="Synthetic Kitchen merchant";
    process.env.KITCHEN_MANUAL_ORANGE_NUMBER="231880000001";
    process.env.KITCHEN_MANUAL_ORANGE_NAME="Synthetic Orange merchant";
    const staff = (staffId:number) => ({Authorization:"Bearer "+jwt.sign({type:"catering_staff",staffId},jwtSecret)});
    const post = (body:unknown, headers?:Record<string,string>) => ({method:"POST",body:JSON.stringify(body),headers});
    try {
      const receipt = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRfkAAAAASUVORK5CYII=";
      const menuInput = {
        name:"Test Catering Tray",description:"Created by a Kitchen manager",category:"tray",
        sidesEligible:false,published:false,revision:0,variants:[{id:"tray",label:"Tray",priceCents:2100}],
        photo:{type:"image/png",data:receipt},
      };
      assert.equal((await request("/staff/menu",post(menuInput))).status,401);
      assert.equal((await request("/staff/menu",post(menuInput,staff(2)))).status,403);
      const menuDraft = await request("/staff/menu",post(menuInput,staff(1)));
      assert.equal(menuDraft.status,201);
      const draftId = menuDraft.body.item.id;
      const menuItemPath = "/staff/menu/"+draftId;
      assert.equal((await request("/catalog")).body.products.some((p:any)=>p.id===draftId),false);
      assert.equal((await request("/catalog/photos/"+draftId)).status,404);
      const updateMenu = (body:unknown) => request(menuItemPath,{...post(body,staff(1)),method:"PUT"});
      const published = await updateMenu({...menuInput,published:true,revision:1,photo:undefined});
      assert.equal(published.status,200);
      assert.equal((await updateMenu({...menuInput,revision:1})).status,409);
      const uploadedPhoto = await fetch(base+"/catalog/photos/"+draftId);
      assert.equal(uploadedPhoto.headers.get("content-type"),"image/png");
      assert.deepEqual(Buffer.from(await uploadedPhoto.arrayBuffer()),Buffer.from(receipt,"base64"));
      const placed = (price:number) => request("/orders",post({
        customerName:"Menu Buyer",phone:"231777000099",fulfillment:"pickup",
        items:[{productId:draftId,variantId:"tray",quantity:1,expectedUnitPriceCents:price}],
      }));
      assert.equal((await placed(2000)).status,409);
      assert.equal((await placed(2100)).body.order.totalCents,2100);
      assert.equal((await updateMenu({...menuInput,revision:2,photo:undefined})).status,200);
      assert.equal((await placed(2100)).status,400);
      const start = (orderId:string, trackingToken:string) =>
        request("/orders/"+orderId+"/manual-payment",post({token:trackingToken,method:"mtn_manual"}));
      const submit = (orderId:string, trackingToken:string, ref:string, file=receipt) =>
        request("/orders/"+orderId+"/manual-payment/receipt",post({
          token:trackingToken, reference:ref, sender:"231777000008", type:"image/png", receipt:file,
        }));
      const review = (orderId:string) => "/staff/orders/"+orderId+"/manual-payment";
      const confirmPayment = (orderId:string, amountMinor:number, staffId:number, sender="231777000008") =>
        request(review(orderId)+"/confirm",post({
          reference:"DEMO-TRANSFER-01",amountMinor,currency:"USD",merchantNumber:"231770000001",sender,
        },staff(staffId)));
      assert.equal((await start(delivery.body.id,delivery.body.trackingToken)).status,409);
      assert.equal((await start(id,"0".repeat(64))).status,404);
      assert.equal((await start(id,token)).status,201);
      assert.equal((await start(id,token)).status,409);
      assert.equal((await submit(id,token,"DEMO-TRANSFER-01","AAAA")).status,400);
      assert.equal((await submit(id,token,"demo-transfer-01")).status,201);
      const pending=await request("/orders/"+id+"/track?token="+token);
      assert.equal(pending.body.order.manualPayment.submitted,true);
      assert.equal(pending.body.order.paymentStatus,"pending");
      assert.equal((await request(review(id),{headers:staff(2)})).status,403);
      assert.equal((await request("/staff/manual-payments",{headers:staff(2)})).status,403);
      const queue = await request("/staff/manual-payments",{headers:staff(3)});
      assert.equal(queue.status,200);
      assert.deepEqual(queue.body.payments.map((payment:{id:string})=>payment.id),[id]);
      assert.equal((await request("/staff/orders",{headers:staff(3)})).status,403);
      assert.equal((await request("/staff/team/shifts",{headers:staff(3)})).status,403);
      assert.equal((await request("/staff/orders/"+id+"/quote",{method:"PATCH",body:"{}",headers:staff(3)})).status,403);
      assert.equal((await request(review(id),{headers:staff(3)})).status,200);

      assert.equal((await confirmPayment(id,7000,2)).status,403);
      assert.equal((await request("/staff/orders/"+id+"/status",{
        method:"PATCH",body:JSON.stringify({status:"accepted"}),headers:staff(1),
      })).status,409);
      assert.equal((await confirmPayment(id,6999,1)).status,409);
      assert.equal((await confirmPayment(id,7000,1,"231777000009")).status,409);

      const orangeId=forged.body.id;
      assert.equal((await request("/orders/"+orangeId+"/manual-payment",post({
        token:forged.body.trackingToken,method:"orange_manual",
      }))).status,201);
      const orange=await request("/orders/"+orangeId+"/track?token="+forged.body.trackingToken);
      assert.equal(orange.body.order.manualPayment.merchant_number,"231880000001");
      assert.equal(orange.body.order.paymentCurrency,"USD");
      assert.equal(orange.body.order.paymentAmountMinor,1500);
      const secondId=juice.body.id;
      assert.equal((await start(secondId,juice.body.trackingToken)).status,201);
      assert.equal((await submit(secondId,juice.body.trackingToken,"DEMO-TRANSFER-01")).status,201);
      const results = await Promise.all([confirmPayment(id,7000,3),confirmPayment(secondId,500,3)]);
      assert.deepEqual(results.map(result=>result.status).sort(),[200,409]);
      const winner=results[0].status===200?id:secondId;
      const loser=winner===id?secondId:id;
      assert.equal((await pool.query("SELECT payment_status FROM kitchen_orders WHERE id=$1",[loser])).rows[0].payment_status,"pending");
      assert.equal((await pool.query("SELECT count(*)::int AS count FROM kitchen_order_events WHERE order_id=$1 AND status='paid' AND staff_id=3",[winner])).rows[0].count,1);
      assert.equal((await confirmPayment(winner,winner===id?7000:500,1)).status,409);
      assert.equal((await request("/staff/orders/"+winner+"/status",{
        method:"PATCH",body:JSON.stringify({status:"accepted"}),headers:staff(1),
      })).status,200);
      const attachment = await fetch(base+review(winner)+"/receipt",{headers:staff(3)});
      assert.equal(attachment.status,200);
      assert.match(attachment.headers.get("content-disposition") ?? "",/^attachment/);
      assert.equal(Buffer.from(await attachment.arrayBuffer()).toString("base64"),receipt);
    } finally {
      delete process.env.KITCHEN_MANUAL_MTN_NUMBER;
      delete process.env.KITCHEN_MANUAL_MTN_NAME;
      delete process.env.KITCHEN_MANUAL_ORANGE_NUMBER;
      delete process.env.KITCHEN_MANUAL_ORANGE_NAME;
      storage.getCateringStaffById = originalLookup;
    }
    const sandboxOrder = await request("/orders", {
      method:"POST", body:JSON.stringify({
        customerName:"Sandbox Buyer",phone:"231777000000",fulfillment:"pickup",
        items:[{productId:"fried-rice-tray",variantId:"small",quantity:1}],
      }),
    });
    assert.equal(sandboxOrder.status,201);
    const sandboxId = sandboxOrder.body.id;
    const signingSecret = "synthetic-kitchen-webhook-signing-secret";
    process.env.APP_ENV = "codex-staging";
    process.env.KITCHEN_SOXARA_SANDBOX_ENABLED = "true";
    process.env.SOXARA_TEST_API_KEY = "sxm_test_synthetic";
    process.env.SOXARA_TEST_WEBHOOK_SECRET = signingSecret;
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (input, init) => {
        if (String(input) !== "https://api.soxara.com/v1/api/payment-links") return originalFetch(input,init);
        assert.equal(new Headers(init?.headers).get("X-Idempotency-Key"), sandboxId);
        assert.equal(JSON.parse(String(init?.body)).amount,3500);
        return Response.json({success:true,data:{id:"sandbox-link-" + sandboxId,link_code:"PL-TEST",amount:3500,currency:"USD"}});
      };
      const checkout = await request("/orders/" + sandboxId + "/pay", {
        method:"POST", body:JSON.stringify({token:sandboxOrder.body.trackingToken,method:"soxara_sandbox"}),
      });
      assert.equal(checkout.status,200,JSON.stringify(checkout.body));
      const deliver = (amount:number, status:"completed"|"failed"="completed") => {
        const event = {type:"payment."+status,data:{payment:{
          id:"sandbox-payment-" + sandboxId,payment_link_id:"sandbox-link-" + sandboxId,
          amount,currency:"USD",environment:"test",status,
        }}};
        const body = JSON.stringify(event);
        const time = Math.floor(Date.now()/1000);
        const signature = createHmac("sha256",signingSecret).update(time + "." + body).digest("hex");
        return originalFetch(base + "/soxara-test", {method:"POST",body,headers:{
          "Content-Type":"application/json","Soxara-Signature":"t=" + time + ",v1=" + signature,
          "Soxara-Event":event.type,"Soxara-Delivery":"kitchen-test",
        }});
      };
      assert.equal((await deliver(3499,"failed")).status,409);
      assert.equal((await deliver(3500,"failed")).status,200);
      assert.equal((await deliver(3500,"failed")).status,200);
      const failed = await request("/orders/" + sandboxId + "/track?token=" + sandboxOrder.body.trackingToken);
      assert.equal(failed.body.order.paymentStatus,"failed");
      assert.equal(failed.body.order.status,"awaiting_payment");
      const reopened = await request("/orders/" + sandboxId + "/pay", {
        method:"POST", body:JSON.stringify({token:sandboxOrder.body.trackingToken,method:"soxara_sandbox"}),
      });
      assert.equal(reopened.status,200);
      assert.equal(reopened.body.checkoutUrl,checkout.body.checkoutUrl);
      assert.equal((await deliver(3499)).status,409);
      for (const response of await Promise.all([deliver(3500),deliver(3500)])) {
        assert.equal(response.status,200);
      }
      assert.equal((await deliver(3500,"failed")).status,200);
      const tracked = await request("/orders/" + sandboxId + "/track?token=" + sandboxOrder.body.trackingToken);
      assert.equal(tracked.body.order.status,"paid");
      assert.equal(tracked.body.order.events.filter((event:{status:string})=>event.status==="paid").length,1);
    } finally {
      globalThis.fetch = originalFetch;
      for (const key of ["APP_ENV","KITCHEN_SOXARA_SANDBOX_ENABLED","SOXARA_TEST_API_KEY","SOXARA_TEST_WEBHOOK_SECRET"]) delete process.env[key];
    }
    await pool.query(`CREATE TABLE IF NOT EXISTS public.catering_staff (
      id serial PRIMARY KEY, username text NOT NULL UNIQUE, password text NOT NULL,
      email text NOT NULL, first_name text NOT NULL, last_name text NOT NULL, phone text,
      role text NOT NULL, is_active boolean NOT NULL DEFAULT true,
      created_at timestamp NOT NULL DEFAULT now())`);
    const originalEmail = EmailService.sendEmail;
    const fetchBeforeDriverInvite = globalThis.fetch;
    const twilioKeys = ["TWILIO_ACCOUNT_SID", "TWILIO_API_KEY_SID", "TWILIO_API_KEY_SECRET", "TWILIO_MESSAGING_SERVICE_SID"];
    const messagingKeys = [...twilioKeys, "TEXTBEE_API_KEY", "TEXTBEE_DEVICE_ID"];
    const originalMessaging = messagingKeys.map(key => process.env[key]);
    const activationLinks: string[] = [];
    let smsBody: URLSearchParams | undefined;
    let textbeeRequests = 0;
    let textbeeAccepts = true;
    try {
      EmailService.sendEmail = async options => {
        const url = options.text?.match(/https:\/\/totaggroup\.com\/catering\/kitchen\/driver\/activate#invite=[\w-]+/);
        assert.ok(url);
        activationLinks.push(url[0]);
        return true;
      };
      for (const key of twilioKeys) process.env[key] = "test-only";
      delete process.env.TEXTBEE_API_KEY;
      delete process.env.TEXTBEE_DEVICE_ID;
      globalThis.fetch = async (url, options) => {
        if (typeof url === "string" && url.startsWith("https://api.twilio.com/")) {
          assert.ok(options?.body instanceof URLSearchParams);
          smsBody = options.body;
          return new Response(null, { status: 201 });
        }
        if (url === "https://api.textbee.dev/api/v1/gateway/send-sms") {
          textbeeRequests++;
          assert.equal(new Headers(options?.headers).get("x-api-key"), "textbee-test-key");
          assert.equal(typeof options?.body, "string");
          const payload = JSON.parse(options?.body as string);
          assert.equal(payload.deviceId, "a".repeat(24));
          assert.deepEqual(payload.recipients, ["+231777000000"]);
          assert.match(payload.message, /https:\/\/totaggroup\.com\/catering\/kitchen\/driver\/activate#invite=[\w-]+$/);
          return Response.json({ data: { success: textbeeAccepts, smsBatchId: "test-batch" } });
        }
        return fetchBeforeDriverInvite(url, options);
      };
      const details = driverDetails.parse({
        username: "invite-driver-" + crypto.randomUUID(),
        firstName: "Test", lastName: "Driver", email: "driver@example.invalid", phone: "0777 000 000",
      });
      const created = await createDriverInvite(details);
      assert.ok(created);
      assert.deepEqual(created.invite, { email: "submitted", sms: "submitted" });
      assert.equal(smsBody?.get("To"), "+231777000000");
      assert.ok(smsBody?.get("Body")?.includes(activationLinks[0]));
      assert.equal((await storage.getCateringStaffById(created.staff.id))?.isActive, false);
      assert.equal(await createDriverInvite(details), null);
      assert.equal(await resendDriverInvite(created.staff.id), null);
      const tokenFromLink = (link: string) => new URLSearchParams(new URL(link).hash.slice(1)).get("invite")!;
      const password = "test-password-only";
      await pool.query("UPDATE kitchen_driver_invites SET issued_at = NOW() - interval '49 hours', expires_at = NOW() - interval '1 hour' WHERE staff_id=$1", [created.staff.id]);
      assert.equal(await redeemDriverInvite({ token: tokenFromLink(activationLinks[0]), password }), null);
      assert.deepEqual(await resendDriverInvite(created.staff.id), { email: "submitted", sms: "submitted" });
      assert.equal(await redeemDriverInvite({ token: tokenFromLink(activationLinks[0]), password }), null);
      const token = tokenFromLink(activationLinks[1]);
      const attempts = await Promise.all([redeemDriverInvite({ token, password }), redeemDriverInvite({ token, password })]);
      assert.equal(attempts.filter(Boolean).length, 1);
      assert.equal(attempts.find(Boolean)?.id, created.staff.id);
      assert.equal(await resendDriverInvite(created.staff.id), null);
      const smsOnly = await createDriverInvite(driverDetails.parse({ ...details, username: details.username + "-sms", email: "" }));
      assert.deepEqual(smsOnly?.invite, { email: "not_provided", sms: "submitted" });
      const smsToken = smsBody?.get("Body")?.match(/#invite=([\w-]+)$/)?.[1];
      assert.ok(smsToken);
      assert.equal((await redeemDriverInvite({ token: smsToken, password }))?.id, smsOnly?.staff.id);
      process.env.TEXTBEE_API_KEY = "textbee-test-key";
      process.env.TEXTBEE_DEVICE_ID = "a".repeat(24);
      const textbee = await createDriverInvite({ ...details, username: details.username + "-textbee", email: "" });
      assert.deepEqual(textbee?.invite, { email: "not_provided", sms: "submitted" });
      textbeeAccepts = false;
      const declined = await createDriverInvite({ ...details, username: details.username + "-declined", email: "" });
      assert.equal(declined?.invite.sms, "failed");
      assert.equal(textbeeRequests, 2);
    } finally {
      EmailService.sendEmail = originalEmail;
      globalThis.fetch = fetchBeforeDriverInvite;
      for (const [index, key] of messagingKeys.entries()) {
        const value = originalMessaging[index];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }

    const { rows: driverRows } = await pool.query(`
      INSERT INTO catering_staff(username,password,email,first_name,last_name,role)
      SELECT 'test-driver-' || g,'unused','driver@example.invalid','Synthetic','Driver','delivery_driver'
      FROM generate_series(1,2) g
      ON CONFLICT (username) DO UPDATE SET role=EXCLUDED.role
      RETURNING id
    `);
    const [driver, otherDriver] = driverRows;
    const driverDelivery = await request("/orders",post({
      customerName:"Synthetic delivery",phone:"231777000000",fulfillment:"delivery",
      address:"Synthetic staging landmark",
      items:[{productId:"fried-rice-tray",variantId:"small",quantity:1}],
    }));
    assert.equal(driverDelivery.status,201);
    const deliveryId = driverDelivery.body.id;
    // Seed a confirmed payment and let the dispatcher assign while the kitchen prepares the order.
    await pool.query("UPDATE kitchen_orders SET status='preparing',payment_status='paid' WHERE id=$1",[deliveryId]);
    storage.getCateringStaffById = async staffId => ({
      id:staffId,isActive:true,role:staffId===999999?"account_manager":staffId===999998?"kitchen_dispatcher":"delivery_driver",
    }) as Awaited<ReturnType<typeof originalLookup>>;
    const patch = (staffId:number,body:unknown) => ({...post(body,staff(staffId)),method:"PATCH"});
    try {
      const assignment = "/staff/orders/"+deliveryId+"/driver";
      const advance = "/driver/orders/"+deliveryId+"/status";
      assert.equal((await request(assignment,patch(driver.id,{driverId:driver.id}))).status,403);
      const dispatcher = 999998;
      const queue = await request("/staff/dispatch-orders",{headers:staff(dispatcher)});
      assert.equal(queue.status,200);
      assert.ok(queue.body.orders.some((order:{id:string})=>order.id===deliveryId));
      assert.ok(queue.body.orders.every((order:{fulfillment:string;payment_status:string})=>
        order.fulfillment==="delivery" && order.payment_status==="paid"));
      assert.equal((await request("/staff/dispatch-orders",{headers:staff(driver.id)})).status,403);
      assert.equal((await request("/staff/orders",{headers:staff(dispatcher)})).status,403);
      assert.equal((await request("/driver/orders",{headers:staff(dispatcher)})).status,403);
      assert.equal((await request("/staff/orders/"+deliveryId+"/status",patch(dispatcher,{status:"dispatched"}))).status,403);
      assert.equal((await request(assignment,patch(dispatcher,{driverId:driver.id}))).status,200);
      assert.equal((await request("/staff/orders",{headers:staff(driver.id)})).status,403);
      assert.equal((await request("/staff/team/shifts",{headers:staff(driver.id)})).status,403);
      const mine = await request("/driver/orders",{headers:staff(driver.id)});
      assert.deepEqual(mine.body.orders.map((order:{id:string})=>order.id),[deliveryId]);
      assert.equal(mine.body.orders[0].status,"preparing");
      assert.equal(mine.body.orders[0].phone,null);
      const theirs = await request("/driver/orders",{headers:staff(otherDriver.id)});
      assert.deepEqual(theirs.body.orders,[]);
      assert.equal((await request(advance,patch(otherDriver.id,{status:"dispatched"}))).status,404);
      assert.equal((await request(advance,patch(driver.id,{status:"delivered"}))).status,404);
      assert.equal((await request(advance,patch(driver.id,{status:"dispatched"}))).status,404);
      assert.equal((await request("/staff/orders/"+deliveryId+"/status",patch(999999,{status:"ready"}))).status,200);
      assert.equal((await request(advance,patch(driver.id,{status:"dispatched"}))).status,200);
      assert.equal((await request(advance,patch(driver.id,{status:"delivered"}))).status,200);
      const completed = await request("/driver/orders",{headers:staff(driver.id)});
      assert.equal(completed.body.orders.find((order:{id:string})=>order.id===deliveryId).status,"delivered");
      const trackedDelivery=await request("/orders/"+deliveryId+"/track?token="+driverDelivery.body.trackingToken);
      assert.equal(trackedDelivery.body.order.status,"delivered");
    } finally {
      storage.getCateringStaffById = originalLookup;
    }
    storage.getCateringStaffById = async staffId => ({
      id:staffId,isActive:true,role:"kitchen_sales",
    }) as Awaited<ReturnType<typeof originalLookup>>;
    try {
      const salesHeaders=staff(4);
      const quotes=await request("/staff/sales-quotes",{headers:salesHeaders});
      assert.equal(quotes.status,200);
      assert.ok(quotes.body.orders.some((order:{id:string})=>order.id===delivery.body.id));
      assert.ok(quotes.body.orders.every((order:{status:string})=>["awaiting_quote","awaiting_payment"].includes(order.status)));
      for(const path of ["/staff/orders","/staff/manual-payments","/staff/drivers","/staff/inventory/overview","/staff/team/shifts"]){
        assert.equal((await request(path,{headers:salesHeaders})).status,403);
      }
      const quote=await request("/staff/orders/"+delivery.body.id+"/quote",{
        method:"PATCH",headers:salesHeaders,body:JSON.stringify({deliveryFeeCents:250}),
      });
      assert.equal(quote.status,200);
      assert.deepEqual(quote.body,{success:true});
      const quoted=await request("/orders/"+delivery.body.id+"/track?token="+delivery.body.trackingToken);
      assert.equal(quoted.body.order.status,"awaiting_payment");
      assert.equal(quoted.body.order.paymentStatus,"unpaid");
    } finally {
      storage.getCateringStaffById = originalLookup;
    }
    const invalidSides=await request("/orders",{method:"POST",body:JSON.stringify({
      customerName:"Invalid Sides",phone:"231777000004",fulfillment:"pickup",
      items:[{productId:"snail",variantId:"regular",quantity:1,sides:["Fries","Plantain","Vegetable Salad"]}]
    })});
    assert.equal(invalidSides.status,400);
  } finally {
    await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
    await pool.end();
  }
});
