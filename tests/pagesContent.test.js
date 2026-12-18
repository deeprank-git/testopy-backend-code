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
