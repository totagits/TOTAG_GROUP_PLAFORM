import {library,stream} from "./library.mjs";
import PDFDocument from "pdfkit";
import {sandboxReady, sandboxNotice, simulate} from "./sandbox.mjs";
const granted = async (db,o)=>!!(await one(db,"SELECT order_id FROM service_grants WHERE order_id=$1",o.id));
import { serviceConfig, bindDirector } from "./release.mjs";
import { activate } from "./invite.mjs";
import { readFileSync } from "node:fs";
import { verifiedStation } from "./station.mjs";
import { readCourses } from "./private.mjs";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { resolve } from "node:path";
import express from "express";
import { areas, offers, course, lesson } from "./catalog.mjs";
import { hashPassword, verifyPassword } from "../core/passwords.ts";
import {
  readLiveSoxaraNotification,
  createLiveSoxaraLink,
  soxaraCheckoutUrl,
  matchesSoxaraOrderAmount,
  matchesSoxaraSettlement,
} from "../soxaraPayments.ts";

const guard = (ok, message = "Unavailable", code = 400) => {
  if (!ok) throw Object.assign(Error(message), { publicCode: code });
};
const str = (v, min, max) => {
  guard(
    typeof v === "string" && v.trim().length >= min && v.trim().length <= max,
    "Check the length of your entry.",
  );
  return v.trim();
};
const digest = (v) => createHash("sha256").update(v).digest("hex");
const one = async (db, sql, ...params) => (await db.query(sql, params)).rows[0];
async function transaction(pool, fn) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const v = await fn(db);
    await db.query("COMMIT");
    return v;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
const event = (db, id, actor, action) =>
  db.query("INSERT INTO service_events VALUES($1,$2,$3,$4,$5)", [
    randomUUID(),
    id,
    actor,
    action,
    Date.now(),
  ]);
