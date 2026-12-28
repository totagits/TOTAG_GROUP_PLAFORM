import {seedPrintShop} from "./printshop.mjs";
import { provision, isServiceDirector } from "./release.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import express from "express";
import { mountServices, settleService } from "./orders.mjs";
import { readLiveSoxaraNotification } from "../soxaraPayments.ts";
import { course } from "./catalog.mjs";

// Use a disposable Postgres database in CI. Local fallback translates only bind syntax and row locks.
async function database(t) {
  const schema = readFileSync("server/services/schema.sql", "utf8");
  if (process.env.SERVICE_TEST_DB) {
    const { default: pg } = await import("pg");
    const ns = "test_" + randomUUID().replaceAll("-", "");
    const pool = new pg.Pool({
      options: "-c search_path=" + ns,
      connectionString: process.env.SERVICE_TEST_DB,
      max: 1,
    });
    await pool.query("CREATE SCHEMA " + ns);
    t.after(async () => {
      await pool.query("DROP SCHEMA " + ns + " CASCADE");
      await pool.end();
    });
    await provision(pool);
    await provision(pool);
    return pool;
  }
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  t.after(() => db.close());
  const local = {
    connect() {
      return this;
    },
    release() {},
    async query(sql, args = []) {
      if(sql.startsWith("LOCK TABLE service_video"))return {rows:[]};
      const params = [];
      const st = db.prepare(
        sql.replace(" FOR UPDATE", "").replace(/\$(\d+)/g, (_, n) => {
          params.push(args[n - 1]);
          return "?";
        }),
      );
      try {
        return { rows: st.all(...params) };
      } catch (e) {
        if (e.message.includes("UNIQUE")) e.code = "23505";
        throw e;
      }
    },
  };
  await seedPrintShop(local);
  return local;
}
test("customer, staff, checkout, settlement, coursework, documents and appointments", async (t) => {
  process.env.SERVICE_PORTAL = "on";
  const wallets = { "it-services": "wallet", catering: "other-wallet" };
  const pool = await database(t),
    app = express();
  // This fake is only attached to this test process, never to the production router.
  const guard = (r, res, next) => {
    res.locals.operationsStaffRole = "service_" + r.get("role");
    res.locals.operationsStaffId = "fixture";
    next();
  };
  const checkout = async (_, q) => {
    assert.equal(q.currency, "USD");
    assert.equal(q.subsidiary, "it-services");
    if (q.amount === 1000 || q.amount === 2500 || q.amount === 4000)
      return {
        id: "link" + q.amount,
        code: "PL-" + q.amount,
        ownerId: "owner",
      };
    assert.equal(q.amount, 3000);
    return { id: "link1", code: "PL-abc", ownerId: "owner" };
  };
  mountServices(app, pool, guard, () => false, {
    courses: { basics: course("basics"), practical: course("practical") },
    checkout,
    config: () => ({ wallets }),
  });
  const srv = app.listen(0, "127.0.0.1");
  t.after(() => srv.close());
  await new Promise((resolve, reject) => {
    srv.once("listening", resolve);
    srv.once("error", reject);
  });
  const root = "http://127.0.0.1:" + srv.address().port;
  for (let path of ["digital", "training", "diaspora", "admin", "account"])
    assert.equal((await fetch(root + "/services/" + path)).status, 200);
  const html = await (await fetch(root + "/services/training")).text();
  const catalog = JSON.parse(Buffer.from(html.match(/data-offers="([^"]+)"/)[1],"base64").toString());
  assert.equal(catalog.offers.length,10);
  assert.deepEqual(catalog, await (await fetch(root+"/services/requests/catalog")).json());
  assert.equal((await fetch(root+"/services/requests/orders")).status,401);
  let cookie = "";
  async function req(path, body, code = 200, role) {
    const file = Buffer.isBuffer(body);
    const response = await fetch(
      root + "/api/service-desk" + (role ? "/staff" : "") + path,
      {
        headers: {
          cookie,
          "X-Service-Request": "1",
          "X-File-Name": "Brief.pdf",
          role: role || "",
          "Content-Type": file
            ? "application/octet-stream"
            : "application/json",
        },
        method: body ? "POST" : "GET",
        body: file ? body : JSON.stringify(body),
      },
    );
    const text = await response.text();
    assert.equal(response.status, code, path + " " + text.slice(0, 140));
    if (response.headers.get("set-cookie"))
      cookie = response.headers.get("set-cookie").split(";")[0];
    return response.headers.get("content-type")?.includes("json")
      ? JSON.parse(text)
      : text;
  }
  const acc = {
    name: "Demo User",
    mode: "register",
    email: "demo@example.invalid",
    password: "example-only-12345",
  };
  await req("/orders", undefined, 401);
  await req("/auth", acc);
  assert.equal((await req("/orders")).readiness,undefined);
  const desk = (await req("/orders",undefined,200,"director")).readiness;
  assert.deepEqual(desk.map(s=>s.area).sort(),["diaspora","digital","training"]);
  assert.ok(desk.every(s=>s.connected));
  assert.equal(desk.find(s=>s.area==="training").lessons,7);
  assert.deepEqual((await req("/orders",undefined,200,"digital")).readiness,
    [{area:"digital",connected:true,lessons:null}]);
  const u =
    "/orders/" + (await req("/orders", { sku: "practical", cents: 1 })).id;
  await req("/orders", { sku: "practical" }, 409);
  await req(u + "/record.pdf",undefined,403);
  await req(u + "/lesson?paid=true", undefined, 403);
  await req(u + "/action", { action: "approve" }, 409);
  assert.equal(
    (await req(u + "/pay", {})).url,
    "https://checkout.soxara.com/PL-abc",
  );
  await req(u + "/lesson", undefined, 403);
  const sample = {
    type: "payment.completed",
    data: {
      payment: {
        id: "p1",
        payment_link_id: "link1",
        amount: 3000,
        currency: "USD",
        status: "completed",
        environment: "live",
      },
      link: { id: "link1", sub_merchant_id: "wallet" },
    },
  };
  const raw = Buffer.from(JSON.stringify(sample)),
    time = 1700000000;
  const sig =
    "t=" +
    time +
    ",v1=" +
    createHmac("sha256", "sample")
      .update(time + ".")
      .update(raw)
      .digest("hex");
  assert.throws(() => readLiveSoxaraNotification(raw, "", "sample", time));
  assert.throws(() =>
    readLiveSoxaraNotification(raw, sig, "sample", time + 400),
  );
  const paid = readLiveSoxaraNotification(raw, sig, "sample", time);
  const settle = (change) =>
    settleService(pool, { ...paid, payment: { ...paid.payment, ...change } });
  for (const patch of [
    { amount: 1 },
    { currency: "LRD" },
    { environment: "test" },
  ])
    assert.equal(await settle(patch), 409);
  assert.equal(
    await settleService(pool, { ...paid, walletId: "another" }),
    409,
  );
  assert.equal(await settle({ payment_link_id: "other" }), null);
  assert.equal(await settle({ status: "failed" }), 204);
  await req(u + "/lesson", undefined, 403);
  assert.equal(await settle({}), 204);
  assert.equal(await settle({}), 204);
  assert.equal(await settle({ id: "other" }), 409);
  await settle({ status: "failed" });
  await req(u + "/action", { action: "suspend" }, 404, "digital");
  await req(u + "/action", { action: "suspend" }, 200, "training");
  await req(u + "/lesson", undefined, 403);
  await req(u + "/action", { action: "restore" }, 200, "training");
  await req(u + "/lesson?step=2", undefined, 403);
  assert.equal(
    (await req(u + "/answer", { step: 0, choice: 0 })).correct,
    false,
  );
  for (let [step, item] of course("practical").entries()) {
    const cur = await req(u + "/lesson");
    assert.equal(cur.step, step);
    assert.equal(cur.answer, undefined);
    assert.equal(
      (await req(u + "/answer", { step, choice: item[6] })).correct,
      true,
    );
    await req(u + "/answer", { step, choice: item[6] }, 409);
  }
  assert.equal((await req(u + "/lesson")).complete, true);
  const record=await req(u+"/record.pdf");
  assert.ok(record.startsWith("%PDF"));
  assert.equal((record.match(/\/Type \/Page\b/g)||[]).length,1);
  const free="/orders/"+(await req("/orders",{sku:"basics"})).id;
  const grant={action:"grant",reason:"Test enrollment"};
  await req(free+"/action",grant,403);
  await req(free+"/action",grant,403,"training");
  await req(u+"/action",grant,409,"director");
  await req(free+"/library",undefined,403);
  await req(free+"/action",grant,200,"director");
  assert.equal((await fetch(root+"/service-assets/film-1.mp4")).status,404);
  assert.equal((await fetch(root+"/service-assets/film-0.mp4")).status,200);
  await req(free+"/watch/1",undefined,403);
  const meta={sku:"basics",category:"Business",series:"Writing",module_name:"A",episode:"Draft",position:1,transcript:"Draft an invitation"};
  await req("/library",meta,403,"training");
  const v="/library/"+(await req("/library",meta,200,"director")).id;
  await req(v+"/1/state",{publish:true},409,"director");
  await req(v+"/1/media",readFileSync("server/services/public/film-0.mp4"),200,"director");
  await req(free+v,undefined,404);
  await req(v+"/2/state",{publish:true},200,"director");
  assert.equal((await req(free+"/library")).length,3);
  await req(u+v,undefined,404);
  const pass="/orders/"+(await req("/orders",{sku:"library",cents:1})).id;
  assert.equal("/orders/"+(await req("/orders",{sku:"library"})).id,pass);
  await req(pass+"/library",undefined,403);
  await req(pass+"/pay",{});
  const payment={...paid,payment:{...paid.payment,id:"pass1",amount:1000,payment_link_id:"link1000"},link:{...paid.link,id:"link1000"}};
  assert.equal(await settleService(pool,payment),204);
  assert.equal(await settleService(pool,payment),204);
  assert.equal((await req(pass+"/library")).length,14);
  await req(pass+"/lesson",undefined,403);
  await req(free+"/library/printshop-v1-5",undefined,404);
  await req(u+"/library/printshop-v1-0",undefined,404);
  assert.ok((await req("/sample/printshop")).demo.transcript.includes("Monrovia"));
  const demoVideo=await fetch(root+"/services/requests/sample/printshop/video");
  assert.equal(demoVideo.headers.get("content-type"),"video/mp4");
  assert.ok((await demoVideo.arrayBuffer()).byteLength>100000);
  const seek=await fetch(root+"/services/requests/sample/printshop/video",{headers:{Range:"bytes=0-1"}});
  assert.equal(seek.status,206);assert.equal((await seek.arrayBuffer()).byteLength,2);
  const series=(await req(pass+"/library")).filter(x=>x.id?.startsWith("printshop-"));
  assert.deepEqual(series.map(v=>v.position),[1,2,3,4,5,6]);
  await req("/library/printshop-v1-0/1/state",{publish:false},200,"director");
  await req("/sample/printshop/video",undefined,404);
  await req("/orders",{sku:"library"},409);
  await pool.query("UPDATE service_orders SET paid_at=$1 WHERE sku='library'",[Date.now()-31*86400000]);
  await req(pass+"/library",undefined,403);
  await req(pass+"/watch/0",undefined,403);
  assert.notEqual("/orders/"+(await req("/orders",{sku:"library"})).id,pass);
  const partial=await fetch(root+"/services/requests"+free+v,{headers:{cookie,Range:"bytes=0-63"}});
  assert.equal(partial.status,206);assert.equal((await partial.arrayBuffer()).byteLength,64);
  await req(v+"/2/state",{publish:false},409,"director");
  await req(free+"/action",grant,409,"director");
  await req(free+"/pay",{},409);
  await req(free+"/record.pdf",undefined,403);
  const sampleGrant=(await req("/orders")).rows.find(row=>row.sku==="basics");
  assert.equal(sampleGrant.complimentary,true);
  assert.equal(sampleGrant.payable,false);
  assert.notEqual(sampleGrant.status,"paid");
  assert.ok((await req(free+"/history",undefined,200,"director")).some(e=>e.action.includes(grant.reason)));
  await req(free+"/action",{action:"suspend"},200,"director");
  await req(free+"/lesson",undefined,403);
  await req(free+v,undefined,403);
  await req(free+"/action",{action:"restore"},200,"director");
  for(const [step,item] of course("basics").entries()){
    assert.equal((await req(free+"/lesson")).step,step);
    await req(free+"/answer",{step,choice:item[6]});
  }
  assert.equal((await req(free+"/lesson")).complete,true);
  await pool.query("UPDATE service_orders SET link='late',wallet='wallet' WHERE sku='basics'");
  assert.equal(await settle({id:"p-late",amount:1500,payment_link_id:"late"}),204);
  assert.equal((await req(free+"/lesson")).complete,true);
  assert.ok((await req(free+"/history",undefined,200,"director")).some(e=>e.action.includes("refund")));
  const d =
    "/orders/" + (await req("/orders", { sku: "cv", brief: "Sample role" })).id;
  await req(d + "/files", Buffer.from("badxxx"), 400);
  await req(d + "/files", Buffer.from("%PDF-1.4"));
  const f = "/files/" + (await req(d + "/files"))[0].id;
  assert.equal(await req(f, undefined, 200, "digital"), "%PDF-1.4");
  await req(f, undefined, 404, "training");
  await req(d + "/pay", {}, 409);
  await req(d + "/action", { action: "approve" }, 200, "digital");
  delete wallets["it-services"];
  await req(d + "/pay", {}, 503);
  wallets["it-services"] = "wallet";
  assert.match((await req(d + "/pay", {})).url, /PL-2500$/);
  assert.equal(
    await settle({ payment_link_id: "link2500", amount: 2500 }),
    409,
  );
  assert.equal(
    await settle({ payment_link_id: "link2500", amount: 2500, id: "p2" }),
    204,
  );

  const slot = new Date(
    Math.ceil(Date.now() / 3600000) * 3600000 + 86400000,
  ).toISOString();
  await req(d + "/action", { action: "request", slot });
  await req(d + "/action", { action: "confirm" }, 200, "digital");
  await req("/logout", {});
  await req("/auth", { ...acc, email: "other@example.invalid" });
  const b =
    "/orders/" +
    (await req("/orders", { sku: "compare", brief: "Two quotes" })).id;
  await req(b + "/action", { action: "approve" }, 200, "diaspora");
  assert.match((await req(b + "/pay", {})).url, /PL-4000$/);
  await req(b + "/action", { action: "request", slot }, 409);
  await req(f, undefined, 404);
  await req(u + "/lesson", undefined, 404);
  await req(b + "/action", {
    action: "request",
    slot: new Date(+new Date(slot) + 3600000).toISOString(),
  });
  const team =
    "/orders/" +
    (await req("/orders", { sku: "team", brief: "Team workshop" })).id;
  await req(team + "/action", {
    action: "request",
    slot: new Date(+new Date(slot) + 7200000).toISOString(),
  });
  await req(b + "/action", { action: "release" });
  await req(
    b + "/action",
    {
      action: "request",
      slot: new Date(+new Date(slot) + 10800000).toISOString(),
    },
    409,
  );
  await req("/auth", { ...acc, mode: "login" });
  assert.equal((await req(u + "/lesson")).complete, true);
});

import { verifiedStation } from "./station.mjs";
import { liveSoxaraConfig, merchantCredentials } from "../soxaraPayments.ts";
test("IT station requires one verified match, independently of Kitchen", async () => {
  const env = { SOXARA_LIVE_ENABLED:"true", SOXARA_LIVE_API_KEY:"sxm_live_fixture",
    SOXARA_LIVE_WEBHOOK_SECRET:"fixture", APP_ENV:"production" };
  assert.equal(liveSoxaraConfig(env), null);
  const config = merchantCredentials(env);
  const station = { merchant_name:"TOTAG IT Services", id:"test_it" };
  const reply = (...sub_merchants) => async () => Response.json({sub_merchants});
  assert.equal((await verifiedStation(config,reply(station))).wallets["it-services"],station.id);
  for (const rows of [[], [station,station], [{...station,merchant_name:"TOTAG Kitchen"}]]) {
    assert.equal(await verifiedStation(config,reply(...rows)),null);
  }
  for (const wallets of [{catering:station.id},{"it-services":"different"}]) {
    assert.equal(await verifiedStation({...config,wallets},reply(station)),null);
  }
  assert.equal(await verifiedStation(config,async()=>new Response(null,{status:403})),null);
});

test("failed schema setup rolls back and releases the connection", async () => {
  const calls = [];
  await assert.rejects(provision({ connect: async () => ({
    query: async sql => {
      calls.push(sql);
      if (sql.includes("CREATE TABLE")) throw Error("simulated failure");
    },
    release: () => calls.push("release"),
  }) }));
  assert.deepEqual(calls.slice(-2), ["ROLLBACK","release"]);
  assert.equal(isServiceDirector({id:1,isActive:true}),false);
});

test("wrapped station directory, disabled and ambiguous IDs",async()=>{
  const verify = row => verifiedStation({key:"fixture",wallets:{}},async()=> Response.json({success:true,data:[row]}));
  const row = {merchant_name:"TOTAG IT Services", id:"station1"};
  assert.equal((await verify(row)).wallets["it-services"],row.id);
  assert.equal(await verify({...row,active:false}),null);
  assert.equal(await verify({...row,sub_merchant_id:"station2"}),null);
});

import {activate,invite} from "./invite.mjs";
test("one-time director setup, no duplicate invite or replay",{skip:!process.env.SERVICE_TEST_DB},async t=>{
 const db=await database(t);
 await db.query("CREATE TABLE users(id serial primary key,username text,password text,first_name text,last_name text,department text,role text,is_active boolean)");
 let key, sent=0;
 const send=async mail=>{sent++;key=mail.htmlContent.match(/#setup=([a-f0-9]{64})/)[1];return true;};
 const login="staff@example.test", password=randomUUID();
 await invite(db,login,send);
 await invite(db,login,send);
 assert.equal(sent,1);
 assert.equal(await activate(db,"another",key,password),null);
 assert.equal(await activate(db,login,key,"short"),null);
 assert.ok((await activate(db,login,key,password)).id);
 assert.equal(await activate(db,login,key,password),null);
});

import {simulate,sandboxNotice} from "./sandbox.mjs";
test("isolated simulation rejects live credentials and authenticates callbacks", async t=>{
  const pool=await database(t);
  const env=process.env;
  try {
    env.SERVICE_SOXARA_TEST_KEY="sxm_live_fixture";
    await assert.rejects(simulate(pool,"fixture",()=>assert.fail()));
    env.SERVICE_SOXARA_TEST_KEY="sxm_test_fixture";
    let seq=0;
    await simulate(pool,"fixture",async(url,options)=>{
      const {outcome}=JSON.parse(options.body);
      return Response.json({success:true,data:outcome?{environment:"test",payment_link_id:"t"+seq,status:outcome}:{id:"t"+(++seq),amount:1500,currency:"USD"}});
    });
    for(const [n,status] of ["failed","completed"].entries()){
      const id="t"+(n+1);
      const raw=Buffer.from(JSON.stringify({type:"payment."+status,data:{link:{id},payment:{payment_link_id:id,amount:1500,currency:"USD",environment:"test",status}}}));
      const now=Math.floor(Date.now()/1000),sig="t="+now+",v1="+createHmac("sha256","sample").update(now+".").update(raw).digest("hex");
      await assert.rejects(sandboxNotice(pool,raw,"","sample"));
      assert.ok(await sandboxNotice(pool,raw,sig,"sample"));
    }
    assert.equal((await pool.query("SELECT * FROM service_simulations WHERE result=signed_result")).rows.length,2);
    assert.equal((await pool.query("SELECT * FROM service_orders")).rows.length,0);
  } finally {delete env.SERVICE_SOXARA_TEST_KEY}
});
