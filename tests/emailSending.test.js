// tests/emailSending.test.js — emails use the CMS text (admin CMS → Emails),
// saves are validated, and the admin preview renders the real email.
import { jest } from "@jest/globals";
import mongoose from "mongoose";

const sendMail = jest.fn(async () => ({ messageId: "m1" }));
jest.unstable_mockModule("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail, verify: async () => true }) },
}));

const { default: request } = await import("supertest");
const { default: app } = await import("../app.js");
const { connectTestDb, disconnectTestDb, clearTestDb } = await import("./testDb.js");
const { default: User } = await import("../models/Users.js");
const { default: SiteContent } = await import("../models/SiteContent.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const { clearContentCache } = await import("../utils/siteContentStore.js");
const { sendSignupOtpEmail, sendPasswordResetOtpEmail, sendContactNotificationEmail } = await import(
  "../utils/emailService.js"
);

let auth;
beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  sendMail.mockClear();
  const admin = await User.create({
    email: `admin-${new mongoose.Types.ObjectId()}@example.com`,
    password: "Passw0rd!",
    role: "admin",
  });
  auth = `Bearer ${generateToken(admin._id.toString(), admin.role)}`;
});
afterEach(async () => {
  await clearTestDb();
  clearContentCache();
});

const lastMail = () => sendMail.mock.calls.at(-1)[0];

describe("sending", () => {
  it("sends the built-in sign-up email with the code and minutes", async () => {
    await sendSignupOtpEmail("a@b.co", "654321", 15);
    const m = lastMail();
    expect(m.subject).toBe("Your Testopy Verification Code");
    expect(m.html).toContain('<div class="otp">654321</div>');
    expect(m.html).toContain("This code expires in 15 minutes.");
    expect(m.html).toContain("Best regards,<br>The Testopy Team");
    expect(m.text).toContain("654321");
    expect(m.text).toContain("This code expires in 15 minutes.");
  });

  it("uses a saved subject and text, escaped in the HTML", async () => {
    await SiteContent.create({
      key: "email.passwordResetOtp",
      data: { subject: "Reset code <inside>", intro: "Use this & go:\nnow" },
    });
    await sendPasswordResetOtpEmail("a@b.co", "111222");
    const m = lastMail();
    expect(m.subject).toBe("Reset code <inside>");
    expect(m.html).toContain("Use this &amp; go:<br>now");
    expect(m.html).toContain('<div class="otp">111222</div>');
    expect(m.text).toContain("Use this & go:\nnow");
  });

  it("fills the contact notification subject either way, escaping the sender's text", async () => {
    await sendContactNotificationEmail("team@x.co", { name: "Ana", email: "ana@x.co", message: "<hi>" });
    expect(lastMail().subject).toBe("Contact Us: Ana");
    expect(lastMail().html).toContain("&lt;hi&gt;");
    await sendContactNotificationEmail("team@x.co", {
      name: "Ana",
      email: "ana@x.co",
      subject: "Login",
      message: "x",
    });
    expect(lastMail().subject).toBe("Contact Us: Login (Ana)");
    expect(lastMail().replyTo).toBe("ana@x.co");
  });
});

describe("admin", () => {
  const put = (key, data) =>
    request(app).put(`/api/admin/content/${key}`).set("Authorization", auth).send({ data });

  it("rejects unknown placeholders and unknown email sections", async () => {
    const bad = await put("email.signupOtp", { expiry: "In {{mins}} minutes" });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toContain("{{mins}}");
    expect((await put("email.nope", { subject: "x" })).status).toBe(400);
  });

  it("saves known slots only", async () => {
    const res = await put("email.signupOtp", { subject: "Hi", extra: "dropped" });
    expect(res.status).toBe(200);
    expect(res.body.data.data).toEqual({ subject: "Hi" });
  });

  it("lists the email sections with their defaults and placeholders", async () => {
    const res = await request(app).get("/api/admin/content/emails").set("Authorization", auth);
    expect(res.status).toBe(200);
    expect(res.body.data["email.signupOtp"].placeholders).toEqual(["minutes"]);
    expect(res.body.data["email.signupOtp"].fields.subject.default).toBe("Your Testopy Verification Code");
  });

  it("previews unsaved text with sample values, and flags unknown placeholders", async () => {
    const res = await request(app)
      .post("/api/admin/content/emails/email.signupOtp/preview")
      .set("Authorization", auth)
      .send({ data: { heading: "Check {{otp}}" } });
    expect(res.status).toBe(200);
    expect(res.body.data.html).toContain("123456");
    expect(res.body.data.subject).toBe("Your Testopy Verification Code");
    expect(res.body.data.unknownPlaceholders).toEqual(["otp"]);
    const missing = await request(app)
      .post("/api/admin/content/emails/email.nope/preview")
      .set("Authorization", auth)
      .send({ data: {} });
    expect(missing.status).toBe(404);
  });

  it("is admin-only", async () => {
    expect((await request(app).get("/api/admin/content/emails")).status).toBe(401);
  });
});
