// controllers/contactController.js

import ContactMessage, { CONTACT_STATUSES } from "../models/ContactMessage.js";
import Setting from "../models/Setting.js";
import { sendContactNotificationEmail } from "../utils/emailService.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9\s()-]{7,20}$/;

const str = (v) => (typeof v === "string" ? v.trim() : "");

// ✅ POST /api/contact — public Contact Us form
export const submitContactMessage = async (req, res) => {
  try {
    // Honeypot: the form has a hidden "website" input real people never fill.
    // Pretend success so bots don't learn to skip it.
    if (str(req.body?.website)) {
      return res.status(201).json({ success: true, message: "Message sent" });
    }

    const name = str(req.body?.name);
    const email = str(req.body?.email).toLowerCase();
    const phone = str(req.body?.phone);
    const subject = str(req.body?.subject);
    const message = str(req.body?.message);

    const fail = (msg) => res.status(400).json({ success: false, message: msg });
    if (!name) return fail("Name is required");
    if (name.length > 100) return fail("Name must be at most 100 characters");
    if (!email) return fail("Email is required");
    if (!EMAIL_RE.test(email) || email.length > 200) return fail("Please enter a valid email");
    if (phone && !PHONE_RE.test(phone)) return fail("Please enter a valid phone number");
    if (subject.length > 200) return fail("Subject must be at most 200 characters");
    if (!message) return fail("Message is required");
    if (message.length > 5000) return fail("Message must be at most 5000 characters");

    const saved = await ContactMessage.create({ name, email, phone, subject, message });

    // Notify the team by email when a recipient is configured. Best effort:
    // the message is already stored, so a mail failure must not fail the request.
    const setting = await Setting.findOne().lean();
    const to = setting?.contactEmail?.trim() || process.env.CONTACT_NOTIFY_EMAIL;
    if (to) {
      sendContactNotificationEmail(to, saved).catch(() => {});
    }

    res.status(201).json({ success: true, message: "Message sent" });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error sending message", error: error.message });
  }
};

// ✅ GET /api/admin/contact-messages?status=
export const getContactMessages = async (req, res) => {
  try {
    const filter = {};
    if (CONTACT_STATUSES.includes(req.query.status)) filter.status = req.query.status;
    const messages = await ContactMessage.find(filter).sort({ createdAt: -1 });
    res.status(200).json({ success: true, count: messages.length, data: messages });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error fetching messages", error: error.message });
  }
};

// ✅ PATCH /api/admin/contact-messages/:id — { status }
export const updateContactMessage = async (req, res) => {
  try {
    const { status } = req.body ?? {};
    if (!CONTACT_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: `status must be one of ${CONTACT_STATUSES.join(", ")}` });
    }
    const msg = await ContactMessage.findByIdAndUpdate(req.params.id, { status }, { returnDocument: "after" });
    if (!msg) return res.status(404).json({ success: false, message: "Message not found" });
    res.status(200).json({ success: true, data: msg });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error updating message", error: error.message });
  }
};

// ✅ DELETE /api/admin/contact-messages/:id
export const deleteContactMessage = async (req, res) => {
  try {
    const msg = await ContactMessage.findByIdAndDelete(req.params.id);
    if (!msg) return res.status(404).json({ success: false, message: "Message not found" });
    res.status(200).json({ success: true, message: "Message deleted" });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error deleting message", error: error.message });
  }
};
