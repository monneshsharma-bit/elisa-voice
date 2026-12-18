import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';
import JSZip from 'jszip';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export const DOCUMENT_EXTENSIONS = new Set([
  'pdf',
  'docx',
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
  'html',
  'css',
  'sql',
  'yaml',
  'yml',
  'xml',
  'log',
]);

export interface ParsedDocumentResult {
  name: string;
  ext: string;
  size: number;
  mimeType: string;
  content: string;
  summaryMeta: string;
  warnings: string[];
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
    warnings.push(
      'No selectable text found inside this PDF (it may contain scanned images only). Try sharing screenshots of key pages.'
    );
    return {
      text: '[PDF contained 0 selectable text characters — scanned or image-only PDF]',
      pageCount: totalPages,
      warnings,
    };
  }

  return {
    text: pageChunks.join('\n\n'),
    pageCount: totalPages,
    warnings,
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
    throw new Error(`${name} appears to contain binary/corrupt data rather than readable text.`);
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
