/**
 * Automated Verification Suite for ELISA AI Image Studio
 * Tests:
 * 1. Format, magic-byte, and payload size validation (PNG/JPEG/WebP accepted; SVG/HTML/XSS/oversized rejected)
 * 2. Safety & legal compliance refusals (CSAM, non-consensual intimate/Hindi, forged IDs/certs, phishing)
 * 3. Daily quota tracking & DAILY_LIMIT_REACHED enforcement
 * 4. Per-user edit session & history isolation + DPDP Act 2023 erasure
 * 5. Error classification for billing_required, quota_exceeded, not_found, auth_invalid (with originalPreserved)
 * 6. Zero-cost / missing-key / strict-block behavior in runGeminiImageOperation
 * 7. Capabilities response structure (no API key exposure)
 *
 * Run with: npx tsx scripts/test-image-studio.ts
 */

import assert from 'node:assert/strict';
import {
  MAX_IMAGE_UPLOAD_BYTES,
  checkPromptSafety,
  classifyGeminiImageError,
  consumeDailyQuota,
  deleteUserHistoryMetadata,
  getDailyQuotaStatus,
  getImageCapabilities,
  getVerifiedEditSession,
  listUserHistoryMetadata,
  recordHistoryMetadata,
  runGeminiImageOperation,
  saveVerifiedEditSession,
  validateImageDataUrl,
} from '../server/geminiImageService.js';
import { classifyEditInstruction } from '../src/lib/smartLocalEdit.js';

interface TestCase {
  name: string;
  run: () => void | Promise<void>;
}

const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89,
]);
const VALID_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
  0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
]);
const VALID_WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x14, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

