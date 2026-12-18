// A database that ran the first build of email-code sign-up has a plain
// (non-unique) "email_1" index on signupverifications, and maybe several
// pending sign-ups for one address. On such a database Mongoose's own index
// build fails at startup, and send-otp used to fail on every call with
// "An existing index has the same name as the requested index".
//
// The broken state is set up before the app is loaded, as on that server,
// so this file runs on its own.
import { jest } from "@jest/globals";
import mongoose from "mongoose";
import request from "supertest";
import { connectTestDb, disconnectTestDb } from "./testDb.js";

const sendSignupOtpEmail = jest.fn(async () => ({ success: true }));
jest.unstable_mockModule("../utils/emailService.js", () => ({
  sendSignupOtpEmail,
  sendPasswordResetOtpEmail: jest.fn(async () => ({ success: true })),
  sendContactNotificationEmail: jest.fn(async () => ({ success: true })),
  sendConfirmationEmail: jest.fn(async () => ({ success: true })),
  verifyEmailService: jest.fn(async () => true),
  default: {},
}));

let app;
let coll;
beforeAll(async () => {
  await connectTestDb();
  coll = mongoose.connection.db.collection("signupverifications");
  await coll.createIndex({ email: 1 }, { name: "email_1" });
  const pending = {
    email: "asha@example.com",
    mobile: "9876543210",
    passwordHash: "x",
    otpHash: "x",
    otpExpiresAt: new Date(0),
    resendAvailableAt: new Date(0),
    expiresAt: new Date(Date.now() + 60_000),
  };
  await coll.insertMany([
    { ...pending, verificationId: "old-1", createdAt: new Date(1000) },
    { ...pending, verificationId: "old-2", createdAt: new Date(2000) },
  ]);
  ({ default: app } = await import("../app.js"));
});
afterAll(disconnectTestDb);

const form = {
  name: "Asha Rao",
  email: "asha@example.com",
  mobile: "9876543210",
  password: "Passw0rd!",
  confirmPassword: "Passw0rd!",
  gender: "female",
  acceptTerms: true,
};

it("repairs the index on first use, and sign-up works", async () => {
  const res = await request(app).post("/api/auth/register/send-otp").send(form);
  expect(res.status).toBe(200);

  const emailIndex = (await coll.indexes()).find((i) => i.key.email === 1);
  expect(emailIndex.unique).toBe(true);
  expect(await coll.countDocuments({ email: "asha@example.com" })).toBe(1);

  const code = sendSignupOtpEmail.mock.calls.at(-1)[1];
  const done = await request(app)
    .post("/api/auth/register/verify-otp")
    .send({ email: res.body.email, otp: code, verificationId: res.body.verificationId });
  expect(done.status).toBe(201);
});
