import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';
import JSZip from 'jszip';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export const DOCUMENT_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docx',
  'rtf',
  'odt',
  'ppt',
  'pptx',
  'xlsx',
  'xls',
  'csv',
  'tsv',
  'txt',
  'md',
  'json',
  'ts',
  'tsx',
  'js',
  'jsx',
  'py',
  'java',
  'c',
  'cpp',
  'cs',
  'go',
  'rs',
  'php',
  'sh',
  'bat',
  'html',
  'css',
  'sql',
  'yaml',
  'yml',
  'xml',
  'log',
  'ini',
  'env',
]);

export interface ParsedDocumentResult {
  name: string;
  ext: string;
  size: number;
  mimeType: string;
  content: string;
  summaryMeta: string;
  warnings: string[];
  isScannedPdf?: boolean;
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function colLettersToIndex(ref: string): number {
  const letters = ref.replace(/[0-9$]/g, '').toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

function parseXmlDocument(xmlText: string): Document | null {
  if (typeof DOMParser === 'undefined') return null;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) return null;
    return doc;
  } catch {
    return null;
  }
}

export async function parseXlsxBuffer(buffer: ArrayBuffer): Promise<{
  markdown: string;
  sheetCount: number;
  warnings: string[];
}> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Corrupt or encrypted XLSX workbook (invalid ZIP container).');
  }

  const workbookEntry = zip.file('xl/workbook.xml');
  if (!workbookEntry) {
    throw new Error('Invalid XLSX structure: missing xl/workbook.xml.');
  }

  // Parse sharedStrings.xml if present
  const sharedStrings: string[] = [];
  const sstEntry = zip.file('xl/sharedStrings.xml');
  if (sstEntry) {
    const sstXml = await sstEntry.async('text');
    const doc = parseXmlDocument(sstXml);
    if (doc) {
      const siNodes = Array.from(doc.getElementsByTagName('si'));
      for (const si of siNodes) {
        const tNodes = Array.from(si.getElementsByTagName('t'));
        sharedStrings.push(tNodes.map((n) => n.textContent ?? '').join(''));
      }
    } else {
      const siMatches = sstXml.match(/<si[\s\S]*?<\/si>/g) ?? [];
      for (const siBlock of siMatches) {
        const tMatches = Array.from(siBlock.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)).map(
          (m: RegExpExecArray) => decodeXmlEntities(m[1])
        );
        sharedStrings.push(tMatches.join(''));
      }
    }
  }

  // Map sheet names to target zip paths via workbook.xml + workbook.xml.rels
  const workbookXml = await workbookEntry.async('text');
  const relsXml = (await zip.file('xl/_rels/workbook.xml.rels')?.async('text')) ?? '';

  const relTargets = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\b([^>]+)\/?>/g)) {
    const attrs = m[1];
    const idMatch = attrs.match(/Id="([^"]+)"/);
    const targetMatch = attrs.match(/Target="([^"]+)"/);
    if (idMatch && targetMatch) {
      const normalized = targetMatch[1].replace(/^\/+/, '');
      relTargets.set(idMatch[1], normalized.startsWith('xl/') ? normalized : `xl/${normalized}`);
    }
  }

  const sheets: Array<{ name: string; path: string }> = [];
  for (const m of workbookXml.matchAll(/<sheet\b([^>]+)\/?>/g)) {
    const attrs = m[1];
    const nameMatch = attrs.match(/name="([^"]+)"/);
    const ridMatch = attrs.match(/r:id="([^"]+)"/);
    if (nameMatch && ridMatch && relTargets.has(ridMatch[1])) {
      sheets.push({
        name: decodeXmlEntities(nameMatch[1]),
        path: relTargets.get(ridMatch[1])!,
      });
    }
  }

  if (sheets.length === 0) {
    const fallbackSheetPaths = Object.keys(zip.files)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort();
    fallbackSheetPaths.forEach((p, idx) => sheets.push({ name: `Sheet ${idx + 1}`, path: p }));
  }

  if (sheets.length === 0) {
    throw new Error('No readable worksheets were found inside this XLSX workbook.');
  }

  const warnings: string[] = [];
  const sections: string[] = [];
  const MAX_ROWS_PER_SHEET = 180;

  for (const sheet of sheets.slice(0, 12)) {
    const sheetFile = zip.file(sheet.path);
    if (!sheetFile) continue;
    const sheetXml = await sheetFile.async('text');
    const rowBlocks = sheetXml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) ?? [];
    const tableRows: string[][] = [];

    for (const rowXml of rowBlocks.slice(0, MAX_ROWS_PER_SHEET)) {
      const cells: string[] = [];
      for (const cellMatch of rowXml.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const attrs = cellMatch[1];
        const inner = cellMatch[2];
        const refMatch = attrs.match(/r="([A-Z]+\d+)"/i);
        const typeMatch = attrs.match(/t="([^"]+)"/);
        const cellType = typeMatch ? typeMatch[1] : '';
        const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : cells.length;

        const fMatch = inner.match(/<f[^>]*>([\s\S]*?)<\/f>/);
        const vMatch = inner.match(/<v[^>]*>([\s\S]*?)<\/v>/);
        const isMatch = inner.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/is>/);

        let val = '';
        if (cellType === 's' && vMatch) {
          const idx = parseInt(vMatch[1].trim(), 10);
          val = Number.isFinite(idx) ? (sharedStrings[idx] ?? '') : '';
        } else if (cellType === 'inlineStr' && isMatch) {
          val = decodeXmlEntities(isMatch[1]);
        } else if (cellType === 'b' && vMatch) {
          val = vMatch[1].trim() === '1' ? 'TRUE' : 'FALSE';
        } else if (vMatch) {
          val = decodeXmlEntities(vMatch[1]);
        }

        if (fMatch && fMatch[1].trim()) {
          const formula = decodeXmlEntities(fMatch[1].trim());
          val = val ? `${val} (=${formula})` : `=${formula}`;
        }

        while (cells.length <= colIdx) cells.push('');
        cells[colIdx] = val.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
      }
      if (cells.some(Boolean)) {
        tableRows.push(cells);
      }
    }

    if (rowBlocks.length > MAX_ROWS_PER_SHEET) {
      warnings.push(
        `Sheet "${sheet.name}" truncated to first ${MAX_ROWS_PER_SHEET} of ${rowBlocks.length} rows.`
      );
    }

    if (tableRows.length === 0) {
      sections.push(`### Sheet: ${sheet.name}\n_(Empty sheet)_`);
      continue;
    }

    const colCount = Math.max(...tableRows.map((r) => r.length));
    const padded = tableRows.map((r) => {
      const next = [...r];
      while (next.length < colCount) next.push('');
      return next;
    });

    const header = `| ${padded[0].join(' | ')} |`;
    const sep = `| ${padded[0].map(() => '---').join(' | ')} |`;
    const body = padded
      .slice(1)
      .map((r) => `| ${r.join(' | ')} |`)
      .join('\n');

    sections.push(`### Sheet: ${sheet.name} (${padded.length} rows)\n${header}\n${sep}${body ? `\n${body}` : ''}`);
  }

  return {
    markdown: sections.join('\n\n'),
    sheetCount: sheets.length,
    warnings,
  };
}

