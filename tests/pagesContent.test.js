// tests/pagesContent.test.js — page HTML is sanitized on save (the public site
// renders it as HTML).
import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Page from "../models/Page.js";
import generateToken from "../utils/generateToken.js";

let auth;
beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  const admin = await User.create({
    email: `admin-${new mongoose.Types.ObjectId()}@example.com`,
    password: "Passw0rd!",
    role: "admin",
  });
  auth = `Bearer ${generateToken(admin._id.toString(), admin.role)}`;
});
afterEach(clearTestDb);

const DIRTY =
  '<h2>Refunds</h2><p onclick="steal()">Within <b>7 days</b>.</p><script>alert(1)</script><a href="javascript:alert(1)">x</a>';

describe("page content", () => {
  it("strips scripts and handlers on create, and serves the clean HTML publicly", async () => {
    const res = await request(app)
      .post("/api/admin/pages")
      .set("Authorization", auth)
      .send({ slug: "refund-policy", title: "Refund Policy", content: DIRTY, status: "published" });
    expect(res.status).toBe(201);

    const pub = await request(app).get("/api/pages/refund-policy");
    expect(pub.status).toBe(200);
    const html = pub.body.data.content;
    expect(html).toContain("<h2>Refunds</h2>");
    expect(html).toContain("<b>7 days</b>");
    expect(html).not.toMatch(/script|onclick|javascript:/i);
  });

  it("strips them on update too", async () => {
    const page = await Page.create({ slug: "disclaimer", title: "Disclaimer", status: "published" });
    const res = await request(app)
      .patch(`/api/admin/pages/${page._id}`)
      .set("Authorization", auth)
      .send({ content: DIRTY });
    expect(res.status).toBe(200);
    expect(res.body.data.content).not.toMatch(/script|onclick|javascript:/i);
    expect((await Page.findById(page._id)).content).toContain("<h2>Refunds</h2>");
  });

  it('marks pages saved with string content as format "html"; older records have none', async () => {
    const old = await Page.create({ slug: "privacy-policy", title: "Old", content: "old text" });
    expect(old.format).toBeUndefined();

    const created = await request(app)
      .post("/api/admin/pages")
      .set("Authorization", auth)
      .send({ slug: "refund-policy", title: "Refund Policy", content: "<p>Hi</p>" });
    expect(created.body.data.format).toBe("html");

    const updated = await request(app)
      .patch(`/api/admin/pages/${old._id}`)
      .set("Authorization", auth)
      .send({ content: "<p>New</p>" });
    expect(updated.body.data.format).toBe("html");

    // A title-only change doesn't vouch for old content.
    const other = await Page.create({ slug: "terms-and-conditions", title: "T", content: "x" });
    const renamed = await request(app)
      .patch(`/api/admin/pages/${other._id}`)
      .set("Authorization", auth)
      .send({ title: "Terms", format: "html" });
    expect(renamed.body.data.format).toBeUndefined();
  });

  it("accepts an update with no JSON body, and drops the html mark when content stops being text", async () => {
    const page = await Page.create({ slug: "faq", title: "FAQ", content: "<p>x</p>", format: "html" });
    const empty = await request(app).patch(`/api/admin/pages/${page._id}`).set("Authorization", auth);
    expect(empty.status).toBe(200);
    const res = await request(app)
      .patch(`/api/admin/pages/${page._id}`)
      .set("Authorization", auth)
      .send({ content: { blocks: [] } });
    expect(res.status).toBe(200);
    expect((await Page.findById(page._id)).format).toBeUndefined();
  });

  it("leaves non-string content alone", async () => {
    const page = await Page.create({ slug: "blocks", title: "Blocks" });
    const res = await request(app)
      .patch(`/api/admin/pages/${page._id}`)
      .set("Authorization", auth)
      .send({ content: { blocks: [] } });
    expect(res.status).toBe(200);
    expect(res.body.data.content).toEqual({ blocks: [] });
  });
});
