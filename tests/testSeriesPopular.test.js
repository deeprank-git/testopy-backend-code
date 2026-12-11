import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Category from "../models/Category.js";
import generateToken from "../utils/generateToken.js";

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

describe("test-series isPopular", () => {
  let admin;
  let category;
  const bearer = (u) => `Bearer ${generateToken(u._id.toString(), u.role)}`;

  beforeEach(async () => {
    admin = await User.create({
      email: `admin-${new mongoose.Types.ObjectId()}@example.com`,
      password: "Passw0rd!",
      role: "admin",
    });
    category = await Category.create({ name: "SSC" });
  });

  it("defaults to false, is set from the multipart admin form, and is public", async () => {
    const created = await request(app)
      .post("/api/admin/test-series")
      .set("Authorization", bearer(admin))
      .field("name", "SSC CGL")
      .field("category", String(category._id))
      .field("isPublished", "true");
    expect(created.status).toBe(201);
    expect(created.body.data.isPopular).toBe(false);

    const id = created.body.data._id;
    const marked = await request(app)
      .patch(`/api/admin/test-series/${id}`)
      .set("Authorization", bearer(admin))
      .field("isPopular", "true");
    expect(marked.status).toBe(200);
    expect(marked.body.data.isPopular).toBe(true);

    const publicList = await request(app).get("/api/test-series");
    expect(publicList.status).toBe(200);
    expect(publicList.body.data.find((s) => s._id === id).isPopular).toBe(true);

    const unmarked = await request(app)
      .patch(`/api/admin/test-series/${id}`)
      .set("Authorization", bearer(admin))
      .field("isPopular", "false");
    expect(unmarked.body.data.isPopular).toBe(false);
  });
});