export async function parsePdfBuffer(buffer: ArrayBuffer): Promise<{
  text: string;
  pageCount: number;
  warnings: string[];
  isScannedPdf: boolean;
}> {
  const warnings: string[] = [];
  let doc;
  try {
    const task = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
    });
    doc = await task.promise;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to decode PDF bytes.';
    if (/password/i.test(msg)) {
      throw new Error('This PDF is password-protected. Please unlock it first before uploading.');
    }
    throw new Error(`Corrupt or unreadable PDF: ${msg}`);
  }

  const totalPages = doc.numPages;
  const maxPages = Math.min(totalPages, 40);
  if (totalPages > maxPages) {
    warnings.push(`Extracted first ${maxPages} of ${totalPages} PDF pages.`);
  }

  const pageChunks: string[] = [];
  for (let p = 1; p <= maxPages; p += 1) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';
    for (const item of tc.items) {
      if ('str' in item) {
        currentLine += item.str;
        if ('hasEOL' in item && item.hasEOL) {
          lines.push(currentLine.trim());
          currentLine = '';
        } else {
          currentLine += ' ';
        }
      }
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    const joined = lines.filter(Boolean).join('\n');
    if (joined) {
      pageChunks.push(`--- Page ${p} ---\n${joined}`);
    }
  }

  if (pageChunks.length === 0) {
    return {
      text: '[PDF contained 0 selectable text characters — sending PDF binary directly to Gemini multimodal]',
      pageCount: totalPages,
      warnings,
      isScannedPdf: true,
    };
  }

  return {
    text: pageChunks.join('\n\n'),
    pageCount: totalPages,
    warnings,
    isScannedPdf: false,
  };
}

