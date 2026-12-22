import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import ContactMessage from "../models/ContactMessage.js";
import generateToken from "../utils/generateToken.js";

const createUser = (role) =>
  User.create({
    email: `${role}-${new mongoose.Types.ObjectId()}@example.com`,
    password: "Passw0rd!",
    role,
  });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;

const valid = { name: "Asha Rao", email: "asha@example.com", phone: "+91 98765 43210", message: "When is the next SSC mock?" };

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

describe("POST /api/contact", () => {
  it("stores a message without logging in", async () => {
    const res = await request(app).post("/api/contact").send(valid);
    expect(res.status).toBe(201);
    const saved = await ContactMessage.findOne();
    expect(saved).toMatchObject({ ...valid, status: "new" });
  });

  it("stores the optional subject", async () => {
    const res = await request(app).post("/api/contact").send({ ...valid, subject: "Mock tests" });
    expect(res.status).toBe(201);
    expect((await ContactMessage.findOne()).subject).toBe("Mock tests");
  });

  it("rejects a subject over 200 characters", async () => {
    const res = await request(app).post("/api/contact").send({ ...valid, subject: "x".repeat(201) });
    expect(res.status).toBe(400);
  });

  it("accepts a message without a phone number", async () => {
    const { phone, ...rest } = valid;
    const res = await request(app).post("/api/contact").send(rest);
    expect(res.status).toBe(201);
    expect((await ContactMessage.findOne()).phone).toBe("");
  });

  it.each([
    ["name", { name: "  " }],
    ["email", { email: "" }],
    ["email", { email: "not-an-email" }],
    ["message", { message: "" }],
    ["phone", { phone: "call me maybe" }],
  ])("rejects a bad %s with 400", async (field, patch) => {
    const res = await request(app).post("/api/contact").send({ ...valid, ...patch });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(new RegExp(field, "i"));
    expect(await ContactMessage.countDocuments()).toBe(0);
  });

  it("silently drops submissions that fill the honeypot field", async () => {
    const res = await request(app).post("/api/contact").send({ ...valid, website: "spam.example" });
    expect(res.status).toBe(201);
    expect(await ContactMessage.countDocuments()).toBe(0);
  });
});

describe("/api/admin/contact-messages", () => {
  it("is admin only", async () => {
    const student = await createUser("student");
    expect((await request(app).get("/api/admin/contact-messages")).status).toBe(401);
    const res = await request(app).get("/api/admin/contact-messages").set("Authorization", bearer(student));
    expect(res.status).toBe(403);
  });

  it("lists newest first, updates status and deletes", async () => {
    const admin = await createUser("admin");
    const older = await ContactMessage.create({ ...valid, createdAt: new Date("2026-01-01") });
    await ContactMessage.create({ ...valid, name: "Newer" });

    const list = await request(app).get("/api/admin/contact-messages").set("Authorization", bearer(admin));
    expect(list.status).toBe(200);
    expect(list.body.data.map((m) => m.name)).toEqual(["Newer", "Asha Rao"]);

    const patched = await request(app)
      .patch(`/api/admin/contact-messages/${older._id}`)
      .set("Authorization", bearer(admin))
      .send({ status: "resolved" });
    expect(patched.status).toBe(200);
    expect(patched.body.data.status).toBe("resolved");

    const bad = await request(app)
      .patch(`/api/admin/contact-messages/${older._id}`)
      .set("Authorization", bearer(admin))
      .send({ status: "bogus" });
    expect(bad.status).toBe(400);

    const del = await request(app).delete(`/api/admin/contact-messages/${older._id}`).set("Authorization", bearer(admin));
    expect(del.status).toBe(200);
    expect(await ContactMessage.countDocuments()).toBe(1);
  });
});
