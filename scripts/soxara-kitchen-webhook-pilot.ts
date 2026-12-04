import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import express from "express";
import { matchSoxaraTestPayment, readSoxaraTestNotification } from "./soxara-kitchen-sandbox";

type Pilot = { linkId:string; amount:number; currency:string; secret:string };

export function createSoxaraWebhookPilot(db:DatabaseSync,pilot:Pilot) {
  db.exec(`CREATE TABLE IF NOT EXISTS pilot_settlements (
    link_id TEXT PRIMARY KEY, payment_id TEXT NOT NULL UNIQUE,
    amount INTEGER NOT NULL, currency TEXT NOT NULL
  )`);
  const save=db.prepare(`INSERT INTO pilot_settlements VALUES(?,?,?,?)
    ON CONFLICT(link_id) DO NOTHING`);
  const read=db.prepare("SELECT payment_id,amount,currency FROM pilot_settlements WHERE link_id=?");

  const app=express().disable("x-powered-by");
  app.post("/webhooks/soxara",express.raw({type:"application/json",limit:"64kb"}),(req,res)=>{
    let payment;
    try {
      if (!Buffer.isBuffer(req.body)) return res.sendStatus(415);
      payment=readSoxaraTestNotification(req.body,req.get("Soxara-Signature") ?? "",
        pilot.secret,Math.floor(Date.now()/1000));
      matchSoxaraTestPayment(pilot,payment);
      if (req.get("Soxara-Event")!=="payment."+payment.status || !req.get("Soxara-Delivery"))
        return res.status(400).json({error:"Invalid delivery metadata"});
    } catch {
      return res.status(400).json({error:"Invalid sandbox notification"});
    }

    if (payment.status==="failed") return res.json({result:"pending"});
    try {
      const changes=save.run(pilot.linkId,payment.id,payment.amount,payment.currency).changes;
      const stored=read.get(pilot.linkId);
      if (stored?.payment_id!==payment.id || stored.amount!==payment.amount || stored.currency!==payment.currency)
        return res.status(409).json({error:"Conflicting sandbox settlement"});
      return res.json({result:changes ? "applied" : "duplicate"});
    } catch {
      return res.status(503).json({error:"Unable to record sandbox settlement"});
    }
  });
  return createServer(app);
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {SOXARA_TEST_WEBHOOK_SECRET:secret,SOXARA_TEST_LINK_ID:linkId}=process.env;
  const amount=Number(process.env.SOXARA_TEST_AMOUNT_MINOR ?? "1250");
  const currency=process.env.SOXARA_TEST_CURRENCY ?? "USD";
  if (!secret || !linkId || !/^[A-Za-z0-9_-]{1,200}$/.test(linkId) ||
      !Number.isSafeInteger(amount) || amount<=0 || !["USD","LRD"].includes(currency)) {
    console.error("Set the sandbox signing secret and link ID, with a valid amount and currency.");
    process.exitCode=1;
  } else {
    const db=new DatabaseSync("soxara-webhook-pilot.sqlite");
    createSoxaraWebhookPilot(db,{secret,linkId,amount,currency}).listen(8787,"127.0.0.1",()=>{
      console.log("Test webhook receiver ready at http://127.0.0.1:8787/webhooks/soxara");
    });
  }
}
