/**
 * Smart Natural-Language Instruction Router for ELISA Image Studio.
 * Understands English + Hindi + Hinglish editing requests:
 * - Routes edits that can be executed GENUINELY on-device (using free Gemini Vision mask
 *   localization when available + pixel-accurate local canvas tools) directly at ₹0 cost.
 * - Clearly identifies generative-only requests (e.g. inventing a brand-new realistic person
 *   in a chair, or reconstructing eyes hidden behind sunglasses) so the app never fakes an output.
 */

export type SmartLocalAction =
  | { kind: 'recolor'; targetHex: string; colorName: string; useMask: boolean }
  | { kind: 'inpaint-remove'; useMask: true }
  | { kind: 'blur'; useMask: boolean }
  | { kind: 'brighten'; useMask: boolean }
  | { kind: 'darken'; useMask: boolean }
  | { kind: 'grayscale'; useMask: boolean }
  | { kind: 'warm'; useMask: false }
  | { kind: 'cool'; useMask: false }
  | { kind: 'enhance'; scale: 1 | 2 }
  | { kind: 'remove-bg'; replacementColor: string | null }
  | { kind: 'crop-ratio'; ratio: number; label: string }
  | { kind: 'rotate'; deg: 90 | 180 | 270 }
  | { kind: 'flip-h' }
  | { kind: 'text-overlay'; text: string }
  | { kind: 'composite-hint'; reason: string }
  | { kind: 'generative-only'; reason: string };

const COLOR_HEX_RULES: Array<[RegExp, string, string]> = [
  [/\b(royal\s*blue|navy\s*blue|navy|sky\s*blue|blue|neela|nila|नीला|नीले)\b/i, '#2563eb', 'blue'],
  [/\b(red|crimson|maroon|laal|lal|लाल)\b/i, '#dc2626', 'red'],
  [/\b(green|emerald|olive|hara|hari|हरा|हरे)\b/i, '#16a34a', 'green'],
  [/\b(yellow|gold|golden|peela|pila|पीला)\b/i, '#eab308', 'yellow'],
  [/\b(orange|saffron|narangi|नारंगी)\b/i, '#ea580c', 'orange'],
  [/\b(purple|violet|lavender|baingani|बैंगनी)\b/i, '#7c3aed', 'purple'],
  [/\b(pink|rose|magenta|gulabi|गुलाबी)\b/i, '#db2777', 'pink'],
  [/\b(black|charcoal|kala|kaala|काला|काले)\b/i, '#0f172a', 'black'],
  [/\b(white|ivory|safed|सफेद)\b/i, '#f8fafc', 'white'],
  [/\b(grey|gray|silver|slate)\b/i, '#64748b', 'gray'],
];

/**
 * Classifies a natural-language image edit instruction honestly into either:
 * 1. A real, free on-device pixel edit (optionally guided by Free Tier Gemini Vision mask detection)
 * 2. A composite-photo hint (when user wants to place a person/object onto a chair/scene)
 * 3. A generative-only edit (requiring a billed Gemini image-generation model)
 */