const staffArea = {
  service_digital: "digital",
  service_training: "training",
  service_diaspora: "diaspora",
  service_director: "all",
};
// All three desks settle through TOTAG IT Services. Never fall back to Kitchen.
function route(config, area) {
  return Object.hasOwn(areas, area) && config?.wallets?.["it-services"]
    ? "it-services"
    : null;
}
// Called only after the existing live webhook has authenticated the raw payload.
export async function settleService(pool, notification) {
  const p = notification.payment;
  return transaction(pool, async (db) => {
    const o = await one(
      db,
      "SELECT * FROM service_orders WHERE link=$1 FOR UPDATE",
      p.payment_link_id,
    );
    if (!o) return null;
    if (
      p.environment !== "live" ||
      p.currency !== "USD" ||
      !matchesSoxaraOrderAmount(o.cents, p) ||
      !matchesSoxaraSettlement(
        { walletId: o.wallet, ownerId: o.owner_id },
        notification,
      )
    )
      return 409;
    if (o.status === "paid")
      return p.status === "failed" || o.provider_id === p.id ? 204 : 409;
    if (p.status === "failed") {
      if (o.status !== "failed") {
        await db.query(
          "UPDATE service_orders SET status='failed' WHERE id=$1",
          [o.id],
        );
        await event(db, o.id, "soxara", "failed");
      }
      return 204;
    }
    const comp = await granted(db,o);
    if (p.status !== "completed" || !p.id || (o.stage !== "approved" && !comp)) return 409;
    if (
      await one(db, "SELECT id FROM service_orders WHERE provider_id=$1", p.id)
    )
      return 409;
    await db.query(
      "UPDATE service_orders SET status='paid',stage=CASE WHEN stage='closed' THEN stage ELSE 'working' END,provider_id=$1,paid_at=$2 WHERE id=$3",
      [p.id, Date.now(), o.id],
    );
    await event(db, o.id, "soxara", comp ? "Paid after grant — review for refund" : "paid");
    return 204;
  });
}
export function mountServices(
  app,
  pool,
  staffGuard,
  rejectOrigin,
  provider = {
    config: () =>
      process.env.SERVICE_CHECKOUT === "live" ? verifiedStation(serviceConfig()) : null,
    checkout: createLiveSoxaraLink,
  },
) {
  app.post("/services/soxara/webhook",express.raw({type:"application/json",limit:"64kb"}),async(req,res)=>{
    const config=serviceConfig();
    if (!config || (process.env.SERVICE_PORTAL!=="on" && process.env.SERVICE_WEBHOOK_ONLY!=="on")) return res.sendStatus(404);
    let notice;
    try {
      if(await sandboxNotice(pool,req.body,req.get("Soxara-Signature")??"",config.secret))return res.sendStatus(204);
      notice=readLiveSoxaraNotification(req.body,req.get("Soxara-Signature")??"",config.secret,Math.floor(Date.now()/1000));
    } catch {return res.sendStatus(400);}
    try {return res.sendStatus((await settleService(pool,notice))??204);}
    catch {return res.sendStatus(503);}
  });
  if (process.env.SERVICE_PORTAL !== "on") return;
  const bank = provider.courses ?? readCourses();
  const pub = resolve("server/services/public");
  const html = readFileSync(resolve(pub, "index.html"), "utf8")
    .replace("<!--PUBLIC_CATALOG-->", Buffer.from(JSON.stringify({areas,offers})).toString("base64"));
  app.get(
    [
      "/services",
      "/services/digital",
      "/services/training",
      "/services/diaspora",
      "/services/account",
      "/services/admin",
    ],
    (req, res) => {
      res.set(
        "Content-Security-Policy",
        "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      );
      res.set("Cache-Control","no-store").type("html").send(html);
    },
  );
  app.get("/services/academy.webmanifest",(_req,res)=>res.type("application/manifest+json").send(JSON.stringify({
    name:"TOTAG Academy",short_name:"Academy",start_url:"/services/training",scope:"/services/",display:"standalone",theme_color:"#102639",background_color:"#ffffff",
    icons:[{src:"/service-assets/academy.svg",sizes:"any",type:"image/svg+xml"}]
  })));
  app.use("/service-assets",(r,res,next)=>{
    if(!["/film-0.mp4","/desk.js","/studio.js","/academy.js","/printshop.js","/academy.svg","/desk.css","/index.html"].includes(r.path))return res.sendStatus(404);
    next();
  },express.static(pub,{index:false}));
  const api = express.Router();
  app.use(["/services/requests", "/api/service-desk"], api);
  api.use((req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (rejectOrigin(req, res)) return;
    if (req.method === "POST" && req.get("X-Service-Request") !== "1")
      return res.sendStatus(403);
    next();
  });
  api.use(express.json({ limit: "16kb" }));
  const wrap = (fn) => async (req, res, next) => {
    try {
      let value = await fn(req, res);
      if (!res.headersSent) res.json(value ?? { ok: true });
    } catch (e) {
      next(e);
    }
  };
  const secure = process.env.NODE_ENV === "production",
    cookie = secure ? "__Host-totag-services" : "totag-services";
  const options = { secure, httpOnly: true, path: "/", sameSite: "lax" };
  const token = (r) =>
    digest(
      (r.headers.cookie || "")
        .split(/; */)
        .find((x) => x.startsWith(cookie + "="))
        ?.slice(cookie.length + 1) || "",
    );
  const client = (r) =>
    one(
      pool,
      "SELECT c.id,c.name,c.email FROM service_clients c JOIN service_sessions s ON s.client=c.id WHERE s.digest=$1 AND s.expires>$2",
      token(r),
      Date.now(),
    );
  const limits = new Map();
  function throttle(key, max) {
    const now = Date.now();
    if (limits.size > 5000)
      for (const [k, v] of limits) if (v.until < now) limits.delete(k);
    guard(limits.size <= 5500, "Try again later.", 429);
    let v = limits.get(key);
    if (!v || v.until < now)
      limits.set(key, (v = { count: 0, until: now + 300000 }));
    guard(
      ++v.count <= max,
      "Please wait five minutes before trying again.",
      429,
    );
  }
  api.post("/activate",wrap(async r=>{
    throttle("setup:"+r.ip,10);
    const user=await activate(pool,process.env.SERVICE_DIRECTOR_LOGIN,r.body?.token,r.body?.password);
    guard(user,"Setup link invalid or expired. Use a password of 14 to 72 bytes.",400);
    bindDirector(user);
    return {ok:true};
  }));
  api.get(
    "/catalog",
    wrap(() => ({ areas, offers })),
  );
  api.post(
    "/auth",
    wrap(async (r, res) => {
      const b = r.body,
        email = str(b.email, 5, 180).toLowerCase();
      guard(
        /^\S+@\S+\.\S+$/.test(email) &&
          typeof b.password === "string" &&
          b.password.length >= 12 &&
          Buffer.byteLength(b.password) <= 72,
        "Enter a valid email and a password of 12–72 bytes.",
      );
      throttle("ip:" + r.ip, 60);
      throttle("email:" + email, 8);
      let row;
      if (b.mode === "register") {
        const name = str(b.name, 2, 100);
        row = await one(
          pool,
          "INSERT INTO service_clients(id,name,email,password_hash) VALUES($1,$2,$3,$4) RETURNING id",
          randomUUID(),
          name,
          email,
          await hashPassword(b.password),
        );
      } else {
        row = await one(
          pool,
          "SELECT id,password_hash FROM service_clients WHERE email=$1",
          email,
        );
        guard(
          row && (await verifyPassword(b.password, row.password_hash)),
          "Check your email and password.",
          401,
        );
      }
      const key = randomBytes(32).toString("hex"),
        ttl = 8 * 3600000;
      await pool.query(
        "DELETE FROM service_sessions WHERE expires<$1 OR digest=$2",
        [Date.now(), token(r)],
      );
      await pool.query("INSERT INTO service_sessions VALUES($1,$2,$3)", [
        digest(key),
        row.id,
        Date.now() + ttl,
      ]);
      res.cookie(cookie, key, { ...options, maxAge: ttl });
    }),
  );
  api.post(
    "/logout",
    wrap(async (r, res) => {
      await pool.query("DELETE FROM service_sessions WHERE digest=$1", [
        token(r),
      ]);
      res.clearCookie(cookie, options);
    }),
  );
  api.get("/sample/printshop",wrap(async()=>{
    const demo=await one(pool,"SELECT episode,transcript FROM service_video WHERE id='printshop-v1-0' AND published=1 AND revision=1");
    return {demo};
  }));
  api.get("/sample/printshop/video",wrap(async(r,res)=>{
    const demo=await one(pool,"SELECT media FROM service_video WHERE id='printshop-v1-0' AND published=1 AND revision=1");
    guard(demo,"Sample unavailable.",404);
    stream(r,res,"video/mp4",demo.media);
  }));
  api.use("/staff", staffGuard);
  api.use(async (r, res, next) => {
    try {
      const role = res.locals.operationsStaffRole;
      if (role) {
        guard(Object.hasOwn(staffArea, role), "Forbidden", 403);
        r.scope = staffArea[role];
        r.actor = "staff:" + res.locals.operationsStaffId;
      } else {
        r.customer = await client(r);
        guard(r.customer, "Sign in to continue.", 401);
        r.actor = "client:" + r.customer.id;
      }
      next();
    } catch (e) {
      next(e);
    }
  });
  function permit(r, o) {
    guard(
      o &&
        (r.scope
          ? r.scope === "all" || r.scope === o.area
          : r.customer.id === o.client),
      "Order unavailable.",
      404,
    );
  }
  api.post(
    "/orders",
    wrap(async (r) => {
      throttle(r.actor, 30);
      const offer = offers.find((x) => x.sku === r.body.sku);
      guard(offer, "Select a service.");
      if(offer.sku==="library")return transaction(pool,async db=>{
        await one(db,"SELECT id FROM service_clients WHERE id=$1 FOR UPDATE",r.customer.id);
        const prior=await one(db,"SELECT id,status FROM service_orders WHERE client=$1 AND sku='library' AND (status!='paid' OR paid_at>$2) ORDER BY created DESC LIMIT 1",r.customer.id,Date.now()-30*86400000);
        if(prior){
          guard(prior.status!=="paid","Your pass is active. Renew after expiry.",409);
          return {id:prior.id};
        }
        const id=randomUUID();
        await db.query("INSERT INTO service_orders(id,client,area,sku,cents,brief,created,stage) VALUES($1,$2,'training','library',$3,'30-day video access. Manual renewal only.',$4,'approved')",[id,r.customer.id,offer.cents,Date.now()]);
        return {id};
      });
      const id = randomUUID();
      await pool.query(
        "INSERT INTO service_orders(id,client,area,sku,cents,brief,created,stage) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
        [
          id,
          r.customer.id,
          offer.area,
          offer.sku,
          offer.cents,
          offer.course ? "Self-paced enrolment" : str(r.body.brief, 4, 2000),
          Date.now(),
          offer.course ? "approved" : "review",
        ],
      );
      return { id };
    }),
  );
  const both = (p) => [p, "/staff" + p];
  api.get(
    both("/orders"),
    wrap(async (r) => {
      const filter = r.scope
        ? r.scope === "all"
          ? "1=1"
          : "o.area=$1"
        : "o.client=$1";
      const params = r.scope === "all" ? [] : [r.scope || r.customer.id];
      const rows = (
        await pool.query(
          "SELECT g.created AS granted_at,o.id,o.sku,o.area,o.cents,o.brief,o.created,o.stage,o.status,o.paid_at,o.progress,o.completed,o.slot,o.booking,o.feedback,o.suspended,c.name,c.email FROM service_orders o LEFT JOIN service_grants g ON g.order_id=o.id JOIN service_clients c ON c.id=o.client WHERE " +
            filter +
            " ORDER BY o.created DESC LIMIT 250",
          params,
        )
      ).rows;
      const config = await provider.config();
      for (const o of rows) {
        o.complimentary = !!o.granted_at && o.status!=="paid";
        o.payable = !o.complimentary &&
          !!route(config, o.area) && (!course(o.sku).length || !!bank);
        o.total = course(o.sku).length;
      }
      const readiness = r.scope ? Object.keys(areas)
        .filter(area => r.scope === "all" || r.scope === area)
        .map(area => ({
          area, connected: !!route(config,area),
          lessons: area === "training" ? (bank?.basics?.length || 0) + (bank?.practical?.length || 0) : null
        })) : undefined;
      const director=r.scope==="all";
      const sandbox = director && sandboxReady() ? (await pool.query("SELECT expected,result,signed_result,created FROM service_simulations ORDER BY created DESC LIMIT 2")).rows : undefined;
      return { director, sandbox, user: r.customer || { name: r.scope + " operations" }, rows, readiness };
    }),
  );
  api.post("/staff/rehearsal",wrap(async r=>{
    guard(r.scope==="all"&&sandboxReady(),"Unavailable",403);
    throttle("test:"+r.actor,3);
    await simulate(pool,r.actor);
    return {ok:true};
  }));
  api.get(
    both("/orders/:id/files"),
    wrap(async (r) => {
      permit(
        r,
        await one(
          pool,
          "SELECT * FROM service_orders WHERE id=$1",
          r.params.id,
        ),
      );
      return (
        await pool.query(
          "SELECT id,filename,created,actor FROM service_files WHERE order_id=$1 ORDER BY created DESC",
          [r.params.id],
        )
      ).rows.map((f) => ({ ...f, actor: f.actor.split(":")[0] }));
    }),
  );
  api.get(
    both("/files/:id"),
    wrap(async (r, res) => {
      const f = await one(
        pool,
        "SELECT f.filename,f.data,f.mime,o.client,o.area FROM service_files f JOIN service_orders o ON o.id=f.order_id WHERE f.id=$1",
        r.params.id,
      );
      permit(r, f);
      res.set("Content-Security-Policy", "sandbox; default-src 'none'");
      res.attachment(f.filename).type(f.mime).send(Buffer.from(f.data));
    }),
  );
  api.post(
    both("/orders/:id/files"),
    express.raw({ type: "application/octet-stream", limit: "3mb" }),
    wrap(async (r) => {
      const data = r.body;
      guard(
        Buffer.isBuffer(data) && data.length > 5,
        "Select a PDF, PNG, JPEG or plain text file.",
      );
      const filename = str(r.get("X-File-Name"), 1, 100);
      const mime =
        /^[a-zA-Z0-9 _-]+\.pdf$/i.test(filename) &&
        data.subarray(0, 5).toString() === "%PDF-"
          ? "application/pdf"
          : /^[a-zA-Z0-9 _-]+\.png$/i.test(filename) &&
              data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
            ? "image/png"
            : /^[a-zA-Z0-9 _-]+\.jpe?g$/i.test(filename) &&
                data.subarray(0, 3).toString("hex") === "ffd8ff"
              ? "image/jpeg"
              : /^[a-zA-Z0-9 _-]+\.txt$/i.test(filename) && !data.includes(0)
                ? "text/plain"
                : null;
      guard(mime, "Use a simple filename and a PDF, PNG, JPEG or text file.");
      throttle("files:" + r.actor, 20);
      await transaction(pool, async (db) => {
        const o = await one(
          db,
          "SELECT * FROM service_orders WHERE id=$1 FOR UPDATE",
          r.params.id,
        );
        permit(r, o);
        guard(
          !course(o.sku).length && !["declined", "closed"].includes(o.stage),
          "Uploads unavailable.",
        );
        const count = await one(
          db,
          "SELECT count(*) AS n FROM service_files WHERE order_id=$1 AND actor=$2",
          o.id,
          r.actor,
        );
        guard(Number(count.n) < 10, "Ten files per person per order.");
        await db.query(
          "INSERT INTO service_files VALUES($1,$2,$3,$4,$5,$6,$7)",
          [randomUUID(), o.id, filename, r.actor, mime, data, Date.now()],
        );
        await event(db, o.id, r.actor, "uploaded");
      });
    }),
  );
  api.post(
    "/orders/:id/pay",
    wrap(async (r) => {
      const o = await one(
        pool,
        "SELECT * FROM service_orders WHERE id=$1",
        r.params.id,
      );
      permit(r, o);
      guard(
        o.stage === "approved" &&
          o.status !== "paid" &&
          (o.sku !== "team" || o.booking === "confirmed"),
        "Payment unavailable.",
        409,
      );
      const config = await provider.config(),
        key = route(config, o.area);
      guard(
        key && (!course(o.sku).length || bank),
        "Checkout is not enabled for this service.",
        503,
      );
      const wallet = config.wallets[key];
      if (o.link) {
        guard(wallet === o.wallet, "Settlement changed. Contact support.", 409);
        return { url: soxaraCheckoutUrl(o.code) };
      }
      throttle("checkout:" + r.actor, 10);
      const link = await provider.checkout(config, {
        subsidiary: key,
        orderId: o.id,
        title: "TOTAG " + o.sku + " " + o.id,
        amount: o.cents,
        currency: "USD",
        redirectPath: "/services/account",
      });
      const saved = await one(
        pool,
        "UPDATE service_orders SET link=$1,code=$2,wallet=$3,owner_id=$4 WHERE id=$5 AND stage='approved' AND link IS NULL RETURNING id",
        link.id,
        link.code,
        wallet,
        link.ownerId,
        o.id,
      );
      guard(saved, "Refresh your order before paying.", 409);
      return { url: soxaraCheckoutUrl(link.code) };
    }),
  );
  const access = async (db,r, o) => {
    permit(r, o);
    guard(
      (o.status === "paid" || await granted(db,o)) && !o.suspended && course(o.sku).length,
      "Verified payment and active enrolment required.",
      403,
    );
  };
  library({api,pool,wrap,guard,one,str,access,permit,transaction,throttle,pub});
  api.get("/orders/:id/record.pdf",wrap(async(r,res)=>{
    const o=await one(pool,"SELECT * FROM service_orders WHERE id=$1",r.params.id);
    await access(pool,r,o);
    guard(o.completed && o.progress===course(o.sku).length,"Complete the course first.",403);
    const doc=new PDFDocument({size:"A4",layout:"landscape",margin:0,info:{Title:"TOTAG IT Services course completion"}});
    res.type("application/pdf").attachment("TOTAG-"+o.sku+"-completion.pdf");
    const chunks=[];
    doc.on("data",chunk=>chunks.push(chunk));
    const complete=new Promise((resolve,reject)=>{
      doc.once("end",resolve);
      doc.once("error",reject);
    });
    doc.rect(0,0,842,596).fill("#f6faf8").rect(24,24,794,547).lineWidth(2).stroke("#116658");
    doc.rect(364,55,114,5).fill("#d7a74a");
    function center(line,y,size,bold=false,color="#102743"){
      doc.font(bold?"Helvetica-Bold":"Helvetica").fontSize(size).fillColor(color);
      while(doc.widthOfString(line)>722 && size>10)doc.fontSize(--size);
      doc.text(line,52,y,{width:738,align:"center",lineBreak:false});
    }
    center("TOTAG IT SERVICES",83,19,true,"#116658");
    center("Record of completion",144,41,true);
    center("This confirms that",221,17);
    center(r.customer.name,260,34,true);
    center("completed all "+o.progress+" lessons and knowledge checks in",324,17);
    center(offers.find(v=>v.sku===o.sku).name,370,28,true,"#116658");
    center(new Date(Number(o.completed)).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"Africa/Monrovia"}),431,18);
    center("Internal course record   /   "+o.id,509,12);
    doc.end();
    await complete;
    res.send(Buffer.concat(chunks));
  }));
  api.get(
    "/orders/:id/lesson",
    wrap(async (r) => {
      const o = await one(
        pool,
        "SELECT * FROM service_orders WHERE id=$1",
        r.params.id,
      );
      await access(pool,r, o);
      const n = Number(r.query.step ?? o.progress);
      guard(
        Number.isInteger(n) && n >= 0 && n <= o.progress,
        "Complete earlier lessons first.",
        403,
      );
      guard(
        bank,
        "Lessons temporarily unavailable. Please contact TOTAG.",
        503,
      );
      return lesson(o.sku, n, bank[o.sku]);
    }),
  );
  api.post(
    "/orders/:id/answer",
    wrap((r) =>
      transaction(pool, async (db) => {
        const o = await one(
          db,
          "SELECT * FROM service_orders WHERE id=$1 FOR UPDATE",
          r.params.id,
        );
        await access(db,r, o);
        guard(
          bank,
          "Lessons temporarily unavailable. Please contact TOTAG.",
          503,
        );
        const list = bank[o.sku],
          item = list[o.progress];
        guard(
          item && r.body.step === o.progress,
          "Refresh your course progress.",
          409,
        );
        if (r.body.choice !== item[6])
          return { correct: false, why: "Review the exercise and try again." };
        const done = o.progress + 1 === list.length;
        await db.query(
          "UPDATE service_orders SET progress=progress+1,completed=$1,stage=$2 WHERE id=$3",
          [done ? Date.now() : null, done ? "closed" : "working", o.id],
        );
        await event(
          db,
          o.id,
          r.actor,
          done ? "completed" : "passed " + (o.progress + 1),
        );
        return { correct: true, why: item[7] };
      }),
    ),
  );
  api.post(
    both("/orders/:id/action"),
    wrap((r) =>
      transaction(pool, async (db) => {
        const o = await one(
          db,
          "SELECT * FROM service_orders WHERE id=$1 FOR UPDATE",
          r.params.id,
        );
        permit(r, o);
        const { action, slot, feedback } = r.body,
          staff = !!r.scope;
        const update = (sql, ...args) =>
          db.query("UPDATE service_orders SET " + sql + " WHERE id=$1", [
            o.id,
            ...args,
          ]);
        const online = course(o.sku).length > 0 || o.sku==="library";
        if(action==="grant"){
          guard(r.scope==="all","Director required.",403);
          guard(o.sku!=="library" && online && bank?.[o.sku]?.length && o.stage==="approved" && o.status!=="paid" && !o.suspended,"Only unpaid self-paced orders can receive a grant.",409);
          const reason=str(r.body.reason,5,220);
          await db.query("INSERT INTO service_grants(order_id,actor,reason,created) VALUES($1,$2,$3,$4)",[o.id,r.actor,reason,Date.now()]);
          await update("stage='working'");
          await event(db,o.id,r.actor,"Complimentary access granted · "+reason);
          return {ok:true};
        }
        if (
          action === "request" &&
          !staff &&
          !online &&
          !["closed", "declined", "delivered"].includes(o.stage) &&
          !o.slot
        ) {
          const d = new Date(slot);
          guard(
            typeof slot === "string" &&
              Number.isFinite(+d) &&
              +d > Date.now() &&
              +d < Date.now() + 90 * 86400000 &&
              d.getUTCMinutes() === 0 &&
              d.getUTCSeconds() === 0 &&
              d.getUTCMilliseconds() === 0,
            "Choose a future whole hour within 90 days.",
          );
          for (let h = 0; h < (o.sku === "team" ? 2 : 1); h++) {
            await db.query("INSERT INTO service_hours VALUES($1,$2)", [
              new Date(+d + h * 3600000).toISOString(),
              o.id,
            ]);
          }
          await update("slot=$2,booking='requested'", d.toISOString());
        } else if (action === "release" && o.slot) {
          await update("slot=NULL,booking=NULL");
        } else if (
          staff &&
          action === "confirm" &&
          o.booking === "requested" &&
          Date.parse(o.slot) > Date.now()
        )
          await update("booking='confirmed'");
        else if (staff && action === "note")
          await update("feedback=$2", str(feedback, 1, 1200));
        else if (
          staff &&
          action === "approve" &&
          o.stage === "review" &&
          (o.sku !== "team" || o.booking === "confirmed")
        )
          await update("stage='approved'");
        else if (staff && action === "decline" && o.stage === "review")
          await update("stage='declined',slot=NULL,booking=NULL");
        else if (
          staff &&
          action === "deliver" &&
          !online &&
          o.status === "paid" &&
          o.stage === "working"
        )
          await update("stage='delivered',feedback=$2", str(feedback, 1, 1200));
        else if (!staff && action === "accept" && o.stage === "delivered")
          await update("stage='closed'");
        else if (
          staff &&
          ["suspend", "restore"].includes(action) &&
          online &&
          (o.status === "paid" || (r.scope==="all" && await granted(db,o)))
        )
          await update("suspended=$2", action === "suspend" ? 1 : 0);
        else guard(false, "Action unavailable. Refresh your workspace.", 409);
        if (action === "release" || action === "decline")
          await db.query("DELETE FROM service_hours WHERE order_id=$1", [o.id]);
        await event(db, o.id, r.actor, action);
      }),
    ),
  );
  api.get(
    "/staff/orders/:id/history",
    wrap(async (r) => {
      permit(
        r,
        await one(
          pool,
          "SELECT * FROM service_orders WHERE id=$1",
          r.params.id,
        ),
      );
      return (
        await pool.query(
          "SELECT actor,action,created FROM service_events WHERE order_id=$1 ORDER BY created DESC",
          [r.params.id],
        )
      ).rows;
    }),
  );
  api.use((e, r, res, next) => {
    const conflict = e.code === "23505";
    res
      .status(e.publicCode || (conflict ? 409 : e.status === 413 ? 413 : 503))
      .json({
        message: e.publicCode
          ? e.message
          : conflict
            ? "Already registered, enrolled or slot taken. Refresh or choose another time."
            : e.status === 413
              ? "File too large."
              : "Service unavailable. Check your dashboard or contact TOTAG.",
      });
  });
}