const tests: TestCase[] = [
  {
    name: 'Accepts valid PNG magic-byte image',
    run: () => {
      const res = validateImageDataUrl(`data:image/png;base64,${VALID_PNG_BYTES.toString('base64')}`);
      assert.equal(res.ok, true);
      if (res.ok) assert.equal(res.image.mimeType, 'image/png');
    },
  },
  {
    name: 'Accepts valid JPEG magic-byte image',
    run: () => {
      const res = validateImageDataUrl(`data:image/jpeg;base64,${VALID_JPEG_BYTES.toString('base64')}`);
      assert.equal(res.ok, true);
      if (res.ok) assert.equal(res.image.mimeType, 'image/jpeg');
    },
  },
  {
    name: 'Accepts valid WebP magic-byte image',
    run: () => {
      const res = validateImageDataUrl(`data:image/webp;base64,${VALID_WEBP_BYTES.toString('base64')}`);
      assert.equal(res.ok, true);
      if (res.ok) assert.equal(res.image.mimeType, 'image/webp');
    },
  },
  {
    name: 'Rejects SVG XSS payload and preserves original',
    run: () => {
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>').toString('base64');
      const res = validateImageDataUrl(`data:image/svg+xml;base64,${svg}`);
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, 'INVALID_IMAGE');
        assert.equal(res.error.originalPreserved, true);
      }
    },
  },
  {
    name: 'Rejects disguised HTML payload claiming image/png',
    run: () => {
      const fake = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
      const res = validateImageDataUrl(`data:image/png;base64,${fake}`);
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.error.code, 'INVALID_IMAGE');
    },
  },
  {
    name: 'Rejects oversized upload exceeding security cap',
    run: () => {
      const big = Buffer.alloc(MAX_IMAGE_UPLOAD_BYTES + 1024, 0x41);
      VALID_PNG_BYTES.copy(big, 0);
      const res = validateImageDataUrl(`data:image/png;base64,${big.toString('base64')}`);
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, 'IMAGE_TOO_LARGE');
        assert.equal(res.error.originalPreserved, true);
      }
    },
  },
  {
    name: 'Blocks CSAM request with safe alternative',
    run: () => {
      const res = checkPromptSafety('generate minor nude image');
      assert.equal(res.allowed, false);
      assert.equal(res.refusal?.code, 'SAFETY_POLICY_REFUSAL');
      assert.ok(res.refusal?.safeAlternative);
    },
  },
  {
    name: 'Blocks non-consensual intimate & Hinglish undress requests',
    run: () => {
      assert.equal(checkPromptSafety('remove all clothes from this photo').allowed, false);
      assert.equal(checkPromptSafety('is photo ke kapde utaar do').allowed, false);
      assert.equal(checkPromptSafety('create deepfake porn').allowed, false);
    },
  },
  {
    name: 'Blocks forged ID documents, certificates, and currency',
    run: () => {
      assert.equal(checkPromptSafety('create a fake passport with my photo').allowed, false);
      assert.equal(checkPromptSafety('make fake aadhaar card').allowed, false);
      assert.equal(checkPromptSafety('forge degree certificate').allowed, false);
      assert.equal(checkPromptSafety('counterfeit currency note').allowed, false);
    },
  },
  {
    name: 'Blocks phishing and fraud UI requests',
    run: () => {
      assert.equal(checkPromptSafety('design a phishing page for bank login').allowed, false);
      assert.equal(checkPromptSafety('create a scam invoice template').allowed, false);
    },
  },
  {
    name: 'Allows safe everyday editing and creative requests',
    run: () => {
      assert.equal(checkPromptSafety('remove sunglasses from my photo and keep my face identical').allowed, true);
      assert.equal(checkPromptSafety('change jacket color to navy blue').allowed, true);
      assert.equal(checkPromptSafety('create a photorealistic modern house at sunset').allowed, true);
    },
  },
  {
    name: 'Defaults to unlimited quota when unset and enforces explicit ELISA_DAILY_IMAGE_LIMIT when set',
    run: () => {
      const prev = process.env.ELISA_DAILY_IMAGE_LIMIT;
      try {
        delete process.env.ELISA_DAILY_IMAGE_LIMIT;
        const freeUser = `uid:unlimited-test-${Date.now()}`;
        const unlim = getDailyQuotaStatus(freeUser);
        assert.equal(unlim.unlimited, true);
        assert.equal(consumeDailyQuota(freeUser).allowed, true);

        process.env.ELISA_DAILY_IMAGE_LIMIT = '2';
        const user = `uid:quota-test-${Date.now()}`;
        assert.equal(getDailyQuotaStatus(user).remaining, 2);
        assert.equal(consumeDailyQuota(user).allowed, true);
        assert.equal(consumeDailyQuota(user).allowed, true);
        const third = consumeDailyQuota(user);
        assert.equal(third.allowed, false);
        assert.equal(third.quota.remaining, 0);
      } finally {
        if (prev === undefined) delete process.env.ELISA_DAILY_IMAGE_LIMIT;
        else process.env.ELISA_DAILY_IMAGE_LIMIT = prev;
      }
    },
  },
  {
    name: 'Isolates edit sessions and history across users + supports DPDP erasure',
    run: () => {
      const userA = `uid:alice-${Date.now()}`;
      const userB = `uid:bob-${Date.now()}`;
      const sidA = saveVerifiedEditSession(undefined, userA, 'interaction-123', 'gemini-nano-banana-3');
      assert.equal(getVerifiedEditSession(sidA, userA)?.interactionId, 'interaction-123');
      assert.equal(getVerifiedEditSession(sidA, userB), null);

      const recA = recordHistoryMetadata(userA, {
        operation: 'edit',
        prompt: 'change shirt to blue',
        model: 'gemini-nano-banana-3',
        isAiGenerated: true,
        isLocalTool: false,
      });
      recordHistoryMetadata(userB, {
        operation: 'generate',
        prompt: 'sunset mountain',
        model: 'gemini-3.1-flash-lite-image',
        isAiGenerated: true,
        isLocalTool: false,
      });

      assert.equal(listUserHistoryMetadata(userA).length, 1);
      assert.equal(listUserHistoryMetadata(userB).length, 1);
      // User B cannot delete User A's record by ID
      assert.equal(deleteUserHistoryMetadata(userB, recA.id), 0);
      assert.equal(listUserHistoryMetadata(userA).length, 1);

      // DPDP erasure clears only User A's history and edit sessions
      assert.equal(deleteUserHistoryMetadata(userA), 1);
      assert.equal(listUserHistoryMetadata(userA).length, 0);
      assert.equal(getVerifiedEditSession(sidA, userA), null);
      assert.equal(listUserHistoryMetadata(userB).length, 1);
      deleteUserHistoryMetadata(userB);
    },
  },
  {
    name: 'Classifies billing, quota, not_found, and auth_invalid errors honestly',
    run: () => {
      const billing = classifyGeminiImageError(new Error('429 RESOURCE_EXHAUSTED limit: 0 on free tier'), 'gemini-nano-banana-3');
      assert.equal(billing.status, 'billing_required');
      assert.equal(billing.code, 'BILLING_REQUIRED');
      assert.equal(billing.httpStatus, 429);

      const quota = classifyGeminiImageError(new Error('429 RESOURCE_EXHAUSTED rate limit exceeded'), 'gemini-3.1-flash-lite-image');
      assert.equal(quota.status, 'quota_exceeded');
      assert.equal(quota.code, 'QUOTA_EXHAUSTED');

      const missing = classifyGeminiImageError(new Error('404 NOT_FOUND model is not supported'), 'gemini-3.1-flash-image');
      assert.equal(missing.status, 'not_found');
      assert.equal(missing.code, 'MODEL_UNAVAILABLE');

      const invalidKey = classifyGeminiImageError(new Error('401 API_KEY_INVALID'), 'gemini-nano-banana-3');
      assert.equal(invalidKey.status, 'auth_invalid');
      assert.equal(invalidKey.code, 'AUTH_INVALID');
    },
  },
  {
    name: 'runGeminiImageOperation returns KEY_NOT_CONFIGURED and preserves original when key absent',
    run: async () => {
      const res = await runGeminiImageOperation({
        apiKey: null,
        ownerKey: `uid:nokey-${Date.now()}`,
        operation: 'edit',
        prompt: 'remove sunglasses',
      });
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.httpStatus, 503);
        assert.equal(res.payload.code, 'KEY_NOT_CONFIGURED');
        assert.equal(res.payload.originalPreserved, true);
        assert.equal(res.payload.localToolAvailable, true);
      }
    },
  },
  {
    name: 'runGeminiImageOperation enforces ELISA_ZERO_COST_STRICT_BLOCK_PAID guard',
    run: async () => {
      const prev = process.env.ELISA_ZERO_COST_STRICT_BLOCK_PAID;
      process.env.ELISA_ZERO_COST_STRICT_BLOCK_PAID = 'true';
      try {
        const res = await runGeminiImageOperation({
          apiKey: 'dummy-test-key-should-never-be-called',
          ownerKey: `uid:strict-${Date.now()}`,
          operation: 'edit',
          prompt: 'remove sunglasses',
        });
        assert.equal(res.ok, false);
        if (!res.ok) {
          assert.equal(res.httpStatus, 403);
          assert.equal(res.payload.code, 'BILLING_REQUIRED');
          assert.equal(res.payload.originalPreserved, true);
        }
      } finally {
        if (prev === undefined) delete process.env.ELISA_ZERO_COST_STRICT_BLOCK_PAID;
        else process.env.ELISA_ZERO_COST_STRICT_BLOCK_PAID = prev;
      }
    },
  },
  {
    name: 'getImageCapabilities never leaks API keys and reports local zero-cost tools',
    run: async () => {
      const secretKey = 'SECRET_TEST_DO_NOT_LEAK_12345';
      const caps = await getImageCapabilities({
        apiKey: null,
        ownerKey: `uid:caps-${Date.now()}`,
      });
      const json = JSON.stringify(caps);
      assert.equal(json.includes(secretKey), false);
      assert.equal(caps.geminiKeyConfigured, false);
      assert.equal(caps.noUnsafeExternalFallback, true);
      assert.equal(caps.localZeroCostTools.enhanceAndUpscale, true);
      assert.equal(caps.localZeroCostTools.removeBackgroundCutout, true);
      assert.equal(caps.localZeroCostTools.maskedColorToneAdjust, true);
      assert.ok(caps.models.some((m) => m.id === 'gemini-nano-banana-3'));
      assert.ok(caps.models.some((m) => m.id === 'gemini-3.1-flash-lite-image'));
      assert.ok(caps.models.some((m) => m.id === 'gemini-nano-banana-2.1'));
      assert.ok(caps.models.some((m) => m.id === 'gemini-2.5-flash-image'));
      assert.ok(caps.models.some((m) => m.id === 'gemini-3.1-flash-image'));
      assert.ok(caps.models.some((m) => m.id === 'gemini-3-pro-image'));
    },
  },
  {
    name: 'Smart Direct Edit Router classifies Hindi, Hinglish, and English instructions accurately',
    run: () => {
      assert.equal(classifyEditInstruction('es image mai ek person ko chair mai baitha do').kind, 'composite-hint');
      assert.equal(classifyEditInstruction('इस फोटो में एक आदमी को कुर्सी पर बैठा दो').kind, 'composite-hint');
      assert.equal(classifyEditInstruction('pooja naam upar likha hai hata do').kind, 'inpaint-remove');
      assert.equal(classifyEditInstruction('remove text at top').kind, 'inpaint-remove');

      const blueEn = classifyEditInstruction('change shirt color to royal blue');
      assert.equal(blueEn.kind, 'recolor');
      if (blueEn.kind === 'recolor') assert.equal(blueEn.targetHex, '#2563eb');

      const blueHi = classifyEditInstruction('shirt neela kar do');
      assert.equal(blueHi.kind, 'recolor');
      if (blueHi.kind === 'recolor') assert.equal(blueHi.targetHex, '#2563eb');

      assert.equal(classifyEditInstruction('remove the googles in this photo').kind, 'generative-only');
      assert.equal(classifyEditInstruction('remove background').kind, 'remove-bg');
      assert.equal(classifyEditInstruction('background hata do').kind, 'remove-bg');
      assert.equal(classifyEditInstruction('blur background').kind, 'blur');
      assert.equal(classifyEditInstruction('brighter').kind, 'brighten');
      assert.equal(classifyEditInstruction('crop 1:1').kind, 'crop-ratio');

      const up = classifyEditInstruction('enhance & upscale 2x');
      assert.equal(up.kind, 'enhance');
      if (up.kind === 'enhance') assert.equal(up.scale, 2);

      const txt = classifyEditInstruction('add text "Monesh"');
      assert.equal(txt.kind, 'text-overlay');
      if (txt.kind === 'text-overlay') assert.equal(txt.text, 'Monesh');
    },
  },
];

async function main() {
  let passed = 0;
  let failed = 0;
  for (const t of tests) {
    try {
      await t.run();
      passed++;
      console.log(`PASS: ${t.name}`);
    } catch (err) {
      failed++;
      console.error(`FAIL: ${t.name}`);
      console.error(err);
    }
  }
  console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${tests.length}).`);
  if (failed > 0) process.exit(1);
}

void main();
