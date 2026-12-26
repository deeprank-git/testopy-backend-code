import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import CurrentAffairs from "../models/CurrentAffairs.js";
import generateToken from "../utils/generateToken.js";

let auth;
let article;

const makeUser = async (role) => {
  const user = await User.create({
    email: `${role}-${new mongoose.Types.ObjectId()}@example.com`,
    password: "Passw0rd!",
    role,
  });
  return `Bearer ${generateToken(user._id.toString(), role)}`;
};
const list = async (query) => {
  const res = await request(app).get(`/api/current-affairs?page=1&${query}`).set("Authorization", auth);
  return { titles: res.body.data.map((a) => a.title).sort(), total: res.body.total };
};
const url = () => `/api/admin/current-affairs/${article._id}`;

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);
beforeEach(async () => {
  auth = await makeUser("admin");
  article = await CurrentAffairs.create({ title: "Budget", content: "Body", isPublished: true });
  await CurrentAffairs.create({ title: "Monsoon", content: "Body", isPublished: true });
});

it("archives, lists by isActive, and restores as a draft", async () => {
  expect((await request(app).delete(url()).set("Authorization", auth)).status).toBe(200);
  expect(await list("isActive=false")).toEqual({ titles: ["Budget"], total: 1 });
  expect(await list("isActive=true")).toEqual({ titles: ["Monsoon"], total: 1 });

  const restored = await request(app).patch(url()).set("Authorization", auth).send({ isActive: true });
  expect(restored.status).toBe(200);
  expect(restored.body.data).toMatchObject({ isActive: true, isPublished: false });
  expect((await list("isActive=true")).total).toBe(2);
});

it("does not let students list archived articles", async () => {
  await request(app).delete(url()).set("Authorization", auth);
  const res = await request(app).get("/api/current-affairs?isActive=false");
  expect(res.body.data.map((a) => a.title)).toEqual(["Monsoon"]);
});

it("deletes permanently, for admins only", async () => {
  const student = await makeUser("student");
  expect((await request(app).delete(`${url()}/permanent`).set("Authorization", student)).status).toBe(403);
  expect((await request(app).delete(`${url()}/permanent`).set("Authorization", auth)).status).toBe(200);
  expect(await CurrentAffairs.findById(article._id)).toBeNull();
  expect((await request(app).delete(`${url()}/permanent`).set("Authorization", auth)).status).toBe(404);
});
