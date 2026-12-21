// utils/emailTemplates.js
//
// Each build*Email(t, vars) returns { subject, html, text }. `t` is the
// email's text slots (admin CMS → Emails, config/emailContent.js); the layout,
// footer and the OTP/link box are fixed here so they can't be edited out.
// utils/emailService.js sends them; the admin preview (contentController)
// renders them with sample values. Kept apart from emailService.js so the
// preview doesn't load the mail transport (and tests can mock sending).
import { escapeHtml, renderPlaceholders } from './emailContent.js';

const html = (text, vars) => renderPlaceholders(text, vars, { html: true });
const plain = (text, vars) => renderPlaceholders(text, vars);

const OTP_STYLES = `
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background-color: #007bff; color: white; padding: 20px; border-radius: 5px 5px 0 0; }
          .content { background-color: #f9f9f9; padding: 20px; border-radius: 0 0 5px 5px; }
          .otp { display: inline-block; background-color: #fff; color: #007bff; font-size: 32px; font-weight: bold; letter-spacing: 8px; padding: 16px 24px; border-radius: 5px; margin: 20px 0; border: 1px dashed #007bff; }
          .footer { margin-top: 20px; font-size: 12px; color: #666; text-align: center; }
          .warning { background-color: #fff3cd; border: 1px solid #ffc107; padding: 10px; border-radius: 5px; margin-top: 20px; }`;

/** The two code emails (sign-up, password reset) share one layout. vars: { otp, minutes }. */
const buildOtpEmail = (t, vars) => {
  const otp = escapeHtml(vars.otp);
  return {
    subject: plain(t.subject, vars),
    html: `
    <!DOCTYPE html>
    <html>
      <head>
        <style>${OTP_STYLES}
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>${html(t.heading, vars)}</h1>
          </div>
          <div class="content">
            <p>${html(t.greeting, vars)}</p>
            <p>${html(t.intro, vars)}</p>

            <div class="otp">${otp}</div>

            <p><strong>${html(t.expiry, vars)}</strong></p>

            <div class="warning">
              <p><strong>${html(t.noticeTitle, vars)}</strong></p>
              <p>${html(t.notice, vars)}</p>
            </div>

            <p>${html(t.signOff, vars)}</p>
          </div>
          <div class="footer">
            <p>© 2026 Testopy. All rights reserved.</p>
            <p>This is an automated email. Please do not reply.</p>
          </div>
        </div>
      </body>
    </html>
  `,
    text: [
      plain(t.heading, vars),
      plain(t.greeting, vars),
      plain(t.intro, vars),
      String(vars.otp),
      plain(t.expiry, vars),
      `${plain(t.noticeTitle, vars)}\n${plain(t.notice, vars)}`,
      plain(t.signOff, vars),
      '© 2026 Testopy. All rights reserved.',
    ].join('\n\n'),
  };
};

export const buildSignupOtpEmail = buildOtpEmail;
export const buildPasswordResetOtpEmail = buildOtpEmail;

/** vars: { confirmationUrl } */
export const buildConfirmationEmail = (t, vars) => ({
  subject: plain(t.subject, vars),
  html: `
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
            <h1>${html(t.heading, vars)}</h1>
          </div>
          <div class="content">
            <p>${html(t.intro, vars)}</p>
            <a href="${escapeHtml(vars.confirmationUrl)}" class="button">${html(t.button, vars)}</a>
            <p>${html(t.signOff, vars)}</p>
          </div>
        </div>
      </body>
    </html>
  `,
  text: [
    plain(t.heading, vars),
    plain(t.intro, vars),
    `${plain(t.button, vars)}: ${vars.confirmationUrl}`,
    plain(t.signOff, vars),
  ].join('\n\n'),
});

/** msg: { name, email, phone?, subject?, message } (the sender's own text is escaped). */
export const buildContactNotificationEmail = (t, msg) => {
  const phone = msg.phone || '—';
  const topic = msg.subject || '—';
  const vars = { name: msg.name, subject: msg.subject ?? '' };
  return {
    subject: plain(msg.subject ? t.subject : t.subjectNoTopic, vars),
    text: `${plain(t.heading, vars)}\n\nName: ${msg.name}\nEmail: ${msg.email}\nPhone: ${phone}\nSubject: ${topic}\n\n${msg.message}\n`,
    html: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px;">
      <h2>${html(t.heading, vars)}</h2>
      <p><strong>Name:</strong> ${escapeHtml(msg.name)}<br>
         <strong>Email:</strong> ${escapeHtml(msg.email)}<br>
         <strong>Phone:</strong> ${escapeHtml(phone)}<br>
         <strong>Subject:</strong> ${escapeHtml(topic)}</p>
      <p style="white-space: pre-wrap; background: #f6f6f6; padding: 12px; border-radius: 6px;">${escapeHtml(msg.message)}</p>
    </div>`,
  };
};

/** Builders by CMS key, for sending and for the admin preview. */
export const EMAIL_BUILDERS = {
  'email.signupOtp': buildSignupOtpEmail,
  'email.passwordResetOtp': buildPasswordResetOtpEmail,
  'email.confirmation': buildConfirmationEmail,
  'email.contactNotification': buildContactNotificationEmail,
};