export async function parseDocxBuffer(buffer: ArrayBuffer): Promise<{
  text: string;
  warnings: string[];
}> {
  try {
    const isBrowser = typeof window !== 'undefined';
    const result = await mammoth.extractRawText(
      isBrowser ? { arrayBuffer: buffer } : { buffer: Buffer.from(buffer) }
    );
    const clean = (result.value || '').trim();
    const warnings = (result.messages || [])
      .filter((m: { type: string; message: string }) => m.type === 'warning')
      .map((m: { type: string; message: string }) => m.message)
      .slice(0, 3);
    if (!clean) {
      warnings.push('No readable paragraph text was found inside this DOCX file.');
    }
    return {
      text: clean || '[Empty Word document]',
      warnings,
    };
  } catch (err: unknown) {
    throw new Error(
      `Corrupt or invalid Word (.docx) document: ${err instanceof Error ? err.message : 'parse error'}`
    );
  }
}

export function parseLegacyXlsBuffer(buffer: ArrayBuffer): {
  text: string;
  warnings: string[];
} {
  const bytes = new Uint8Array(buffer);
  const isOle =
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;

  // Fallback for HTML/XML disguised as .xls (very common export format)
  const headAscii = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 256));
  if (/^\s*(<html|<table|<\?xml)/i.test(headAscii)) {
    const fullText = new TextDecoder('utf-8', { fatal: false })
      .decode(bytes)
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      text: fullText.slice(0, 30000),
      warnings: [],
    };
  }

  if (!isOle) {
    throw new Error('Corrupt or unsupported legacy .xls file header. Save as .xlsx or .csv and retry.');
  }

  // Extract printable ASCII & UTF-16 strings from legacy BIFF workbook stream
  const asciiMatches = new TextDecoder('latin1')
    .decode(bytes)
    .match(/[A-Za-z0-9.,:/%\-_() ]{4,}/g) ?? [];
  const filtered = asciiMatches
    .map((s) => s.trim())
    .filter((s) => s.length >= 3 && !/^(Root Entry|Workbook|SummaryInformation)$/i.test(s))
    .slice(0, 300);

  if (filtered.length === 0) {
    throw new Error('Could not extract readable text from binary .xls file. Save as .xlsx or .csv for full cell and formula parsing.');
  }

  return {
    text: filtered.join('\n'),
    warnings: ['Legacy binary .xls parsed via string recovery. Save as .xlsx or .csv for exact row/formula tables.'],
  };
}

export async function parseZipOfficeText(
  buffer: ArrayBuffer,
  ext: string
): Promise<{ text: string; summaryMeta: string; warnings: string[] }> {
  const zip = await JSZip.loadAsync(buffer);
  const paths = Object.keys(zip.files).sort();

  if (ext === 'pptx') {
    const slidePaths = paths.filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p));
    slidePaths.sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] ?? '0', 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] ?? '0', 10);
      return na - nb;
    });
    const slides: string[] = [];
    for (let i = 0; i < Math.min(slidePaths.length, 60); i++) {
      const xml = await zip.file(slidePaths[i])?.async('text');
      if (!xml) continue;
      const texts = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map((m) =>
        decodeXmlEntities(m[1]).trim()
      );
      const clean = texts.filter(Boolean).join(' ');
      if (clean) slides.push(`--- Slide ${i + 1} ---\n${clean}`);
    }
    return {
      text: slides.join('\n\n') || '[Empty PowerPoint presentation]',
      summaryMeta: `PowerPoint · ${slidePaths.length} slide${slidePaths.length === 1 ? '' : 's'}`,
      warnings: [],
    };
  }

  if (ext === 'odt') {
    const xml = (await zip.file('content.xml')?.async('text')) ?? '';
    const clean = decodeXmlEntities(xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    return {
      text: clean || '[Empty ODT document]',
      summaryMeta: 'OpenDocument ODT',
      warnings: [],
    };
  }

  return { text: '', summaryMeta: ext.toUpperCase(), warnings: [] };
}

