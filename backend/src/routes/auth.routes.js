import crypto from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { User } from '../models/User.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { env } from '../config/env.js';
import {
  isEmailDeliveryConfigured,
  sendVerificationEmail,
  validateDeliverableEmail,
} from '../services/emailService.js';

const router = express.Router();

let googleVerifierOverride = null;
export function setGoogleVerifierForTest(fn) {
  googleVerifierOverride = fn;
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function setAuthCookie(res, token) {
  res.cookie('revisex_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Please enter a valid email address').toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const verifyEmailSchema = z.union([
  z.object({
    email: z.string().trim().email().toLowerCase(),
    code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
  }),
  z.object({
    token: z.string().trim().min(16),
  }),
]);

const resendSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

const googleAuthSchema = z.object({
  credential: z.string().min(10, 'Google credential token is required'),
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  profileImage: z.string().max(1000).optional(),
});

const forgotSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
});

const resetSchema = z.object({
  token: z.string().min(10),
  password: z.string().min(8).max(128),
});

router.get('/config', (_req, res) => {
  res.json({
    googleEnabled: Boolean(env.GOOGLE_CLIENT_ID),
    googleClientId: env.GOOGLE_CLIENT_ID || null,
    emailVerificationRequired: true,
    emailDeliveryConfigured: isEmailDeliveryConfigured(),
  });
});

