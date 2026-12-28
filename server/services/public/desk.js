import { studio, engage, silence } from "./studio.js?v=7";
import {openLibrary} from "./academy.js?v=8";
import {sample} from "./printshop.js";
const $ = (id) => document.getElementById(id),
  main = $("main"),
  root = "/services/requests",
  path = location.pathname.replace(/\/$/, "").split("/")[2] || "",
  admin = path === "admin",
  api = root + (admin ? "/staff" : "");
const esc = (x) =>
  String(x ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const price = (c) => "US$" + (c / 100).toFixed(2),
  date = (v) =>
    new Date(/^\d+$/.test(v) ? Number(v) : v).toLocaleString("en-GB", {
      timeZone: "Africa/Monrovia",
      dateStyle: "medium",
      timeStyle: "short",
    }) + " GMT";
let catalog,
  user,
  rows = [],
  timer,
  poll,
  reg = false,
  selected = new URLSearchParams(location.search).get("order"),
  director=false, sandbox=null,
  readiness = [],
  serviceArea = "",
  filter = "";
const offer = (sku) => catalog.offers.find((x) => x.sku === sku);
const notify = (msg) => {
  clearTimeout(timer);
  $("notice").textContent = msg;
  $("notice").hidden = false;
  timer = setTimeout(() => ($("notice").hidden = true), 6500);
};
const go = (a, label, alt = false) =>
  '<button type="button" data-action="' +
  a +
  '" class="' +
  (alt ? "alt" : "") +
  '">' +
  esc(label) +
  "</button>";
async function request(url, body, file) {
  const headers = { "X-Service-Request": "1" };
  if (file) {
    headers["Content-Type"] = "application/octet-stream";
    headers["X-File-Name"] = file.name.replace(/[^a-zA-Z0-9 _.-]/g, "_");
  } else if (body) headers["Content-Type"] = "application/json";
  const r = await fetch(url, {
    method: body || file ? "POST" : "GET",
    headers,
    body: file || (body ? JSON.stringify(body) : undefined),
    cache: "no-store",
  });
  const v = await r.json().catch(() => null);
  if (!r.ok || !v)
    throw Object.assign(
      Error(v?.message || "Request failed (HTTP " + r.status + "). Please refresh or contact TOTAG."),
      { code: r.status },
    );
  return v;
}
function landing() {
  const group = catalog.areas[path];
  const [label, title, desc] = group || [
    "TOTAG • Liberia",
    "What do you need today?",
    "Get help with a document, learn practical AI skills or follow up on a project in Liberia. Use one service account for your orders, appointments and learning.",
  ];
  if(path==="training"){
    const link=document.createElement("link");link.rel="manifest";link.href="/services/academy.webmanifest";document.head.append(link);
  }
  document.title = label + " | TOTAG";
  document.body.className = group ? path : "";
  main.innerHTML =
    '<section class="hero"><div class="tag">' +
    label +
    "</div><h1>" +
    title +
    "</h1><p>" +
    desc +
    '</p></section>' + (path==="training" ? '<section id="printshop" hidden></section><section class="preview"><div class="tag">Free sample · No sign-in needed</div>'+studio(0)+'</section>' : '') + '<div class="grid" id="offers">' +
    (group
      ? catalog.offers
          .filter((x) => x.area === path)
          .map(
            (x) =>
              '<article><div class="price">' +
              price(x.cents) +
              "</div><h2>" +
              x.name +
              "</h2><p>" +
              x.detail +
              '</p><a class="btn" href="/services/account?order=' +
              x.sku +
              '">' +
              (x.sku==="library"?"Get a video pass":x.course ? "Enrol" : "Request service") +
              "</a></article>",
          )
      : Object.entries(catalog.areas).map(
          ([k, a], i) =>
            '<article><div class="tag">0' +
            (i + 1) +
            "</div><h2>" +
            a[0] +
            "</h2><p>" +
            a[2] +
            '</p><a class="btn" href="/services/' +
            k +
            '">Explore services →</a></article>',
        )
    ).join("") +
    "</div>"+(path==="diaspora"?'<section><div class="tag">Preview</div><h2>TOTAG REMIT</h2><p>Private simulation for authorised testers. A password and authenticator code are required. No money is transferred.</p><a class="btn" href="https://remit-staging.totag.network/" rel="noopener noreferrer" target="_blank">Sign in to the private preview ↗</a></section>':"")+"<section><h3>How it works</h3><p>Sign in, choose your service and follow the instructions in your workspace. We review personal requests before checkout. Self-paced lessons open automatically after Soxara confirms full payment.</p><small>For individual work, confirm scope, timing and cancellation terms before paying. Do not send account passwords, PINs or original identity documents.</small></section>";
  if(path==="training"){engage(0);sample($("printshop"),request,esc);}
}
let setupKey = admin && /^#setup=[a-f0-9]{64}$/.test(location.hash) ? location.hash.slice(7) : "";
function setupDirector(){
  history.replaceState(null,"",location.pathname);
  main.innerHTML='<section><div class="tag">Director access</div><h1>Set your password</h1><p>Choose a new password of at least 14 characters. Keep it private.</p><form data-form="activate"><label>New password<input type="password" name="password" minlength="14" maxlength="72" autocomplete="new-password" required></label><label>Repeat password<input type="password" name="repeat" autocomplete="new-password" required></label><button>Activate director access</button></form></section>';
}
function login() {
  main.innerHTML =
    '<section><div class="tag">' +
    (admin ? "Staff access" : "Customer account") +
    "</div><h1>" +
    (reg ? "Create an account" : "Sign in") +
    "</h1><p>" +
    esc(offer(selected)?.name || "TOTAG services") +
    '</p><form data-form="login">' +
    (reg
      ? '<label>Full name<input name="name" required minlength="2" maxlength="100"></label>'
      : "") +
    "<label>" +
    (admin ? "Staff username" : "Email") +
    '<input name="email" type="' +
    (admin ? "text" : "email") +
    '" autocomplete="username" required></label><label>Password<input type="password" autocomplete="' +
    (reg ? "new" : "current") +
    '-password" required name="password" minlength="' +
    (admin ? 1 : 12) +
    '"></label><button>' +
    (reg ? "Register" : "Sign in") +
    "</button>" +
    (admin
      ? ""
      : go("switch", reg ? "Use existing account" : "Create account", true)) +
    "</form><p><small>" +
    (admin
      ? "Use your assigned operations credentials."
      : "Use at least 12 characters. This account covers all three services.") +
    "</small></p></section>";
}
function controls(o) {
  const u = offer(o.sku),
    paid = o.status === "paid",
    open = !["declined", "closed"].includes(o.stage);
  let html = "";
  if(o.sku==="library"){
    const expires=Number(o.paid_at)+30*86400000;
    if(!paid)return admin?"":(o.payable?go("pay","Pay "+price(o.cents)+" with Soxara"):"<p>Payment unavailable.</p>");
    const current=expires>Date.now();
    html="<p>"+(current?"Expires ":"Expired ")+date(expires)+" · "+(o.suspended?"Suspended":"Manual renewal")+"</p>";
    if(admin)return html+(current?go(o.suspended?"restore":"suspend",o.suspended?"Restore access":"Suspend access",true):"")+go("history","View activity",true);
    if(current)return html+(o.suspended?"":go("academy","Watch videos"));
    return html+(rows.some(v=>v.sku==="library"&&v.id!==o.id&&(v.status!=="paid"||Number(v.paid_at)>Date.now()-30*86400000))?"":'<a class="btn" href="/services/account?order=library">Renew for US$10</a>');
  }
  if (admin) {
    if (o.stage === "review")
      html +=
        go("approve", "Approve for checkout") + go("decline", "Decline", true);
    if (o.booking === "requested") html += go("confirm", "Confirm appointment");
    if (director && u.course && o.stage==="approved" && !paid && !o.complimentary) html+=
      '<details><summary>Complimentary enrollment</summary><form data-form="grant"><p>Grant course access without recording a payment. Any previous checkout link must not be used.</p><label>Reason for grant<input name="reason" minlength="5" maxlength="220" required></label><label><input type="checkbox" required> I authorize free access for this learner.</label><button>Grant complimentary access</button></form></details>';
    if ((paid || (director && o.complimentary)) && u.course)
      html += go(
        o.suspended ? "restore" : "suspend",
        o.suspended ? "Restore course" : "Suspend course",
        true,
      );
    html +=
      '<form data-form="note"><label>Customer update<textarea name="feedback" maxlength="1200" required>' +
      esc(o.feedback) +
      "</textarea></label><button>Save update</button>" +
      (!u.course && o.stage === "working"
        ? '<button value="deliver">Mark delivered</button>'
        : "") +
      "</form>" +
      go("history", "View activity", true);
  } else {
    if (o.stage === "approved")
      html += o.payable
        ? go("pay", "Pay " + price(o.cents) + " with Soxara")
        : "<p>Payment is currently unavailable. Please contact TOTAG.</p>";
    if (o.stage === "review")
      html +=
        "<p>Awaiting staff review. Check back for your approval and checkout link.</p>";
    if (o.stage === "delivered") html += go("accept", "Accept delivery");
    if ((paid || o.complimentary) && u.course && !o.suspended)
      html += go(
        "learn",
        o.completed
          ? "Completion record"
          : o.progress
            ? "Resume learning"
            : "Begin lesson",
      );
    if(u.course && (paid||o.complimentary) && !o.suspended)html+=go("academy","Course videos",true);
    if (u.course && o.completed && !o.suspended) html+=go("step0","Revisit lessons",true);
    if (o.suspended) html += "<p>Access paused. Contact TOTAG.</p>";
    if (!u.course && open && !o.slot && o.stage !== "delivered")
      html +=
        '<details><summary>Request an appointment</summary><form data-form="request"><label>Start time in Liberia (GMT) • choose a whole hour<input name="slot" type="datetime-local" step="3600" required></label><small>Choose a time in the next 90 days. Wait for staff confirmation.</small><br><button>Request time</button></form></details>';
  }
  if (o.slot)
    html +=
      "<p>" +
      esc(o.booking) +
      " • " +
      date(o.slot) +
      "</p>" +
      go("release", "Cancel appointment", true);
  if (!u.course)
    html +=
      "<details><summary>Documents and deliverables</summary>" +
      go("files", "List files", true) +
      '<div class="files"></div>' +
      (open
        ? '<form data-form="upload"><label>PDF, PNG, JPG or TXT • 3 MB maximum<input type="file" name="file" required accept=".pdf,.png,.jpg,.jpeg,.txt"></label><small>Remove private information that is unnecessary for this order. Use simple filenames.</small><br><button>Upload file</button></form>'
        : "") +
      "</details>";
  return html + '<div class="activity"></div>';
}
function dashboard() {
  const x = admin ? null : offer(selected);
  main.innerHTML =
    '<div class="bar"><div class="tag">' +
    esc(user.name) +
    "</div>" +
    go("refresh", "Refresh", true) +
    go("logout", "Sign out", true) +
    "</div><h1>" +
    (admin ? "Service operations" : "My workspace") +
    "</h1>" +
    (director?'<section class="academy"><div class="tag">TOTAG Academy</div><h2>Manage your video library</h2>'+go("academy","Open video studio")+'</section>':"")+
    (admin && readiness.length ? '<section><h2>IT Services · Soxara checkout</h2><div class="bar">' +
      readiness.map(s => '<span class="pill">' + esc(catalog.areas[s.area][0]) + ' · ' +
        (s.connected ? 'Connected' : 'Paused') +
        (s.lessons === null ? '' : s.lessons ? ' · ' + s.lessons + ' lessons' : ' · Self-paced sales paused') +
        '</span>').join('') + '</div><small>Refresh checks the payment route. Each order still needs payment confirmation.</small></section>' +
      '<label>Service<select id="service-area"><option value="">All services</option>' +
      readiness.map(s=>'<option value="'+esc(s.area)+'" '+(s.area===serviceArea?'selected':'')+'>'+esc(catalog.areas[s.area][0])+'</option>').join('') +
      '</select></label>' : '') +
    (director && sandbox ? '<details><summary>Payment sandbox · No real money</summary><p>Simulate one failed and one successful US$15 mobile money payment. Tests are separate from orders and revenue.</p>'+go("rehearse","Run payment tests",true) + sandbox.map(t=>'<p>'+date(t.created)+' · Expected '+esc(t.expected)+' · API '+esc(t.result || "waiting")+' · Signed callback '+esc(t.signed_result||"waiting")+'</p>').join("")+'</details>':'')+
    (x
      ? "<section><h2>" +
        x.name +
        " · " +
        price(x.cents) +
        "</h2><p>" +
        x.detail +
        '</p><form data-form="order">' +
        (x.sku==="library"?"<p>30 days from payment confirmation. Manual renewal only. Video access excludes assessments and completion records.</p>":x.course
          ? "<p>Your lessons are saved to this account after payment.</p>"
          : '<label>What do you need? Include your deadline.<textarea required minlength="4" maxlength="2000" name="brief"></textarea></label>') +
        "<button>" +
        (x.sku==="library"?"Create video pass":x.course ? "Create enrolment" : "Submit request") +
        "</button>" +
        go("cancel", "Cancel", true) +
        "</form></section>"
      : "") +
    '<div class="bar"><span class="pill">' +
    rows.length +
    (rows.length === 1 ? ' order' : ' orders') +
    '</span><span class="pill">' +
    rows.filter((o) => o.status === "paid").length +
    ' paid</span><span class="pill">' + rows.filter(o=>o.complimentary).length + ' complimentary</span><span class="pill">' +
    rows.filter((o) => o.booking === "requested").length +
    ' appointment requests</span></div><label>Show<select id="filter">' +
    [
      "",
      "complimentary",
      "pending",
      "failed",
      "paid",
      "review",
      "approved",
      "working",
      "delivered",
      "closed",
      "requested",
      "confirmed",
    ]
      .map(
        (k) =>
          '<option value="' +
          k +
          '" ' +
          (k === filter ? "selected" : "") +
          ">" +
          (k || "All orders") +
          "</option>",
      )
      .join("") +
    "</select></label>" +
    (rows
      .filter(o => !serviceArea || o.area === serviceArea)
      .filter((o) => !filter || [o.stage, o.booking, o.complimentary ? "complimentary" : o.status].includes(filter))
      .map(
        (o) =>
          '<article data-id="' +
          o.id +
          '"><div class="tag">' +
          esc(o.area) +
          " · " +
          date(o.created) +
          "</div><h2>" +
          esc(offer(o.sku)?.name) +
          " · " +
          (o.complimentary ? "Complimentary · US$0.00 due" : price(o.cents)) +
          "</h2><small>Reference " +
          o.id +
          "</small>" +
          (admin ? "<p>" + esc(o.name) + " · " + esc(o.email) + "</p>" : "") +
          "<p>" +
          esc(o.brief) +
          '</p><div class="pill">' +
          (o.complimentary ? "Complimentary enrollment" : "Payment "+esc(o.status)) +
          " · " +
          esc(o.stage) +
          "</div>" +
          (o.granted_at ? "<p>Granted "+date(o.granted_at)+(o.complimentary ? ". Do not pay an earlier checkout link." : ". Payment received after grant. Contact TOTAG for review.")+"</p>" : "") +
          (o.paid_at
            ? "<p>Payment confirmed " + date(o.paid_at) + "</p>"
            : "") +
          (o.feedback ? '<p class="hint">' + esc(o.feedback) + "</p>" : "") +
          (o.total
            ? "<p>" +
              o.progress +
              " of " +
              o.total +
              ' lessons complete</p><progress value="' +
              o.progress +
              '" max="' +
              o.total +
              '"></progress>'
            : "") +
          "<div>" +
          controls(o) +
          "</div></article>",
      )
      .join("") ||
      '<section>No matching orders. <a href="/services">View services</a></section>');
  if ($("service-area")) $("service-area").onchange = e => {
    serviceArea = e.target.value;
    dashboard();
  };
  $("filter").onchange = (e) => {
    filter = e.target.value;
    dashboard();
  };
}
async function refresh() {
  silence();
  clearInterval(poll);
  try {
    const data = await request(api + "/orders");
    director=data.director;
    sandbox=data.sandbox;
    readiness = data.readiness || [];
    user = data.user;
    rows = data.rows;
    dashboard();
    if (!admin && rows.some((o) => o.stage === "approved" && o.payable)) {
      let checks = 0;
      poll = setInterval(async () => {
        if (++checks > 36) clearInterval(poll);
        try {
          const d = await request(api + "/orders");
          if (
            d.rows.some(
              (x) =>
                x.status === "paid" &&
                rows.some((o) => o.id === x.id && o.status !== "paid"),
            )
          ) {
            clearInterval(poll);
            rows = d.rows;
            if (
              !main.querySelector("form:focus-within") &&
              !main.querySelector("details[open]")
            )
              dashboard();
            notify("Payment confirmed. Refresh if needed to open your order.");
          }
        } catch {
          clearInterval(poll);
        }
      }, 5000);
    }
  } catch (e) {
    if (e.code === 401 || e.code === 403) login();
    else throw e;
  }
}
async function learn(o, n) {
  clearInterval(poll);
  const l = await request(
    api + "/orders/" + o.id + "/lesson" + (n === undefined ? "" : "?step=" + n),
  );
  silence();
  const film=(o.sku==="basics"?0:2)+l.step;
  let content = l.complete
    ? '<div class="tag">TOTAG IT Services • Completion record</div><h1>' +
      esc(user.name) +
      "</h1><h2>" +
      esc(offer(o.sku).name) +
      "</h2><p>Completed all " +
      l.total +
      " checks on " +
      date(o.completed) +
      ".</p><small>Internal course record • " +
      o.id +
      "</small><br>" +
      '<a class="btn" href="'+api+'/orders/'+o.id+'/record.pdf">Download A4 PDF</a><p>For printing, choose A4 paper or Save as PDF.</p>'
    : '<div class="tag">Lesson ' +
      (l.step + 1) +
      " of " +
      l.total +
      "</div><h1>" +
      esc(l.title) +
      "</h1>" + studio(film,api+"/orders/"+o.id+"/watch/"+l.step) + '<div class="tag">03 &nbsp; Apply it to a new task</div><p>' +
      esc(l.reading) +
      '</p><div class="hint"><b>Try it yourself</b><p>' +
      esc(l.exercise) +
      '</p><label>Write your draft<textarea id="draft" placeholder="Use fictional details only."></textarea></label><small id="wordcount">0 words</small> <button class="alt" type="button" data-save>Save draft as text</button></div><details><summary>Compare your work</summary><p>' +
      esc(l.example) +
      "</p></details>" +
      (l.step === o.progress
        ? '<form data-form="answer"><h3>' +
          esc(l.question) +
          "</h3>" +
          l.choices
            .map(
              (v, i) =>
                '<label><input required type="radio" name="choice" value="' +
                i +
                '">' +
                esc(v) +
                "</label>",
            )
            .join("") +
          "<button>Check answer</button></form>"
        : "<p>Passed • Review</p>");
  main.innerHTML =
    go("refresh", "← My workspace", true) +
    '<article data-id="' +
    o.id +
    '">' +
    content +
    "<hr>" +
    Array.from({ length: Math.min(l.total, o.progress + 1) }, (_, i) =>
      go("step" + i, "Lesson " + (i + 1), true),
    ).join("") +
    (o.completed ? go("learn", "Record", true) : "") +
    "</article>";
  if(!l.complete){
    engage(film);
    const draft=$("draft");
    draft.oninput=()=>{$("wordcount").textContent=(draft.value.match(/\S+/g)||[]).length+" words · Save before leaving this lesson."};
    main.querySelector("[data-save]").onclick=()=>{
      const a=document.createElement("a");a.download="TOTAG-lesson-"+(l.step+1)+".txt";
      a.href=URL.createObjectURL(new Blob([draft.value],{type:"text/plain"}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
    };
  }
  window.scrollTo(0, 0);
}
function clearSelection() {
  selected = null;
  history.replaceState(null, "", "/services/account");
}
async function run(el, a, b = {}, file) {
  const id = el.closest("article")?.dataset.id,
    o = rows?.find((x) => x.id === id),
    base = api + "/orders/" + id;
  if(a==="academy"){
    clearInterval(poll);silence();
    return openLibrary({main,request,esc,notify,admin,base:admin?api:base,back:refresh,course:o});
  }
  if (a === "rehearse") {await request(api+"/rehearsal",{}); await refresh(); return notify("Tests submitted. Refresh to check signed callbacks.");}
  if (a === "activate" && setupKey) {
    if(b.password!==b.repeat) return notify("The passwords do not match.");
    await request(root+"/activate",{token:setupKey,password:b.password});
    setupKey="";
    login();
    return notify("Access activated. Sign in with your email and new password.");
  }
  if (a === "switch") {
    reg = !reg;
    return login();
  }
  if (a === "login")
    await request(
      admin ? "/api/auth/login" : root + "/auth",
      admin
        ? { username: b.email, password: b.password, workspace: "services" }
        : { ...b, mode: reg ? "register" : "login" },
    );
  else if (a === "logout") {
    clearInterval(poll);
    await request(admin ? "/api/auth/logout" : root + "/logout", {});
    rows = [];
    serviceArea = filter = "";
    readiness = [];
    user = null;
    reg = false;
    return login();
  } else if (a === "order") {
    await request(api + "/orders", { sku: selected, brief: b.brief });
    clearSelection();
    filter = "";
  } else if (a === "cancel") clearSelection();
  else if (a === "pay") {
    let result = await request(base + "/pay", {});
    location.assign(result.url);
    return;
  } else if (a === "files" || a === "upload") {
    if (file) {
      if (file.size > 3145728) throw Error("Maximum file size is 3 MB.");
      await request(base + "/files", null, file);
      el.reset();
    }
    const files = await request(base + "/files");
    el.closest("article").querySelector(".files").innerHTML =
      files
        .map(
          (f) =>
            '<p><a href="' +
            api +
            "/files/" +
            f.id +
            '">' +
            esc(f.filename) +
            "</a> • " +
            f.actor +
            " • " +
            date(f.created) +
            "</p>",
        )
        .join("") || "No files yet.";
    return;
  } else if (a === "history") {
    el.closest("article").querySelector(".activity").textContent = (
      await request(base + "/history")
    )
      .map((e) => date(e.created) + " · " + e.actor + " · " + e.action)
      .join(" / ");
    return;
  } else if (a === "learn" || a.startsWith("step"))
    return learn(o, a === "learn" ? undefined : Number(a.slice(4)));
  else if (a === "answer") {
    const r = await request(base + "/answer", {
      step: o.progress,
      choice: Number(b.choice),
    });
    notify(r.why);
    if (r.correct) {
      rows = (await request(api + "/orders")).rows;
      await learn(rows.find((v) => v.id === id));
    }
    return;
  } else if (a === "print") return window.print();
  else if (a !== "refresh") {
    if (a === "request") b.slot = new Date(b.slot + "Z").toISOString();
    await request(base + "/action", { action: a, ...b });
  }
  await refresh();
}
async function act(el, ...args) {
  const buttons = [...main.querySelectorAll("button")];
  buttons.forEach((b) => (b.disabled = true));
  try {
    await run(el, ...args);
  } catch (e) {
    if (e.code === 401) login();
    notify(e.message);
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}
main.onclick = (e) => {
  const a = e.target.dataset.action;
  if (a) act(e.target, a);
};
main.onsubmit = (e) => {
  e.preventDefault();
  let data = Object.fromEntries(new FormData(e.target));
  act(e.target, e.submitter?.value || e.target.dataset.form, data, data.file);
};
Promise.resolve().then(() => JSON.parse(new TextDecoder().decode(
  Uint8Array.from(atob(document.body.dataset.offers), ch => ch.charCodeAt(0))
)))
  .then((d) => {
    catalog = d;
    if(setupKey) return setupDirector();
    return admin || path === "account" ? refresh() : landing();
  })
  .catch((e) => {
    main.textContent = e.message;
  });
