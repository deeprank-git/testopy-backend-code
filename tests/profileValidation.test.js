import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import generateToken from "../utils/generateToken.js";
import { validateProfileFields } from "../utils/profileFields.js";

const createStudent = (extra = {}) =>
  User.create({
    email: `s-${new mongoose.Types.ObjectId()}@example.com`,
    password: "Passw0rd!",
    role: "student",
    name: "Asha",
    ...extra,
  });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;
const updateMe = (user, fields) => {
  const req = request(app).put("/api/users/me").set("Authorization", bearer(user));
  Object.entries(fields).forEach(([k, v]) => req.field(k, v));
  return req;
};

describe("validateProfileFields", () => {
  it("cleans the fields that were sent and ignores absent ones", () => {
    expect(
      validateProfileFields({
        name: "  Asha Rao ",
        email: " Asha@Example.COM ",
        mobile: "+91 98765-43210",
        username: "Asha_Rao",
        city: "São Paulo",
      }),
    ).toEqual({
      fields: {
        name: "Asha Rao",
        email: "asha@example.com",
        mobile: "9876543210",
        username: "asha_rao",
        city: "São Paulo",
      },
    });
    expect(validateProfileFields({})).toEqual({ fields: {} });
  });

  it("allows clearing optional fields", () => {
    expect(
      validateProfileFields({ mobile: "", username: "", address: "", city: "", country: "" }),
    ).toEqual({ fields: { mobile: "", username: "", address: "", city: "", country: "" } });
  });

  it.each([
    [{ name: "   " }, /full name/],
    [{ name: "a".repeat(101) }, /100/],
    [{ email: "" }, /email/],
    [{ email: "not-an-email" }, /valid email/],
    [{ mobile: "12345" }, /10-digit/],
    [{ mobile: "5876543210" }, /10-digit/],
    [{ username: "ab" }, /3–30/],
    [{ username: "has space" }, /3–30/],
    [{ address: "x".repeat(201) }, /200/],
    [{ city: "Delhi1" }, /City/],
    [{ country: "x".repeat(61) }, /60/],
    [{ name: ["a", "b"] }, /text/],
  ])("refuses %j", (body, message) => {
    expect(validateProfileFields(body).error).toMatch(message);
  });
});

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

describe("PUT /users/me field validation", () => {
  it("rejects an invalid field and saves nothing", async () => {
    const user = await createStudent({ city: "Pune" });
    const res = await updateMe(user, { city: "Mumbai", mobile: "123" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/10-digit/);
    expect((await User.findById(user._id)).city).toBe("Pune");
  });

  it("saves normalised values", async () => {
    const user = await createStudent();
    const res = await updateMe(user, { mobile: "098765 43210", username: "Asha.R" });
    expect(res.status).toBe(200);
    expect(res.body.data.mobile).toBe("9876543210");
    expect(res.body.data.username).toBe("asha.r");
  });

  it("removing a username unsets it, so several users can have none", async () => {
    const a = await createStudent({ username: "first" });
    const b = await createStudent({ username: "second" });
    expect((await updateMe(a, { username: "" })).status).toBe(200);
    expect((await updateMe(b, { username: "" })).status).toBe(200);
    expect((await User.findById(a._id)).username).toBeUndefined();
  });

  it("reports a username that is already taken", async () => {
    await createStudent({ username: "taken" });
    const user = await createStudent();
    const res = await updateMe(user, { username: "Taken" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/username already taken/);
  });
});
