import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import CurrentAffairs from "../models/CurrentAffairs.js";
import ContactMessage from "../models/ContactMessage.js";
import generateToken from "../utils/generateToken.js";

const createUser = (role) =>
  User.create({
    email: `${role}-${new mongoose.Types.ObjectId()}@example.com`,
    password: "Passw0rd!",
    role,
  });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;

const createArticles = (n, over = {}) =>
  CurrentAffairs.create(
    Array.from({ length: n }, (_, i) => ({
      title: `Article ${i + 1}`,
      content: "Body",
      date: new Date(Date.UTC(2026, 0, i + 1)),
      isPublished: true,
      isActive: true,
      ...over,
    })),
  );

beforeAll(async () => {
  await connectTestDb();
  await CurrentAffairs.syncIndexes(); // text index for ?q=
});
afterAll(disconnectTestDb);
afterEach(clearTestDb);

describe("GET /api/current-affairs?page= (admin paging)", () => {
  it("returns a page of articles, newest first, with total and pages", async () => {
    const admin = await createUser("admin");
    await createArticles(5);
    const res = await request(app)
      .get("/api/current-affairs?page=2&limit=2")
      .set("Authorization", bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 5, page: 2, pages: 3 });
    expect(res.body.data.map((a) => a.title)).toEqual(["Article 3", "Article 2"]);
  });

  it("includes drafts for admins and counts the filtered set", async () => {
    const admin = await createUser("admin");
    await createArticles(3);
    await createArticles(2, { isPublished: false });
    const all = await request(app).get("/api/current-affairs?page=1").set("Authorization", bearer(admin));
    expect(all.body.total).toBe(5);
    const drafts = await request(app)
      .get("/api/current-affairs?page=1&isPublished=false")
      .set("Authorization", bearer(admin));
    expect(drafts.body.total).toBe(2);
  });

  it("counts text-search matches, not every article", async () => {
    const admin = await createUser("admin");
    await createArticles(3);
    await CurrentAffairs.create({ title: "Monsoon session of Parliament", content: "Body", isActive: true, isPublished: true });
    const res = await request(app)
      .get("/api/current-affairs?page=1&q=parliament")
      .set("Authorization", bearer(admin));
    expect(res.body.total).toBe(1);
    expect(res.body.data[0].title).toMatch(/Parliament/);
  });

  it("keeps the old unpaged response when page is not given", async () => {
    await createArticles(3);
    const res = await request(app).get("/api/current-affairs?limit=2");
    expect(res.body.data).toHaveLength(2);
    expect(res.body.total).toBeUndefined();
  });
});

describe("GET /api/admin/analytics/overview new messages", () => {
  it("counts contact messages that are still new", async () => {
    const admin = await createUser("admin");
    await ContactMessage.create([
      { name: "A", email: "a@example.com", message: "hi" },
      { name: "B", email: "b@example.com", message: "hi", status: "read" },
    ]);
    const res = await request(app)
      .get("/api/admin/analytics/overview")
      .set("Authorization", bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data.moderation.newMessages).toBe(1);
  });
});
