import dns from 'node:dns/promises';
import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'tempmail.com',
  '10minutemail.com',
  'guerrillamail.com',
  'yopmail.com',
  'trashmail.com',
  'fakeinbox.com',
  'throwawaymail.com',
  'maildrop.cc',
  'dispostable.com',
  'getnada.com',
  'sharklasers.com',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'invalid',
  'localhost',
]);

/**
 * Validates that an email address has a valid domain, is not disposable,
 * and actually resolves DNS MX (mail exchanger) records so fake emails like
 * `nitesh1234@something` are rejected upfront.
 */
export async function validateDeliverableEmail(email, options = {}) {
  const { resolveMxFn = dns.resolveMx, allowTestDomain = false } = options;

  if (!email || typeof email !== 'string') {
    const err = new Error('A valid email address is required.');
    err.statusCode = 400;
    throw err;
  }

  const normalized = email.trim().toLowerCase();
  const atIdx = normalized.lastIndexOf('@');
  if (atIdx <= 0 || atIdx === normalized.length - 1) {
    const err = new Error('Please enter a valid email address.');
    err.statusCode = 400;
    throw err;
  }

  const domain = normalized.slice(atIdx + 1);
  if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.')) {
    const err = new Error(`Email domain "${domain}" is invalid. Please enter a real email address.`);
    err.statusCode = 400;
    throw err;
  }

  // Test-only bypass ONLY for synthetic `.test` addresses during automated vitest runs
  if (process.env.NODE_ENV === 'test' && (allowTestDomain || domain.endsWith('.test'))) {
    return normalized;
  }

  if (DISPOSABLE_DOMAINS.has(domain) || domain.endsWith('.invalid') || domain.endsWith('.local')) {
    const err = new Error('Disposable or placeholder email addresses are not allowed. Please use a real email.');
    err.statusCode = 400;
    throw err;
  }

  let mxRecords = [];
  try {
    mxRecords = await resolveMxFn(domain);
  } catch {
    mxRecords = [];
  }

  if (!Array.isArray(mxRecords) || mxRecords.length === 0) {
    const err = new Error(
      `Email domain "${domain}" cannot receive emails (no mail server found). Please use a valid email address.`
    );
    err.statusCode = 400;
    throw err;
  }

  return normalized;
}

export function isEmailDeliveryConfigured() {
  return Boolean(env.RESEND_API_KEY || (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS));
}

function buildVerificationEmailHtml({ name, code, verifyUrl }) {
  return `
  <div style="font-family:Inter,system-ui,-apple-system,sans-serif;background:#f8fafc;padding:32px 16px;color:#0f172a;">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:32px;">
      <div style="font-size:20px;font-weight:700;letter-spacing:-0.02em;margin-bottom:8px;">
        Revise<span style="color:#2563eb;">X</span>
      </div>
      <h1 style="font-size:18px;font-weight:700;margin:16px 0 8px;">Verify your email address</h1>
      <p style="font-size:14px;color:#475569;line-height:1.6;margin:0 0 20px;">
        Hi ${name || 'there'}, thanks for signing up for ReviseX. Enter the 6-digit verification code below or click the button to activate your account.
      </p>
      <div style="background:#f1f5f9;border:1px solid #cbd5e1;border-radius:12px;padding:16px;text-align:center;margin:0 0 20px;">
        <div style="font-size:11px;font-weight:600;color:#64748b;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:6px;">
          Verification Code
        </div>
        <div style="font-size:28px;font-weight:700;letter-spacing:0.25em;color:#0f172a;font-family:monospace;">
          ${code}
        </div>
      </div>
      <div style="text-align:center;margin-bottom:20px;">
        <a href="${verifyUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;padding:12px 24px;border-radius:10px;">
          Verify Email Address
        </a>
      </div>
      <p style="font-size:12px;color:#64748b;line-height:1.5;margin:0;">
        This code expires in 15 minutes. If you didn&apos;t create a ReviseX account, you can safely ignore this email.
      </p>
    </div>
  </div>`;
}

export async function sendVerificationEmail({ to, name, code, verifyUrl }) {
  const subject = `${code} is your ReviseX verification code`;
  const html = buildVerificationEmailHtml({ name, code, verifyUrl });
  const text = `Hi ${name || 'there'},\n\nYour ReviseX verification code is: ${code}\nOr verify directly: ${verifyUrl}\n\nThis code expires in 15 minutes.`;

  if (env.RESEND_API_KEY) {
    const from = env.EMAIL_FROM || 'ReviseX <onboarding@resend.dev>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Email provider rejected delivery (${res.status}): ${body}`);
    }
    return { delivered: true, provider: 'resend' };
  }

  if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) {
    const port = Number(env.SMTP_PORT || 587);
    const secure = env.SMTP_SECURE === 'true' || port === 465;
    const transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port,
      secure,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
    const from = env.EMAIL_FROM || `ReviseX <${env.SMTP_USER}>`;
    await transporter.sendMail({ from, to, subject, text, html });
    return { delivered: true, provider: 'smtp' };
  }

  if (env.NODE_ENV === 'test') {
    return { delivered: false, provider: 'test-capture' };
  }

  const err = new Error(
    'Email verification delivery is not configured on the server yet (missing SMTP_* or RESEND_API_KEY). Please sign in with Google or configure SMTP/Resend credentials.'
  );
  err.statusCode = 503;
  err.code = 'EMAIL_DELIVERY_NOT_CONFIGURED';
  throw err;
}
