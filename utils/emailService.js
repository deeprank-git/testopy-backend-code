import nodemailer from 'nodemailer';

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
 * Send password reset OTP email
 * @param {string} email - User's email address
 * @param {string} otp - 6-digit one-time code
 * @returns {Promise<Object>} - Nodemailer response
 */
export const sendPasswordResetOtpEmail = async (email, otp) => {
  const htmlContent = `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background-color: #007bff; color: white; padding: 20px; border-radius: 5px 5px 0 0; }
          .content { background-color: #f9f9f9; padding: 20px; border-radius: 0 0 5px 5px; }
          .otp { display: inline-block; background-color: #fff; color: #007bff; font-size: 32px; font-weight: bold; letter-spacing: 8px; padding: 16px 24px; border-radius: 5px; margin: 20px 0; border: 1px dashed #007bff; }
          .footer { margin-top: 20px; font-size: 12px; color: #666; text-align: center; }
          .warning { background-color: #fff3cd; border: 1px solid #ffc107; padding: 10px; border-radius: 5px; margin-top: 20px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Password Reset Request</h1>
          </div>
          <div class="content">
            <p>Hello,</p>
            <p>We received a request to reset your password. Use the code below to continue:</p>

            <div class="otp">${otp}</div>

            <p><strong>This code expires in 10 minutes.</strong></p>

            <div class="warning">
              <p><strong>⚠️ Security Notice:</strong></p>
              <p>If you did not request a password reset, please ignore this email or contact our support team immediately. Never share this code with anyone.</p>
            </div>

            <p>Best regards,<br>The Testopy Team</p>
          </div>
          <div class="footer">
            <p>© 2026 Testopy. All rights reserved.</p>
            <p>This is an automated email. Please do not reply.</p>
          </div>
        </div>
      </body>
    </html>
  `;

  const textContent = `
    Password Reset Request

    Hello,

    We received a request to reset your password. Use this code to continue:

    ${otp}

    This code expires in 10 minutes.

    Security Notice:
    If you did not request a password reset, please ignore this email or contact our support team immediately. Never share this code with anyone.

    Best regards,
    The Testopy Team

    © 2026 Testopy. All rights reserved.
  `;

  try {
    const mailOptions = {
      from: process.env.EMAIL_FROM || process.env.GMAIL_USER || 'noreply@testopy.com',
      to: email,
      subject: 'Your Password Reset Code - Testopy',
      text: textContent,
      html: htmlContent,
    };

    const info = await getTransporter().sendMail(mailOptions);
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
  const htmlContent = `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background-color: #007bff; color: white; padding: 20px; border-radius: 5px 5px 0 0; }
          .content { background-color: #f9f9f9; padding: 20px; border-radius: 0 0 5px 5px; }
          .otp { display: inline-block; background-color: #fff; color: #007bff; font-size: 32px; font-weight: bold; letter-spacing: 8px; padding: 16px 24px; border-radius: 5px; margin: 20px 0; border: 1px dashed #007bff; }
          .footer { margin-top: 20px; font-size: 12px; color: #666; text-align: center; }
          .warning { background-color: #fff3cd; border: 1px solid #ffc107; padding: 10px; border-radius: 5px; margin-top: 20px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Verify Your Email</h1>
          </div>
          <div class="content">
            <p>Hello,</p>
            <p>Thanks for signing up for Testopy. Enter the code below to verify your email and create your account:</p>

            <div class="otp">${otp}</div>

            <p><strong>This code expires in ${minutes} minutes.</strong></p>

            <div class="warning">
              <p><strong>⚠️ Security Notice:</strong></p>
              <p>If you did not try to create a Testopy account, you can ignore this email. Never share this code with anyone.</p>
            </div>

            <p>Best regards,<br>The Testopy Team</p>
          </div>
          <div class="footer">
            <p>© 2026 Testopy. All rights reserved.</p>
            <p>This is an automated email. Please do not reply.</p>
          </div>
        </div>
      </body>
    </html>
  `;

  const textContent = `
    Verify Your Email

    Hello,

    Thanks for signing up for Testopy. Enter this code to verify your email and create your account:

    ${otp}

    This code expires in ${minutes} minutes.

    If you did not try to create a Testopy account, you can ignore this email. Never share this code with anyone.

    Best regards,
    The Testopy Team

    © 2026 Testopy. All rights reserved.
  `;

  try {
    const mailOptions = {
      from: process.env.EMAIL_FROM || process.env.GMAIL_USER || 'noreply@testopy.com',
      to: email,
      subject: 'Your Testopy Verification Code',
      text: textContent,
      html: htmlContent,
    };

    const info = await getTransporter().sendMail(mailOptions);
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
  const htmlContent = `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background-color: #28a745; color: white; padding: 20px; border-radius: 5px 5px 0 0; }
          .content { background-color: #f9f9f9; padding: 20px; border-radius: 0 0 5px 5px; }
          .button { display: inline-block; background-color: #28a745; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; margin: 20px 0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Welcome to Testopy!</h1>
          </div>
          <div class="content">
            <p>Thank you for signing up. Please confirm your email address by clicking the button below:</p>
            <a href="${confirmationUrl}" class="button">Confirm Email</a>
            <p>Best regards,<br>The Testopy Team</p>
          </div>
        </div>
      </body>
    </html>
  `;

  try {
    const mailOptions = {
      from: process.env.EMAIL_FROM || process.env.GMAIL_USER || 'noreply@testopy.com',
      to: email,
      subject: 'Confirm Your Email - Testopy',
      html: htmlContent,
    };

    const info = await getTransporter().sendMail(mailOptions);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('Error sending confirmation email:', error);
    throw error;
  }
};

const escapeHtml = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Tell the team a Contact Us message arrived. Reply-To is the sender, so
 * replying from the inbox answers them directly.
 * @param {string} to - The site's contact address
 * @param {{name: string, email: string, phone?: string, message: string}} msg
 */
export const sendContactNotificationEmail = async (to, msg) => {
  const phone = msg.phone || '—';
  const topic = msg.subject || '—';
  const text = `New Contact Us message\n\nName: ${msg.name}\nEmail: ${msg.email}\nPhone: ${phone}\nSubject: ${topic}\n\n${msg.message}\n`;
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px;">
      <h2>New Contact Us message</h2>
      <p><strong>Name:</strong> ${escapeHtml(msg.name)}<br>
         <strong>Email:</strong> ${escapeHtml(msg.email)}<br>
         <strong>Phone:</strong> ${escapeHtml(phone)}<br>
         <strong>Subject:</strong> ${escapeHtml(topic)}</p>
      <p style="white-space: pre-wrap; background: #f6f6f6; padding: 12px; border-radius: 6px;">${escapeHtml(msg.message)}</p>
    </div>`;

  try {
    const info = await getTransporter().sendMail({
      from: process.env.EMAIL_FROM || process.env.GMAIL_USER || 'noreply@testopy.com',
      to,
      replyTo: msg.email,
      subject: msg.subject ? `Contact Us: ${msg.subject} (${msg.name})` : `Contact Us: ${msg.name}`,
      text,
      html,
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
