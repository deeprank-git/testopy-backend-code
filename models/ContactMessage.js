// models/ContactMessage.js
//
// A message sent from the public Contact Us page. Anyone can submit one
// (no login); admins read and triage them under /admin-dashboard/messages.

import mongoose from "mongoose";

export const CONTACT_STATUSES = ["new", "read", "resolved"];

const contactMessageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 200 },
    phone: { type: String, trim: true, default: "", maxlength: 20 },
    // Optional topic picked on the Contact Us form (shown in the admin list).
    subject: { type: String, trim: true, default: "", maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 5000 },
    status: { type: String, enum: CONTACT_STATUSES, default: "new" },
  },
  { timestamps: true }
);

export default mongoose.model("ContactMessage", contactMessageSchema);