export function classifyEditInstruction(rawPrompt: string): SmartLocalAction {
  const p = (rawPrompt || '').trim();
  const lower = p.toLowerCase();

  // 1. Adding a NEW person/human/animal/object to a scene (e.g. "es image mai ek person ko chair mai baitha do")
  const wantsAddPerson =
    /\b(add|put|place|seat|sit|sitting|baitha|bitha|bithao|baithao|lagao|laga\s*do|daal\s*do|add\s+a)\b/i.test(lower) &&
    /\b(person|man|woman|boy|girl|human|candidate|aadmi|aadami|insaan|ladka|ladki|banda|people|log|someone|ek\s+person|ek\s+aadmi|chair|kursi|sofa)\b/i.test(lower);
  const hindiAddPerson = /(आदमी|इंसान|लड़का|लड़की|व्यक्ति|पर्सन|बैठा|बिठा|कुर्सी)/.test(p);
  if (wantsAddPerson || hindiAddPerson) {
    return {
      kind: 'composite-hint',
      reason:
        'Generating a brand-new realistic person sitting on a chair requires a billed Gemini image model (current Free Tier quota is 0). You can place a real person photo onto this chair right now using the Free Photo Layer Composite tool below!',
    };
  }

  // 2. Occluded facial reconstruction (e.g. removing sunglasses/glasses/mask covering eyes)
  const wantsFaceOccludedRemoval =
    /\b(remove|take\s+off|hata|hatao|hatado|nikaal)\b/i.test(lower) &&
    /\b(sunglass|sunglasses|glasses|goggles|googles|chashma|shades|specs|face\s*mask)\b/i.test(lower);
  if (wantsFaceOccludedRemoval) {
    return {
      kind: 'generative-only',
      reason:
        'Removing sunglasses/goggles requires AI generative eye reconstruction (billed Gemini image quota required; Free Tier limit is 0). ELISA will never replace your face with another person.',
    };
  }

  // 3. Replacing background with a brand-new scene (e.g. "replace background with modern office")
  const wantsSceneBgReplace =
    /\b(replace|change|badal|badlo)\b/i.test(lower) &&
    /\b(background|bg|scene)\b/i.test(lower) &&
    /\b(office|beach|mountain|studio|forest|city|garden|park|hotel|room|street|sunset|night)\b/i.test(lower);
  if (wantsSceneBgReplace) {
    return {
      kind: 'remove-bg',
      replacementColor: /\boffice|studio|bright\b/i.test(lower) ? '#dbeafe' : null,
    };
  }

  // 4. Remove background (cutout / white / transparent)
  if (/\b(remove|delete|clear|hata|hatao|hatado|transparent|cutout|erase)\b/i.test(lower) && /\b(background|bg|backdrop)\b/i.test(lower)) {
    let replacementColor: string | null = null;
    if (/\bwhite|safed\b/i.test(lower)) replacementColor = '#ffffff';
    else if (/\bblue|neela\b/i.test(lower)) replacementColor = '#dbeafe';
    else if (/\bblack|dark\b/i.test(lower)) replacementColor = '#0f172a';
    return { kind: 'remove-bg', replacementColor };
  }

  // 5. Remove text, name, watermark, logo, spot, or small unwanted object (REAL offline inpaint heal!)
  const wantsTextOrObjRemoval =
    (/\b(remove|delete|erase|hide|hata|hatao|hatado|mita|mitao|saaf|clean|hat\s*jaye)\b/i.test(lower) ||
      /(हटा|हटाओ|मिटा|साफ़|साफ)/.test(p)) &&
    (/\b(text|name|naam|watermark|logo|caption|label|date|stamp|object|item|thing|spot|wire|line|blemish|mark|sign|pooja|likha|upar|neeche|left|right|corner|unwanted)\b/i.test(lower) ||
      /(नाम|लिखा|टेक्स्ट|लोगो|वाटरमार्क|ऊपर|नीचे)/.test(p));
  if (wantsTextOrObjRemoval) {
    return { kind: 'inpaint-remove', useMask: true };
  }

  // 6. Add text overlay (quoted text or "add text ...")
  const textMatch =
    p.match(/(?:add\s+text|write|likho|label|text)\s*[:\-]?\s*["']([^"']{1,80})["']/i) ||
    p.match(/["']([^"']{2,60})["']\s*(?:likh\s*do|add\s*karo|text\s*daalo)/i);
  if (textMatch?.[1]) {
    return { kind: 'text-overlay', text: textMatch[1].trim() };
  }

  // 7. Rotate / Flip / Crop presets
  if (/\b(flip|mirror)\b/i.test(lower)) {
    return { kind: 'flip-h' };
  }
  if (/\brotate\b/i.test(lower)) {
    if (lower.includes('180')) return { kind: 'rotate', deg: 180 };
    if (lower.includes('270')) return { kind: 'rotate', deg: 270 };
    return { kind: 'rotate', deg: 90 };
  }
  if (/\bcrop\b/i.test(lower)) {
    if (/\b(1:1|square)\b/i.test(lower)) return { kind: 'crop-ratio', ratio: 1, label: '1:1' };
    if (/\b16:9\b/i.test(lower)) return { kind: 'crop-ratio', ratio: 16 / 9, label: '16:9' };
    if (/\b4:3\b/i.test(lower)) return { kind: 'crop-ratio', ratio: 4 / 3, label: '4:3' };
    if (/\b3:4\b/i.test(lower)) return { kind: 'crop-ratio', ratio: 3 / 4, label: '3:4' };
    if (/\b9:16\b/i.test(lower)) return { kind: 'crop-ratio', ratio: 9 / 16, label: '9:16' };
  }

  // 8. Recolor (clothing / shirt / jacket / hair / object / background)
  const wantsColorChange = /\b(color|colour|rang|shirt|t-?shirt|jacket|coat|kurta|saree|dress|pant|jeans|top|hair|wall|background|bg|change|make|turn|kar\s*do|karo|banado)\b/i.test(lower);
  if (wantsColorChange) {
    for (const [re, hex, name] of COLOR_HEX_RULES) {
      if (re.test(p)) {
        const useMask = !/\b(entire|whole|full\s*photo|filter|tint\s*everything)\b/i.test(lower);
        return { kind: 'recolor', targetHex: hex, colorName: name, useMask };
      }
    }
  }

  // 9. Black & white / grayscale
  if (/\b(black\s*(?:and|&)\s*white|b&w|bw|grayscale|greyscale|monochrome)\b/i.test(lower)) {
    const scoped = /\b(background|bg|only|area|jacket|shirt)\b/i.test(lower);
    return { kind: 'grayscale', useMask: scoped };
  }

  // 10. Blur
  if (/\b(blur|bokeh|defocus|dhundhla|धुंधला)\b/i.test(lower)) {
    const scoped = !/\b(entire|whole\s*photo|all)\b/i.test(lower);
    return { kind: 'blur', useMask: scoped };
  }

  // 11. Brighten / Darken / Warm / Cool
  if (/\b(bright|brighter|brighten|lighten|roshni|ujala|chamak)\b/i.test(lower)) {
    const scoped = /\b(background|bg|shirt|jacket|area|face|corner)\b/i.test(lower);
    return { kind: 'brighten', useMask: scoped };
  }
  if (/\b(dark|darker|darken|dim|andhera|shadow)\b/i.test(lower)) {
    const scoped = /\b(background|bg|shirt|jacket|area|corner)\b/i.test(lower);
    return { kind: 'darken', useMask: scoped };
  }
  if (/\b(warm|warmer|golden|sunset\s*tone)\b/i.test(lower)) {
    return { kind: 'warm', useMask: false };
  }
  if (/\b(cool|cooler|cold\s*tone|icy)\b/i.test(lower)) {
    return { kind: 'cool', useMask: false };
  }

  // 12. Enhance / Upscale / Sharpen / Restore clarity
  if (/\b(enhance|upscale|sharpen|clear|clarity|hd|4k|2k|2x|restore|improve|quality|saaf|clean\s*up)\b/i.test(lower)) {
    const wants2x = /\b(upscale|hd|4k|2k|2x|high\s*res)\b/i.test(lower);
    return { kind: 'enhance', scale: wants2x ? 2 : 1 };
  }

  return {
    kind: 'generative-only',
    reason:
      'This instruction requires generative AI image synthesis (billed Gemini API key required; Free Tier limit is 0). Try free local instructions like "change shirt color to blue", "remove text at top", "blur background", "remove background", "upscale 2x", "brighter", "crop 1:1", or use the Mask Brush & Photo Layer Composite tool.',
  };
}