router.post('/register', authLimiter, validateBody(registerSchema), async (req, res, next) => {
  try {
    const { name, email: rawEmail, password } = req.validatedBody;
    const email = await validateDeliverableEmail(rawEmail);

    const existing = await User.findOne({ email });
    if (existing && existing.emailVerified !== false) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const code = String(crypto.randomInt(100000, 1000000));
    const rawToken = crypto.randomBytes(24).toString('hex');
    const verificationExpiresAt = new Date(Date.now() + 15 * 60 * 1000);

    let user;
    const isNewUser = !existing;
    if (existing) {
      existing.name = name;
      existing.passwordHash = passwordHash;
      existing.authProvider = 'local';
      existing.emailVerified = false;
      existing.verificationCodeHash = sha256(code);
      existing.verificationTokenHash = sha256(rawToken);
      existing.verificationExpiresAt = verificationExpiresAt;
      user = await existing.save();
    } else {
      user = await User.create({
        name,
        email,
        passwordHash,
        authProvider: 'local',
        emailVerified: false,
        verificationCodeHash: sha256(code),
        verificationTokenHash: sha256(rawToken),
        verificationExpiresAt,
      });
    }

    const verifyUrl = `${env.FRONTEND_URL.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(email)}`;

    try {
      await sendVerificationEmail({ to: email, name, code, verifyUrl });
    } catch (mailErr) {
      if (isNewUser) {
        await User.deleteOne({ _id: user._id }).catch(() => {});
      }
      throw mailErr;
    }

    return res.status(201).json({
      requiresVerification: true,
      email: user.email,
      message: `A 6-digit verification code has been sent to ${user.email}.`,
      ...(process.env.NODE_ENV === 'test'
        ? { devVerificationCode: code, devVerificationToken: rawToken }
        : {}),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/verify-email', authLimiter, validateBody(verifyEmailSchema), async (req, res, next) => {
  try {
    const body = req.validatedBody;
    const query =
      'token' in body
        ? {
            verificationTokenHash: sha256(body.token),
            verificationExpiresAt: { $gt: new Date() },
          }
        : {
            email: body.email,
            verificationCodeHash: sha256(body.code),
            verificationExpiresAt: { $gt: new Date() },
          };

    const user = await User.findOne(query).select(
      '+verificationCodeHash +verificationTokenHash +verificationExpiresAt'
    );

    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired verification code.' });
    }

    user.emailVerified = true;
    user.verificationCodeHash = null;
    user.verificationTokenHash = null;
    user.verificationExpiresAt = null;
    await user.save();

    const token = signToken(user);
    setAuthCookie(res, token);

    return res.json({
      verified: true,
      token,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/resend-verification', authLimiter, validateBody(resendSchema), async (req, res, next) => {
  try {
    const email = await validateDeliverableEmail(req.validatedBody.email);
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ error: 'No account found for that email address.' });
    }
    if (user.emailVerified !== false) {
      return res.status(400).json({ error: 'This email is already verified. Please sign in.' });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const rawToken = crypto.randomBytes(24).toString('hex');
    user.verificationCodeHash = sha256(code);
    user.verificationTokenHash = sha256(rawToken);
    user.verificationExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();

    const verifyUrl = `${env.FRONTEND_URL.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(email)}`;
    await sendVerificationEmail({ to: email, name: user.name, code, verifyUrl });

    return res.json({
      sent: true,
      message: `A new verification code was sent to ${email}.`,
      ...(process.env.NODE_ENV === 'test'
        ? { devVerificationCode: code, devVerificationToken: rawToken }
        : {}),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', authLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.validatedBody;
    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (!user.passwordHash) {
      return res.status(400).json({
        error: 'This account uses Google Sign-In. Please click "Continue with Google".',
      });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (user.emailVerified === false) {
      return res.status(403).json({
        error: 'Please verify your email address before signing in.',
        requiresVerification: true,
        email: user.email,
      });
    }

    const token = signToken(user);
    setAuthCookie(res, token);

    return res.json({
      token,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/google', authLimiter, validateBody(googleAuthSchema), async (req, res, next) => {
  try {
    const { credential } = req.validatedBody;

    let payload;
    if (process.env.NODE_ENV === 'test' && googleVerifierOverride) {
      payload = await googleVerifierOverride(credential);
    } else {
      if (!env.GOOGLE_CLIENT_ID) {
        return res.status(503).json({
          error: 'Google Sign-In is not configured on the server yet (missing GOOGLE_CLIENT_ID).',
        });
      }
      const client = new OAuth2Client(env.GOOGLE_CLIENT_ID);
      const ticket = await client.verifyIdToken({
        idToken: credential,
        audience: env.GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    }

    if (!payload || !payload.email || payload.email_verified !== true) {
      return res.status(401).json({ error: 'Google account email could not be verified.' });
    }

    const email = payload.email.toLowerCase();
    let user = await User.findOne({ $or: [{ googleId: payload.sub }, { email }] });

    if (!user) {
      user = await User.create({
        name: payload.name || email.split('@')[0],
        email,
        authProvider: 'google',
        googleId: payload.sub,
        emailVerified: true,
        profileImage: payload.picture || '',
      });
    } else {
      if (!user.googleId) user.googleId = payload.sub;
      user.emailVerified = true;
      if (!user.profileImage && payload.picture) user.profileImage = payload.picture;
      await user.save();
    }

    const token = signToken(user);
    setAuthCookie(res, token);

    return res.json({
      token,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    if (err.message?.includes('Token') || err.message?.includes('Wrong recipient')) {
      return res.status(401).json({ error: 'Invalid or expired Google Sign-In token.' });
    }
    return next(err);
  }
});

router.post('/logout', (_req, res) => {
  res.clearCookie('revisex_token');
  res.json({ message: 'Logged out successfully.' });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user.toSafeJSON() });
});

router.patch('/me', requireAuth, validateBody(updateProfileSchema), async (req, res, next) => {
  try {
    const { name, profileImage } = req.validatedBody;
    if (name !== undefined) req.user.name = name;
    if (profileImage !== undefined) req.user.profileImage = profileImage;
    await req.user.save();
    res.json({ user: req.user.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', authLimiter, validateBody(forgotSchema), async (req, res, next) => {
  try {
    const { email } = req.validatedBody;
    const user = await User.findOne({ email });
    let devResetToken = null;
    if (user) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      user.resetTokenHash = sha256(rawToken);
      user.resetTokenExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
      await user.save();
      if (process.env.NODE_ENV !== 'production') {
        devResetToken = rawToken;
      }
    }

    return res.json({
      message: 'If an account exists for that email, password reset instructions have been prepared.',
      ...(devResetToken ? { devResetToken } : {}),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/reset-password', authLimiter, validateBody(resetSchema), async (req, res, next) => {
  try {
    const { token, password } = req.validatedBody;
    const tokenHash = sha256(token);
    const user = await User.findOne({
      resetTokenHash: tokenHash,
      resetTokenExpiresAt: { $gt: new Date() },
    }).select('+resetTokenHash +resetTokenExpiresAt +passwordHash');

    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired reset token.' });
    }

    user.passwordHash = await bcrypt.hash(password, 12);
    user.resetTokenHash = null;
    user.resetTokenExpiresAt = null;
    await user.save();

    return res.json({ message: 'Password updated successfully. You can now log in.' });
  } catch (err) {
    return next(err);
  }
});

export default router;
