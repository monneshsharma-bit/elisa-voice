import type { GeneratedProjectFile } from '../types/chat';

export type ExportDocFormat = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'csv' | 'txt' | 'html' | 'zip';

function sanitizeFilename(title: string, ext: string): string {
  const base =
    (title || 'elisa-document')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 52) || 'elisa-document';
  return `${base}.${ext}`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseMarkdownTableRows(content: string): string[][] {
  const lines = content.split(/\r?\n/);
  const rows: string[][] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) continue;
    const cells = trimmed
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim());
    // Skip separator row like |---|---|
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    rows.push(cells);
  }
  return rows;
}

function contentToRows(content: string): string[][] {
  const tableRows = parseMarkdownTableRows(content);
  if (tableRows.length >= 2) return tableRows;
  const rows: string[][] = [['Line', 'Content']];
  content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((line, idx) => {
      rows.push([String(idx + 1), line.replace(/^#+\s*/, '').replace(/^[-*]\s*/, '')]);
    });
  return rows;
}

export async function generateAndDownloadDocument(params: {
  format: ExportDocFormat;
  title: string;
  content: string;
  projectFiles?: GeneratedProjectFile[];
}): Promise<string> {
  const { format, title, content, projectFiles } = params;
  const cleanTitle = title.trim() || 'ELISA-VOICE Document';
  const bodyText = content || '';
  const filename = sanitizeFilename(cleanTitle, format);

  if (format === 'txt') {
    const blob = new Blob([`${cleanTitle}\n${'='.repeat(cleanTitle.length)}\n\n${bodyText}`], {
      type: 'text/plain;charset=utf-8',
    });
    triggerBlobDownload(blob, filename);
    return filename;
  }

  if (format === 'html') {
    const safeTitle = escapeHtml(cleanTitle);
    const bodyHtml = bodyText
      .split(/\n{2,}/)
      .map((block) => {
        const t = block.trim();
        if (t.startsWith('### ')) return `<h3>${escapeHtml(t.slice(4))}</h3>`;
        if (t.startsWith('## ')) return `<h2>${escapeHtml(t.slice(3))}</h2>`;
        if (t.startsWith('# ')) return `<h1>${escapeHtml(t.slice(2))}</h1>`;
        return `<p>${escapeHtml(t).replace(/\n/g, '<br/>')}</p>`;
      })
      .join('\n');
    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 820px; margin: 40px auto; padding: 0 24px; line-height: 1.65; color: #0f172a; }
    h1, h2, h3 { color: #0c4a6e; }
    p { margin: 12px 0; white-space: normal; }
    footer { margin-top: 40px; padding-top: 12px; border-top: 1px solid #cbd5e1; font-size: 12px; color: #64748b; }
  </style>
</head>
<body>
  <h1>${safeTitle}</h1>
  ${bodyHtml}
  <footer>Generated with ELISA-VOICE</footer>
</body>
</html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    triggerBlobDownload(blob, filename);
    return filename;
  }

  if (format === 'csv') {
    const rows = contentToRows(bodyText);
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    triggerBlobDownload(blob, filename);
    return filename;
  }

  if (format === 'xlsx') {
    const XLSX = await import('xlsx');
    const rows = contentToRows(bodyText);
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'ELISA Data');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const blob = new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    triggerBlobDownload(blob, filename);
    return filename;
  }

  if (format === 'pdf') {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 48;
    const maxWidth = pageWidth - margin * 2;
    let y = margin;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    const titleLines = doc.splitTextToSize(cleanTitle, maxWidth) as string[];
    for (const tl of titleLines) {
      doc.text(tl, margin, y);
      y += 22;
    }
    y += 10;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    const paragraphs = bodyText.split(/\r?\n/);
    for (const rawLine of paragraphs) {
      const cleanLine = rawLine.replace(/\*\*/g, '').replace(/^#+\s*/, '');
      if (!cleanLine.trim()) {
        y += 8;
        continue;
      }
      const wrapped = doc.splitTextToSize(cleanLine, maxWidth) as string[];
      for (const line of wrapped) {
        if (y > pageHeight - margin) {
          doc.addPage();
          y = margin;
        }
        doc.text(line, margin, y);
        y += 15;
      }
    }
    doc.save(filename);
    return filename;
  }

  if (format === 'docx') {
    const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await import('docx');
    const paragraphs = [
      new Paragraph({
        text: cleanTitle,
        heading: HeadingLevel.TITLE,
        spacing: { after: 240 },
      }),
    ];
    for (const rawLine of bodyText.split(/\r?\n/)) {
      const t = rawLine.trim();
      if (!t) {
        paragraphs.push(new Paragraph({ text: '' }));
      } else if (t.startsWith('### ')) {
        paragraphs.push(new Paragraph({ text: t.slice(4), heading: HeadingLevel.HEADING_3 }));
      } else if (t.startsWith('## ')) {
        paragraphs.push(new Paragraph({ text: t.slice(3), heading: HeadingLevel.HEADING_2 }));
      } else if (t.startsWith('# ')) {
        paragraphs.push(new Paragraph({ text: t.slice(2), heading: HeadingLevel.HEADING_1 }));
      } else if (t.startsWith('- ') || t.startsWith('* ')) {
        paragraphs.push(
          new Paragraph({
            text: t.slice(2).replace(/\*\*/g, ''),
            bullet: { level: 0 },
          })
        );
      } else {
        paragraphs.push(
          new Paragraph({
            children: [new TextRun(t.replace(/\*\*/g, ''))],
            spacing: { after: 100 },
          })
        );
      }
    }
    const docxFile = new Document({ sections: [{ children: paragraphs }] });
    const blob = await Packer.toBlob(docxFile);
    triggerBlobDownload(blob, filename);
    return filename;
  }

  if (format === 'pptx') {
    const { default: PptxGenJS } = await import('pptxgenjs');
    const pptx = new PptxGenJS();
    pptx.layout = 'LAYOUT_16x9';

    // Title slide
    const cover = pptx.addSlide();
    cover.background = { color: '0B1120' };
    cover.addText(cleanTitle, {
      x: 0.7,
      y: 2.0,
      w: 8.6,
      h: 1.4,
      fontSize: 34,
      bold: true,
      color: 'FFFFFF',
    });
    cover.addText('Generated by ELISA-VOICE', {
      x: 0.7,
      y: 3.6,
      w: 8.6,
      h: 0.5,
      fontSize: 14,
      color: '38BDF8',
    });

    // Content slides split by markdown headings or chunks
    const sections = bodyText
      .split(/\n(?=#{1,3}\s+)/)
      .map((s) => s.trim())
      .filter(Boolean);
    const slidesToBuild = sections.length > 0 ? sections.slice(0, 12) : [bodyText.slice(0, 1500)];

    for (const section of slidesToBuild) {
      const lines = section.split(/\r?\n/).filter((l) => l.trim());
      const heading = (lines[0] || cleanTitle).replace(/^#+\s*/, '').replace(/\*\*/g, '').slice(0, 80);
      const rest = lines
        .slice(1)
        .map((l) => l.replace(/\*\*/g, '').replace(/^[-*]\s*/, '• '))
        .join('\n')
        .slice(0, 900);

      const slide = pptx.addSlide();
      slide.addText(heading, {
        x: 0.6,
        y: 0.45,
        w: 8.8,
        h: 0.8,
        fontSize: 22,
        bold: true,
        color: '0C4A6E',
      });
      slide.addText(rest || section.replace(/\*\*/g, '').slice(0, 900), {
        x: 0.6,
        y: 1.35,
        w: 8.8,
        h: 3.8,
        fontSize: 13.5,
        color: '1E293B',
        valign: 'top',
      });
    }

    await pptx.writeFile({ fileName: filename });
    return filename;
  }

  // ZIP bundle (project files or single document bundle)
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  if (projectFiles && projectFiles.length > 0) {
    for (const f of projectFiles) {
      const safePath = f.path.replace(/^\/+/, '').replace(/\.\./g, '') || 'file.txt';
      zip.file(safePath, f.content);
    }
  } else {
    zip.file('README.md', `# ${cleanTitle}\n\n${bodyText}`);
    zip.file('document.txt', `${cleanTitle}\n\n${bodyText}`);
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(zipBlob, filename);
  return filename;
}

export function extractCodeProjectFiles(markdown: string): GeneratedProjectFile[] {
  const regex = /```([a-zA-Z0-9_-]*)(?:[^\n]*)\n([\s\S]*?)```/g;
  const files: GeneratedProjectFile[] = [];
  let match: RegExpExecArray | null;
  let idx = 1;

  while ((match = regex.exec(markdown)) !== null) {
    const lang = (match[1] || 'txt').toLowerCase();
    const code = match[2] || '';
    if (code.trim().length < 20) continue;

    let defaultName = `file-${idx}.${lang === 'javascript' ? 'js' : lang === 'typescript' ? 'ts' : lang === 'python' ? 'py' : lang === 'markdown' ? 'md' : lang || 'txt'}`;
    if (lang === 'html' && !files.some((f) => f.path === 'index.html')) {
      defaultName = 'index.html';
    } else if (lang === 'css' && !files.some((f) => f.path === 'styles.css')) {
      defaultName = 'styles.css';
    } else if ((lang === 'js' || lang === 'javascript') && !files.some((f) => f.path === 'app.js')) {
      defaultName = 'app.js';
    }

    // Try to detect filename from preceding comment
    const firstLine = code.split(/\r?\n/, 1)[0] || '';
    const nameMatch = firstLine.match(/(?:\/\/|<!--|#)\s*(?:file:\s*)?([a-zA-Z0-9_.-]+\.[a-zA-Z0-9]+)/i);
    const finalPath = nameMatch ? nameMatch[1] : defaultName;

    files.push({
      path: finalPath,
      language: lang,
      content: code,
    });
    idx += 1;
  }

  return files;
}

export function buildPreviewHtml(files: GeneratedProjectFile[]): string | null {
  const htmlFile = files.find((f) => f.path.endsWith('.html') || f.language === 'html');
  if (!htmlFile) return null;
  let html = htmlFile.content;
  const cssFile = files.find((f) => f.path.endsWith('.css') || f.language === 'css');
  const jsFile = files.find((f) => f.path.endsWith('.js') || f.language === 'js' || f.language === 'javascript');

  if (cssFile && !html.includes(cssFile.content.slice(0, 40))) {
    if (html.includes('</head>')) {
      html = html.replace('</head>', `<style>${cssFile.content}</style></head>`);
    } else {
      html = `<style>${cssFile.content}</style>${html}`;
    }
  }
  if (jsFile && !html.includes(jsFile.content.slice(0, 40))) {
    if (html.includes('</body>')) {
      html = html.replace('</body>', `<script>${jsFile.content}</script></body>`);
    } else {
      html = `${html}<script>${jsFile.content}</script>`;
    }
  }
  return html;
}
