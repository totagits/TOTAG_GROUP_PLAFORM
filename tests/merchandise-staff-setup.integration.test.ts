import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcrypt";
import express from "express";

test("provisioned accounts activate only once with a hashed password", async () => {
  const connection = new URL(process.env.TGM_SETUP_TEST_DATABASE_URL ?? "postgres://invalid");
  assert.equal(connection.hostname,"127.0.0.1","A disposable loopback database is required");
  assert.equal(connection.pathname,"/tgm_setup_test","A disposable staff setup database is required");
  process.env.DATABASE_URL=connection.href;
  process.env.TGM_STAFF_ORIGIN="https://merchandise.test";
  process.env.TGM_STAFF_SESSION_SECRET="synthetic-test-signing-key-at-least-32-characters";
  const {pool}=await import("../server/db");
  const {provisionMerchandiseStaff,merchandiseStaffSetup}=await import("../server/merchandiseStaffSetup");
  const {merchandiseStaffLogin}=await import("../server/merchandiseStaff");
  const roster=[
    {firstName:"Demo",lastName:"Manager",email:"manager@example.test",role:"General Manager"},
    {firstName:"Demo",lastName:"Warehouse",email:"warehouse@example.test",role:"Warehouse Staff"},
    {firstName:"Demo",lastName:"Delivery",email:"delivery@example.test",role:"Delivery Staff"},
    {firstName:"Demo",lastName:"Sales",email:"sales@example.test",role:"Sales Team"},
    {firstName:"Demo",lastName:"Finance",email:"finance@example.test",role:"Finance"},
  ];
  const app=express().use(express.json());
  app.post("/setup",merchandiseStaffSetup);
  app.post("/login",merchandiseStaffLogin);
  const server=app.listen(0,"127.0.0.1");
  try {
    await new Promise<void>(resolve=>server.once("listening",resolve));
    const address=server.address();
    assert.ok(address && typeof address!=="string");
    const post=(path:string,body:unknown,origin="https://merchandise.test")=>fetch(
      "http://127.0.0.1:"+address.port+path,{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
    let links: {email:string;setupUrl:string}[]=[];
    const rosterEmails = roster.map(member => member.email);
    await assert.rejects(()=>provisionMerchandiseStaff(roster,async()=>{throw new Error("failed output");}),/failed output/);
    assert.equal((await pool.query("SELECT id FROM users WHERE email = ANY($1::text[])", [rosterEmails])).rowCount,0);
    await provisionMerchandiseStaff(roster,async output=>{links=output as typeof links;});
    assert.equal(links.length,5);
    assert.equal((await pool.query("SELECT id FROM users WHERE is_active AND email = ANY($1::text[])", [rosterEmails])).rowCount,0);
    await assert.rejects(()=>provisionMerchandiseStaff(roster,async()=>assert.fail()),/already has an account/);
    const password="synthetic-activation-only";
    const token=new URL(links[4].setupUrl).hash.slice("#setup=".length);
    assert.equal((await post("/login",{username:links[4].email,password})).status,401);
    assert.equal((await post("/setup",{token,password},"https://other.test")).status,403);
    const results=await Promise.all([post("/setup",{token,password}),post("/setup",{token,password})]);
    assert.deepEqual(results.map(result=>result.status).sort(),[200,400]);
    const {rows:[account]}=await pool.query("SELECT password,role,is_active FROM users WHERE email=$1",[links[4].email]);
    assert.equal(account.role,"Finance");
    assert.equal(account.is_active,true);
    assert.notEqual(account.password,password);
    assert.ok(await bcrypt.compare(password,account.password));
    const login=await post("/login",{username:links[4].email,password});
    assert.equal(login.status,200);
    assert.equal((await login.json()).user.role,"Finance");
    const expiredToken=new URL(links[0].setupUrl).hash.slice("#setup=".length);
    await pool.query("UPDATE merchandise_staff_setup SET expires_at=now()-interval '1 minute'");
    assert.equal((await post("/setup",{token:expiredToken,password})).status,400);
  } finally {
    await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    await pool.end();
  }
});