export function parseLegacyDocBuffer(buffer: ArrayBuffer): {
  text: string;
  warnings: string[];
} {
  const bytes = new Uint8Array(buffer);
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 512));
  if (/^\s*\{\\rtf/i.test(headText)) {
    const raw = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const stripped = raw
      .replace(/\\par[d]?\b/gi, '\n')
      .replace(/\\tab\b/gi, '\t')
      .replace(/\\[a-z]+-?\d* ?/gi, '')
      .replace(/[{}]/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return { text: stripped.slice(0, 60000), warnings: [] };
  }

  if (/^\s*(<html|<body|<!doctype|<\?xml)/i.test(headText)) {
    const stripped = new TextDecoder('utf-8', { fatal: false })
      .decode(bytes)
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { text: stripped.slice(0, 60000), warnings: [] };
  }

  // Recover readable ASCII / UTF-16LE spans from legacy binary .doc/.ppt
  const asciiSpans =
    new TextDecoder('latin1')
      .decode(bytes)
      .match(/[A-Za-z0-9.,:;!?'"%/()\-_@#&\s]{6,}/g) ?? [];
  const cleaned = asciiSpans
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(
      (s) =>
        s.length >= 6 &&
        !/^(Root Entry|WordDocument|SummaryInformation|DocumentSummaryInformation|Microsoft Word)$/i.test(
          s
        )
    )
    .slice(0, 600)
    .join('\n');

  return {
    text: cleaned || '[Binary .doc file attached — minimal readable text extracted]',
    warnings: cleaned
      ? []
      : ['Binary .doc contained limited plain text. Save as .docx or .pdf for full formatting.'],
  };
}

export async function parseDocumentBytes(params: {
  name: string;
  mimeType: string;
  size: number;
  bytes: ArrayBuffer;
}): Promise<ParsedDocumentResult> {
  const ext = params.name.split('.').pop()?.toLowerCase() ?? '';
  const { bytes, name, size, mimeType } = params;

  if (size === 0 || bytes.byteLength === 0) {
    throw new Error(`${name} is empty (0 bytes).`);
  }

  if (ext === 'pdf') {
    const parsed = await parsePdfBuffer(bytes);
    return {
      name,
      ext,
      size,
      mimeType: mimeType || 'application/pdf',
      content: parsed.text.slice(0, 60000),
      summaryMeta: `PDF · ${parsed.pageCount} page${parsed.pageCount === 1 ? '' : 's'}`,
      warnings: parsed.warnings,
      isScannedPdf: parsed.isScannedPdf,
    };
  }

  if (ext === 'docx') {
    const parsed = await parseDocxBuffer(bytes);
    return {
      name,
      ext,
      size,
      mimeType: mimeType || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      content: parsed.text.slice(0, 60000),
      summaryMeta: `Word DOCX · ${Math.max(1, Math.round(parsed.text.length / 1000))}k chars`,
      warnings: parsed.warnings,
    };
  }

  if (ext === 'doc' || ext === 'rtf' || ext === 'ppt') {
    const parsed = parseLegacyDocBuffer(bytes);
    return {
      name,
      ext,
      size,
      mimeType: mimeType || 'application/msword',
      content: parsed.text.slice(0, 60000),
      summaryMeta: `${ext.toUpperCase()} Document`,
      warnings: parsed.warnings,
    };
  }

  if (ext === 'pptx' || ext === 'odt') {
    const parsed = await parseZipOfficeText(bytes, ext);
    return {
      name,
      ext,
      size,
      mimeType: mimeType || 'application/octet-stream',
      content: parsed.text.slice(0, 60000),
      summaryMeta: parsed.summaryMeta,
      warnings: parsed.warnings,
    };
  }

  if (ext === 'xlsx') {
    const parsed = await parseXlsxBuffer(bytes);
    return {
      name,
      ext,
      size,
      mimeType: mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      content: parsed.markdown.slice(0, 60000),
      summaryMeta: `Excel XLSX · ${parsed.sheetCount} sheet${parsed.sheetCount === 1 ? '' : 's'}`,
      warnings: parsed.warnings,
    };
  }

  if (ext === 'xls') {
    const parsed = parseLegacyXlsBuffer(bytes);
    return {
      name,
      ext,
      size,
      mimeType: mimeType || 'application/vnd.ms-excel',
      content: parsed.text.slice(0, 60000),
      summaryMeta: 'Legacy XLS',
      warnings: parsed.warnings,
    };
  }

  const decoded = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes)).replace(/^\uFEFF/, '');
  if (decoded.includes('\u0000')) {
    const asciiStrings =
      new TextDecoder('latin1')
        .decode(new Uint8Array(bytes))
        .match(/[A-Za-z0-9.,:;!?'"%/()\-_@#&\s]{6,}/g) ?? [];
    const preview = asciiStrings.slice(0, 300).join('\n');
    return {
      name,
      ext: ext || 'bin',
      size,
      mimeType: mimeType || 'application/octet-stream',
      content:
        preview ||
        `[Attached file: ${name}, type: ${mimeType || 'binary'}, size: ${Math.round(size / 1024)} KB]`,
      summaryMeta: `${(ext || 'FILE').toUpperCase()} · ${Math.max(1, Math.round(size / 1024))} KB`,
      warnings: [],
    };
  }

  const lineCount = decoded.split(/\r?\n/).length;
  return {
    name,
    ext: ext || 'txt',
    size,
    mimeType: mimeType || 'text/plain',
    content: decoded.slice(0, 60000),
    summaryMeta: `${(ext || 'TXT').toUpperCase()} · ${lineCount} lines`,
    warnings: [],
  };
}
