// tests/siteContent.test.js
import { jest } from "@jest/globals";
import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import SiteContent from "../models/SiteContent.js";
import generateToken from "../utils/generateToken.js";
import { CACHE_TTL_MS, clearContentCache } from "../utils/siteContentStore.js";

const createUser = (role) =>
  User.create({ email: `${role}-${new mongoose.Types.ObjectId()}@example.com`, password: "Passw0rd!", role });
const bearer = (u) => `Bearer ${generateToken(u._id.toString(), u.role)}`;

let admin;
const put = (key, body, user = admin) =>
  request(app).put(`/api/admin/content/${key}`).set("Authorization", bearer(user)).send(body);

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  admin = await createUser("admin");
});
afterEach(async () => {
  await clearTestDb();
  clearContentCache();
});

describe("site content", () => {
  it("public read returns {} for sections never saved", async () => {
    const res = await request(app).get("/api/content?keys=home.hero,footer");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ "home.hero": {}, footer: {} });
  });

  it("saves, then serves the saved data publicly", async () => {
    const res = await put("home.hero", { data: { title: " New title ", subtitle: "" } });
    expect(res.status).toBe(200);
    expect(res.body.data.data).toEqual({ title: "New title" });
    const pub = await request(app).get("/api/content?keys=home.hero");
    expect(pub.body.data["home.hero"]).toEqual({ title: "New title" });
  });

  it("doesn't serve email text publicly (only the admin and the mailer read it)", async () => {
    await put("email.signupOtp", { data: { subject: "Code" } });
    const res = await request(app).get("/api/content?keys=email.signupOtp,home.hero");
    expect(res.body.data).toEqual({ "home.hero": {} });
  });

  it("ignores invalid keys in public reads and caps the count", async () => {
    const res = await request(app).get("/api/content?keys=home.hero,$bad");
    expect(Object.keys(res.body.data)).toEqual(["home.hero"]);
    const many = Array.from({ length: 60 }, (_, i) => `k${i}`).join(",");
    expect((await request(app).get(`/api/content?keys=${many}`)).status).toBe(400);
  });

  it("is admin-only for writes", async () => {
    const student = await createUser("student");
    expect((await put("home.hero", { data: {} }, student)).status).toBe(403);
    expect((await request(app).put("/api/admin/content/home.hero").send({ data: {} })).status).toBe(401);
  });

  it("rejects bad keys and bad data", async () => {
    expect((await put("Bad.Key", { data: {} })).status).toBe(400);
    expect((await put("home.hero", { data: { a: { b: 1 } } })).status).toBe(400);
    expect((await put("home.hero", { data: { href: "javascript:x" } })).status).toBe(400);
  });

  it("returns 409 when the section changed since it was opened, unless forced", async () => {
    const first = await put("footer", { data: { blurb: "A" } });
    const openedAt = first.body.data.updatedAt;
    await put("footer", { data: { blurb: "B" }, expectedUpdatedAt: openedAt });
    const stale = await put("footer", { data: { blurb: "C" }, expectedUpdatedAt: openedAt });
    expect(stale.status).toBe(409);
    const forced = await put("footer", { data: { blurb: "C" }, expectedUpdatedAt: openedAt, force: true });
    expect(forced.status).toBe(200);
  });

  it("returns 409 when a section opened as unsaved was created meanwhile", async () => {
    await put("footer", { data: { blurb: "A" } }); // the other admin
    const res = await put("footer", { data: { blurb: "B" }, expectedUpdatedAt: null });
    expect(res.status).toBe(409);
    expect((await put("other", { data: { a: "x" }, expectedUpdatedAt: null })).status).toBe(200);
  });

  it("accepts a section up to the size cap (body limit raised for this route)", async () => {
    const data = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`f${i}`, "x".repeat(19000)]));
    expect((await put("about.story", { data })).status).toBe(200); // ~150 KB, over express's 100 KB default
  });

  it("keeps the last 10 revisions, newest first", async () => {
    for (let i = 1; i <= 12; i++) await put("footer", { data: { blurb: `v${i}` } });
    const res = await request(app).get("/api/admin/content/footer/revisions").set("Authorization", bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(10);
    expect(res.body.data[0].data.blurb).toBe("v12");
    expect(res.body.data[9].data.blurb).toBe("v3");
  });

  it("reset to default clears the data and records a revision", async () => {
    await put("footer", { data: { blurb: "A" } });
    const res = await request(app).delete("/api/admin/content/footer").set("Authorization", bearer(admin));
    expect(res.status).toBe(200);
    expect((await request(app).get("/api/content?keys=footer")).body.data.footer).toEqual({});
    const revs = await request(app).get("/api/admin/content/footer/revisions").set("Authorization", bearer(admin));
    expect(revs.body.data[0].data).toEqual({});
  });

  it("admin list returns every saved section with metadata", async () => {
    await put("footer", { data: { blurb: "A" } });
    const res = await request(app).get("/api/admin/content").set("Authorization", bearer(admin));
    expect(res.body.data).toEqual([
      expect.objectContaining({ key: "footer", data: { blurb: "A" }, updatedAt: expect.any(String) }),
    ]);
  });

  it("cached public reads expire, so other API processes catch up with a save", async () => {
    await put("footer", { data: { blurb: "old" } });
    const now = Date.now();
    const spy = jest.spyOn(Date, "now").mockReturnValue(now);
    try {
      expect((await request(app).get("/api/content?keys=footer")).body.data.footer).toEqual({ blurb: "old" });
      // A write from "another process": goes straight to the DB, skipping this process's cache clear.
      await SiteContent.updateOne({ key: "footer" }, { $set: { data: { blurb: "new" } } });
      expect((await request(app).get("/api/content?keys=footer")).body.data.footer).toEqual({ blurb: "old" });
      spy.mockReturnValue(now + CACHE_TTL_MS + 1000);
      expect((await request(app).get("/api/content?keys=footer")).body.data.footer).toEqual({ blurb: "new" });
    } finally {
      spy.mockRestore();
    }
  });
});
