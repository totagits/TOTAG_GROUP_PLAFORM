import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcrypt";
import express from "express";

test("Merchandise mutations require a current staff session and assigned role", async () => {
  process.env.DATABASE_URL ??= "postgresql://unused@127.0.0.1:1/unused";
  process.env.TGM_STAFF_SESSION_SECRET="synthetic-test-signing-key-at-least-32-characters";
  const origin="https://merchandise.test";
  process.env.TGM_STAFF_ORIGIN=origin;
  const { storage }=await import("../server/storage");
  const { merchandiseStaffLogin, merchandiseStaffLogout, requireMerchandiseStaff }=await import("../server/merchandiseStaff");
  const password="synthetic-only-password";
  const hash=await bcrypt.hash(password,10);
  const record={id:1,username:"staff",role:"Warehouse Staff",department:"tgm",password:hash,isActive:true};
  const originalByName=storage.getUserByUsername;
  const originalById=storage.getUser;
  storage.getUserByUsername=async username=>username===record.username ? record as Awaited<ReturnType<typeof originalByName>> : undefined;
  storage.getUser=async id=>id===record.id ? record as Awaited<ReturnType<typeof originalById>> : undefined;
  const app=express().use(express.json());
  app.post("/login",merchandiseStaffLogin);
  app.post("/logout",merchandiseStaffLogout);
  app.patch("/stock",requireMerchandiseStaff("General Manager","Warehouse Staff"),(_req,res)=>res.sendStatus(204));
  app.patch("/price",requireMerchandiseStaff("General Manager"),(_req,res)=>res.sendStatus(204));
  const server=app.listen(0,"127.0.0.1");
  try {
    await new Promise<void>(resolve=>server.once("listening",resolve));
    const address=server.address();
    assert.ok(address && typeof address!=="string");
    const request=(path:string,method:string,cookie?:string,requestOrigin=origin,body?:unknown)=>fetch(
      "http://127.0.0.1:"+address.port+path,{method,headers:{Origin:requestOrigin,"Content-Type":"application/json",...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});
    assert.equal((await request("/stock","PATCH")).status,401);
    assert.equal((await request("/login","POST",undefined,"https://wrong.test",{username:"staff",password})).status,403);
    record.password=password;
    assert.equal((await request("/login","POST",undefined,origin,{username:"staff",password})).status,401);
    record.password=hash;
    const login=await request("/login","POST",undefined,origin,{username:"staff",password});
    assert.equal(login.status,200);
    const setCookie=login.headers.get("set-cookie") ?? "";
    assert.match(setCookie,/^__Host-tgm-staff=/);
    for(const flag of ["Secure","HttpOnly","SameSite=Strict","Path=/"]) assert.ok(setCookie.includes(flag));
    const cookie=setCookie.split(";")[0];
    assert.equal((await request("/stock","PATCH",cookie)).status,204);
    assert.equal((await request("/stock","PATCH",cookie,"https://wrong.test")).status,403);
    assert.equal((await request("/price","PATCH",cookie)).status,403);
    record.role="General Manager";
    assert.equal((await request("/price","PATCH",cookie)).status,204);
    record.department="farm";
    assert.equal((await request("/price","PATCH",cookie)).status,401);
    record.department="tgm";
    record.password=await bcrypt.hash(password,10);
    assert.equal((await request("/price","PATCH",cookie)).status,401);
    const logout=await request("/logout","POST",cookie);
    assert.match(logout.headers.get("set-cookie") ?? "",/^__Host-tgm-staff=;/);
  } finally {
    storage.getUserByUsername=originalByName;
    storage.getUser=originalById;
    await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  }
});
