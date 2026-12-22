import nodemailer from 'nodemailer';
import { emailDefaults, getEmailText } from './emailContent.js';
import { EMAIL_BUILDERS } from './emailTemplates.js';

const FROM = () => process.env.EMAIL_FROM || process.env.GMAIL_USER || 'noreply@testopy.com';

// Gmail SMTP — free, used for now. Requires a Google Account with 2FA enabled
// and an "App Password" (not the regular account password) in GMAIL_PASSWORD.
// Gmail SMTP has sending-rate limits and is flagged by some providers, so it
// should be swapped for a dedicated transactional email provider before
// this goes to production at any real volume.
let transporter;

// Built lazily on first use rather than at module load — GMAIL_USER/GMAIL_PASSWORD
// come from process.env, which depends on dotenv having already run. Reading them
// eagerly at import time ties correctness to import order (this module ends up
// loaded via routes -> controllers -> here, which can easily happen before
// dotenv.config() does); reading them on first send avoids that entirely.
const getTransporter = () => {
  if (!transporter) {
    const env = process.env;
    if (env.EMAIL_SERVICE === 'custom' || env.SMTP_HOST) {
      // GoDaddy mailbox (EMAIL_SERVICE="custom"): smtpout.secureserver.net,
      // port 465 (SSL), signing in with the full address and its password.
      // SMTP_HOST / SMTP_PORT override it for another SMTP server.
      const port = Number(env.SMTP_PORT) || 465;
      transporter = nodemailer.createTransport({
        host: env.SMTP_HOST || 'smtpout.secureserver.net',
        port,
        secure: port === 465,
        auth: {
          // GO_DADDY_EMAIl_USER is the spelling (typo) in the live .env.
          user:
            env.SMTP_USER ||
            env.GO_DADDY_EMAIL_USER ||
            env.GO_DADDY_EMAIl_USER ||
            env.GO_DADDY_EMAIL_FROM,
          pass: env.SMTP_PASSWORD || env.GO_DADDY_EMAIL_PASSWORD,
        },
      });
    } else {
      transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: process.env.GMAIL_USER,
          pass: process.env.GMAIL_PASSWORD,
        },
      });
    }
  }
  return transporter;
};

/**
 * The email to send, with the CMS text. If building with the saved text
 * fails, the default text is used (and the error logged), so codes always go out.
 */
const buildEmail = async (key, vars) => {
  const build = EMAIL_BUILDERS[key];
  try {
    return build(await getEmailText(key), vars);
  } catch (error) {
    console.error(`Email "${key}": building with saved text failed, using the defaults:`, error);
    return build(emailDefaults(key), vars);
  }
};

// ─── Sending ────────────────────────────────────────────────────────────────

/**
 * Send password reset OTP email
 * @param {string} email - User's email address
 * @param {string} otp - 6-digit one-time code
 * @param {number} minutes - How long the code stays valid
 * @returns {Promise<Object>} - Nodemailer response
 */
export const sendPasswordResetOtpEmail = async (email, otp, minutes = 10) => {
  try {
    const { subject, html: htmlContent, text } = await buildEmail('email.passwordResetOtp', { otp, minutes });
    const info = await getTransporter().sendMail({ from: FROM(), to: email, subject, text, html: htmlContent });
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('Error sending password reset OTP email:', error);
    throw error;
  }
};

/**
 * Send the sign-up email verification code. Goes out from the same
 * env-configured mailbox (EMAIL_FROM over the transporter above) as the
 * password reset code.
 * @param {string} email - Address being verified
 * @param {string} otp - 6-digit one-time code
 * @param {number} minutes - How long the code stays valid
 * @returns {Promise<Object>} - Nodemailer response
 */
export const sendSignupOtpEmail = async (email, otp, minutes = 10) => {
  try {
    const { subject, html: htmlContent, text } = await buildEmail('email.signupOtp', { otp, minutes });
    const info = await getTransporter().sendMail({ from: FROM(), to: email, subject, text, html: htmlContent });
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('Error sending sign-up OTP email:', error);
    throw error;
  }
};

/**
 * Send account confirmation email (for future use)
 * @param {string} email - User's email address
 * @param {string} confirmationUrl - Full confirmation URL
 * @returns {Promise<Object>} - Nodemailer response
 */
export const sendConfirmationEmail = async (email, confirmationUrl) => {
  try {
    const { subject, html: htmlContent, text } = await buildEmail('email.confirmation', { confirmationUrl });
    const info = await getTransporter().sendMail({ from: FROM(), to: email, subject, text, html: htmlContent });
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('Error sending confirmation email:', error);
    throw error;
  }
};

/**
 * Tell the team a Contact Us message arrived. Reply-To is the sender, so
 * replying from the inbox answers them directly.
 * @param {string} to - The site's contact address
 * @param {{name: string, email: string, phone?: string, message: string}} msg
 */
export const sendContactNotificationEmail = async (to, msg) => {
  try {
    const { subject, html: htmlContent, text } = await buildEmail('email.contactNotification', msg);
    const info = await getTransporter().sendMail({
      from: FROM(),
      to,
      replyTo: msg.email,
      subject,
      text,
      html: htmlContent,
    });
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('Error sending contact notification email:', error);
    throw error;
  }
};

/**
 * Verify email service is working (useful for health checks)
 * @returns {Promise<boolean>} - true if service is working
 */
export const verifyEmailService = async () => {
  try {
    await getTransporter().verify();
    return true;
  } catch (error) {
    console.error('Email service verification failed:', error);
    return false;
  }
};

export default {
  sendPasswordResetOtpEmail,
  sendSignupOtpEmail,
  sendConfirmationEmail,
  sendContactNotificationEmail,
  verifyEmailService,
};
