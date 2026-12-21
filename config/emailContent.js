// config/emailContent.js
//
// Editable text slots for transactional emails (admin CMS → Emails). The HTML
// layout, the footer and the OTP/link box stay in utils/emailService.js, so a
// code or link can never be edited out. {{name}} placeholders listed in
// `placeholders` are allowed in any slot; anything else is rejected on save.
// Slots are plain text: a new line becomes a line break in the email.
//
// Defaults are the text the emails used before the CMS (the HTML version's
// wording; the plain-text version now uses the same words).
const SIGN_OFF = "Best regards,\nThe Testopy Team";

export const EMAIL_SECTIONS = {
  "email.signupOtp": {
    label: "Sign-up verification code",
    description: "Sent when someone signs up, with the code that verifies their email.",
    placeholders: ["minutes"],
    fields: {
      subject: { label: "Subject", default: "Your Testopy Verification Code" },
      heading: { label: "Heading", default: "Verify Your Email" },
      greeting: { label: "Greeting", default: "Hello," },
      intro: {
        label: "Intro (above the code)",
        default:
          "Thanks for signing up for Testopy. Enter the code below to verify your email and create your account:",
      },
      expiry: { label: "Expiry line", default: "This code expires in {{minutes}} minutes." },
      noticeTitle: { label: "Security notice: title", default: "⚠️ Security Notice:" },
      notice: {
        label: "Security notice",
        default:
          "If you did not try to create a Testopy account, you can ignore this email. Never share this code with anyone.",
      },
      signOff: { label: "Sign-off", default: SIGN_OFF },
    },
  },
  "email.passwordResetOtp": {
    label: "Password reset code",
    description: "Sent from Forgot Password, with the code that lets the user set a new password.",
    placeholders: ["minutes"],
    fields: {
      subject: { label: "Subject", default: "Your Password Reset Code - Testopy" },
      heading: { label: "Heading", default: "Password Reset Request" },
      greeting: { label: "Greeting", default: "Hello," },
      intro: {
        label: "Intro (above the code)",
        default: "We received a request to reset your password. Use the code below to continue:",
      },
      expiry: { label: "Expiry line", default: "This code expires in {{minutes}} minutes." },
      noticeTitle: { label: "Security notice: title", default: "⚠️ Security Notice:" },
      notice: {
        label: "Security notice",
        default:
          "If you did not request a password reset, please ignore this email or contact our support team immediately. Never share this code with anyone.",
      },
      signOff: { label: "Sign-off", default: SIGN_OFF },
    },
  },
  "email.confirmation": {
    label: "Email confirmation link",
    description: "A confirm-your-email message with a button (not sent by the site at the moment).",
    placeholders: [],
    fields: {
      subject: { label: "Subject", default: "Confirm Your Email - Testopy" },
      heading: { label: "Heading", default: "Welcome to Testopy!" },
      intro: {
        label: "Intro (above the button)",
        default:
          "Thank you for signing up. Please confirm your email address by clicking the button below:",
      },
      button: { label: "Button", default: "Confirm Email" },
      signOff: { label: "Sign-off", default: SIGN_OFF },
    },
  },
  "email.contactNotification": {
    label: "Contact Us notification (to the team)",
    description:
      "Sent to the site's contact address when someone sends a Contact Us message. Replying answers the sender.",
    placeholders: ["name", "subject"],
    fields: {
      subject: {
        label: "Subject",
        help: "When the sender picked a subject.",
        default: "Contact Us: {{subject}} ({{name}})",
      },
      subjectNoTopic: {
        label: "Subject (no subject picked)",
        default: "Contact Us: {{name}}",
      },
      heading: { label: "Heading", default: "New Contact Us message" },
    },
  },
};

export const isEmailKey = (key) => typeof key === "string" && key.startsWith("email.");
