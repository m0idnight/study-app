import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import dns from 'dns/promises';
import multer from 'multer';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
// Fast multi-model fallback chain (all standard/free-tier supported via @google/genai Interactions API)
const MODEL_CHAIN: ReadonlyArray<{ id: string; supportsMinimal: boolean }> = [
  { id: 'gemini-3.5-flash-lite', supportsMinimal: true },
  { id: 'gemini-helium', supportsMinimal: true },
  { id: 'gemini-4-hydrogen', supportsMinimal: false },
];
const PER_MODEL_TIMEOUT_MS = 35_000;

// Shared configurable upload limits (single source of truth for frontend & backend)
// No separate per-file limit: any single file can be up to the combined 200 MB upload limit.
const MAX_FILES = Math.max(1, Math.min(20, Number(process.env.SHELLY_MAX_FILES) || 10));
const MAX_COMBINED_MB = Math.max(1, Math.min(200, Number(process.env.SHELLY_MAX_COMBINED_MB) || 200));
const MAX_FILE_MB = MAX_COMBINED_MB;
const MAX_FILE_BYTES = MAX_COMBINED_MB * 1024 * 1024;
const MAX_COMBINED_BYTES = MAX_COMBINED_MB * 1024 * 1024;
const MAX_ZIP_ENTRIES = 1500;
const MAX_ZIP_UNCOMPRESSED_BYTES = 250 * 1024 * 1024;
const CHUNK_SIZE = 16000;
const SUMMARIZE_SINGLE_PASS_CHARS = 60000;
const SUMMARIZE_CHUNK_SIZE = 28000;
const MAX_EXTRACTED_CHARS = 350000;

const ALLOWED_EXTENSIONS = new Set(['pdf', 'docx', 'pptx', 'txt', 'jpg', 'jpeg', 'png', 'webp']);

const EXTENSION_MIME_MAP: Record<string, string[]> = {
  pdf: ['application/pdf', 'application/x-pdf', 'application/acrobat', 'application/vnd.pdf', 'application/octet-stream'],
  docx: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/zip',
    'application/x-zip-compressed',
    'application/octet-stream',
  ],
  pptx: [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/zip',
    'application/x-zip-compressed',
    'application/octet-stream',
  ],
  txt: ['text/plain', 'text/markdown', 'text/x-markdown', 'text/csv', 'application/octet-stream'],
  jpg: ['image/jpeg', 'image/jpg', 'image/pjpeg', 'application/octet-stream'],
  jpeg: ['image/jpeg', 'image/jpg', 'image/pjpeg', 'application/octet-stream'],
  png: ['image/png', 'application/x-png', 'application/octet-stream'],
  webp: ['image/webp', 'application/octet-stream'],
};

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Shared Gemini client (server-side only)
function getGeminiClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Shelly AI is not configured yet. Please check GEMINI_API_KEY in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getHttpStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const e = err as Record<string, unknown>;
  if (typeof e.status === 'number') return e.status;
  if (typeof e.statusCode === 'number') return e.statusCode;
  return undefined;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const code = getHttpStatus(err);
  const raw = err instanceof Error ? err.message : String(err);

  if (!process.env.GEMINI_API_KEY || raw.includes('GEMINI_API_KEY')) {
    return {
      status: 503,
      message: 'Shelly AI is missing its API key. Please check Settings > Secrets.',
    };
  }
  if (code === 403 || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'Your Gemini API key could not be verified. Please check it in Settings > Secrets.',
    };
  }
  if (code === 429 || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Shelly AI is taking a quick breather due to rate limits. Please wait a moment and retry.',
    };
  }
  if (code === 404 || raw.includes('NOT_FOUND')) {
    return {
      status: 502,
      message: 'The configured AI model is currently unavailable. Please try again shortly.',
    };
  }
  return {
    status: code && code >= 400 && code < 600 ? code : 502,
    message: raw.length > 220 ? 'Shelly could not finish generating right now. Please try again.' : raw,
  };
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error(`${label} timed out after ${Math.round(ms / 1000)}s`);
          (timeoutErr as unknown as { status: number }).status = 408;
          reject(timeoutErr);
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const i = nextIndex++;
      results[i] = await worker(items[i], i);
    }
  });
  await Promise.all(runners);
  return results;
}

async function callGeminiText(params: {
  systemInstruction: string;
  input:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
      >;
  schema?: Record<string, unknown>;
  json?: boolean;
  thinkingLevel?: 'minimal' | 'low' | 'medium';
}): Promise<string> {
  const ai = getGeminiClient();
  let lastError: unknown;

  for (let i = 0; i < MODEL_CHAIN.length; i++) {
    const candidate = MODEL_CHAIN[i];
    const requestedLevel = params.thinkingLevel ?? 'minimal';
    const effectiveLevel =
      requestedLevel === 'minimal' && !candidate.supportsMinimal ? 'low' : requestedLevel;

    try {
      const responseFormat = params.json
        ? params.schema
          ? { type: 'text' as const, mime_type: 'application/json' as const, schema: params.schema }
          : { type: 'text' as const, mime_type: 'application/json' as const }
        : undefined;

      const interaction = await withTimeout(
        ai.interactions.create({
          model: candidate.id,
          input: params.input as Parameters<typeof ai.interactions.create>[0]['input'],
          system_instruction: params.systemInstruction,
          store: false,
          ...(responseFormat ? { response_format: responseFormat } : {}),
          generation_config: { thinking_level: effectiveLevel },
        }),
        PER_MODEL_TIMEOUT_MS,
        `Model ${candidate.id}`
      );

      const text = interaction.output_text?.trim();
      if (!text) {
        const emptyErr = new Error('Shelly received an empty response. Please try again.');
        (emptyErr as unknown as { status: number }).status = 502;
        throw emptyErr;
      }
      return text;
    } catch (err) {
      lastError = err;
      const status = getHttpStatus(err);
      const raw = err instanceof Error ? err.message : String(err);
      const shouldFailover =
        status === 404 ||
        status === 408 ||
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        raw.includes('RESOURCE_EXHAUSTED') ||
        raw.includes('NOT_FOUND') ||
        raw.includes('empty response') ||
        raw.includes('timed out');

      // Non-retryable client/auth errors (e.g. invalid API key 403) fail fast
      if (!shouldFailover || i === MODEL_CHAIN.length - 1) {
        throw err;
      }
      await sleep(status === 429 ? 250 : 120);
    }
  }
  throw lastError;
}

function decodeJsonSafe(raw: string): unknown {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function splitTextIntoChunks(text: string, chunkSize = CHUNK_SIZE): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  if (clean.length <= chunkSize) return [clean];

  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + chunkSize, clean.length);
    if (end < clean.length) {
      // Try not to split mid-paragraph or mid-sentence
      const paragraphBreak = clean.lastIndexOf('\n\n', end);
      const sentenceBreak = clean.lastIndexOf('. ', end);
      const lineBreak = clean.lastIndexOf('\n', end);
      if (paragraphBreak > start + chunkSize * 0.55) {
        end = paragraphBreak + 2;
      } else if (sentenceBreak > start + chunkSize * 0.65) {
        end = sentenceBreak + 2;
      } else if (lineBreak > start + chunkSize * 0.65) {
        end = lineBreak + 1;
      }
    }
    const piece = clean.slice(start, end).trim();
    if (piece) chunks.push(piece);
    start = end;
  }
  return chunks;
}

function distributeCount(total: number, numChunks: number): number[] {
  if (numChunks <= 0) return [];
  const base = Math.floor(total / numChunks);
  const remainder = total % numChunks;
  return Array.from({ length: numChunks }, (_, i) => base + (i < remainder ? 1 : 0));
}

function normalizeTextForMatch(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function stripStrayLatex(text: string): string {
  return text
    .replace(/\\rightarrow|\\to\b/g, '→')
    .replace(/\\leftarrow/g, '←')
    .replace(/\\leftrightarrow/g, '↔')
    .replace(/\\times/g, '×')
    .replace(/\\leq|\\le\b/g, '≤')
    .replace(/\\geq|\\ge\b/g, '≥')
    .replace(/\\approx|\\sim\b/g, '≈')
    .replace(/\\pm/g, '±')
    .replace(/\\text\{([^{}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^{}]*)\}/g, '$1')
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$\n]{1,60})\$/g, '$1');
}

function verifyMagicBytes(buffer: Buffer, ext: string): boolean {
  if (buffer.length < 4) return ext === 'txt' && buffer.length > 0;
  switch (ext) {
    case 'pdf':
      return buffer.subarray(0, 4).toString('ascii') === '%PDF';
    case 'docx':
    case 'pptx':
      return buffer[0] === 0x50 && buffer[1] === 0x4b; // PK zip header
    case 'png':
      return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    case 'jpg':
    case 'jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'txt':
      // Reject obvious binary files containing null bytes
      return !buffer.subarray(0, Math.min(buffer.length, 4096)).includes(0x00);
    default:
      return false;
  }
}

async function guardZipSafety(buffer: Buffer): Promise<JSZip> {
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files);
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new Error('This document archive contains too many internal entries to process safely.');
  }
  let uncompressedEstimate = 0;
  for (const entry of entries) {
    if (entry.dir) continue;
    const data = entry as unknown as { _data?: { uncompressedSize?: number } };
    if (typeof data._data?.uncompressedSize === 'number') {
      uncompressedEstimate += data._data.uncompressedSize;
    }
    if (uncompressedEstimate > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error('This document exceeds the safe extraction size limit.');
    }
  }
  return zip;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractXmlTextRuns(xml: string, paragraphTag = 'a:p', textTag = 'a:t'): string {
  const paragraphRegex = new RegExp(`<${paragraphTag}[^>]*>([\\s\\S]*?)<\\/${paragraphTag}>`, 'g');
  const textRegex = new RegExp(`<${textTag}[^>]*>([\\s\\S]*?)<\\/${textTag}>`, 'g');
  const paragraphs: string[] = [];
  let pMatch: RegExpExecArray | null;
  while ((pMatch = paragraphRegex.exec(xml)) !== null) {
    const inner = pMatch[1];
    const parts: string[] = [];
    let tMatch: RegExpExecArray | null;
    textRegex.lastIndex = 0;
    while ((tMatch = textRegex.exec(inner)) !== null) {
      const value = decodeXmlEntities(tMatch[1]).trim();
      if (value) parts.push(value);
    }
    const line = parts.join(' ').trim();
    if (line) paragraphs.push(line);
  }
  return paragraphs.join('\n');
}

async function extractDocxText(buffer: Buffer): Promise<{ text: string; warnings: string[] }> {
  const zip = await guardZipSafety(buffer);
  const warnings: string[] = [];
  let text = '';

  try {
    const result = await mammoth.extractRawText({ buffer });
    text = result.value.trim();
  } catch {
    warnings.push('Used fallback XML extraction for this Word document.');
  }

  // Fallback XML extraction if mammoth returned empty
  if (text.length < 15) {
    const docXml = zip.file('word/document.xml');
    if (docXml) {
      const xml = await docXml.async('text');
      text = extractXmlTextRuns(xml, 'w:p', 'w:t');
    }
  }

  return { text: text.trim(), warnings };
}

async function extractPptxText(buffer: Buffer): Promise<{ text: string; slideCount: number }> {
  const zip = await guardZipSafety(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)/i)?.[1] ?? '0', 10);
      const nb = parseInt(b.match(/slide(\d+)/i)?.[1] ?? '0', 10);
      return na - nb;
    });

  if (slideFiles.length === 0) {
    throw new Error('No slides could be found in this PowerPoint file.');
  }

  const sections: string[] = [];
  for (let i = 0; i < slideFiles.length; i++) {
    const slideNum = slideFiles[i].match(/slide(\d+)/i)?.[1] ?? String(i + 1);
    const xml = await zip.file(slideFiles[i])!.async('text');
    const slideText = extractXmlTextRuns(xml, 'a:p', 'a:t');
    let notesText = '';
    const notesFile = zip.file(`ppt/notesSlides/notesSlide${slideNum}.xml`);
    if (notesFile) {
      try {
        const notesXml = await notesFile.async('text');
        notesText = extractXmlTextRuns(notesXml, 'a:p', 'a:t');
      } catch {
        // Ignore unreadable speaker notes
      }
    }
    const combined = [slideText, notesText ? `Speaker notes: ${notesText}` : ''].filter(Boolean).join('\n');
    if (combined) {
      sections.push(`Slide ${i + 1}:\n${combined}`);
    }
  }

  return {
    text: sections.join('\n\n').trim(),
    slideCount: slideFiles.length,
  };
}

function stripPdfPageMarkers(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/^\s*--\s*\d+\s+of\s+\d+\s*--\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function extractPdfText(buffer: Buffer): Promise<{ text: string; pageCount: number; usedOcr: boolean; warnings: string[] }> {
  const warnings: string[] = [];
  let text = '';
  let pageCount = 0;

  try {
    const parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    await parser.destroy();
    text = stripPdfPageMarkers(result.text ?? '');
    pageCount = result.total ?? (Array.isArray(result.pages) ? result.pages.length : 0);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/password|encrypt/i.test(msg)) {
      throw new Error('This PDF is password-protected. Please remove the password and try uploading again.');
    }
    warnings.push('Standard PDF text reader struggled; attempting AI document reading.');
  }

  // Automatic OCR fallback for scanned PDFs with little or no readable text
  if (text.length < 60) {
    if (process.env.GEMINI_API_KEY && buffer.length <= 18 * 1024 * 1024) {
      try {
        const ocrText = await callGeminiText({
          systemInstruction:
            'You are a careful document reader. Transcribe all readable text, headings, labels, bullet points, and table contents from the attached PDF accurately and in order. Do not invent facts or add outside commentary.',
          input: [
            {
              type: 'document',
              mime_type: 'application/pdf',
              data: buffer.toString('base64'),
            },
            {
              type: 'text',
              text: 'Extract all readable study material text from this PDF, preserving headings, lists, and tables in clean plain text or Markdown.',
            },
          ],
          thinkingLevel: 'low',
        });
        if (ocrText.trim().length > text.length) {
          return { text: ocrText.trim(), pageCount, usedOcr: true, warnings };
        }
      } catch {
        warnings.push('Scanned PDF OCR could not complete automatically.');
      }
    } else if (text.length === 0 && buffer.length > 18 * 1024 * 1024) {
      throw new Error(
        'This large PDF appears to be scanned images with no selectable text (over 18 MB for automatic OCR). Try compressing it under 18 MB, uploading page screenshots, or pasting the notes.'
      );
    }
  }

  return { text, pageCount, usedOcr: false, warnings };
}

async function extractImageText(buffer: Buffer, mimeType: string, originalName: string): Promise<string> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Image reading requires GEMINI_API_KEY to be configured in Settings > Secrets.');
  }
  const text = await callGeminiText({
    systemInstruction:
      'You are Shelly, a careful study-material OCR assistant. Transcribe all readable text from the image accurately (notes, slides, diagrams, tables, labels). Keep layout hierarchy clear. If it is a diagram or chart without much text, briefly describe the factual labels and relationships shown. Never invent information.',
    input: [
      {
        type: 'image',
        mime_type: mimeType,
        data: buffer.toString('base64'),
      },
      {
        type: 'text',
        text: `Transcribe and organize all readable study content from "${originalName}".`,
      },
    ],
    thinkingLevel: 'low',
  });
  return text.trim();
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_BYTES,
    files: MAX_FILES,
  },
});

// --- API ROUTES ---

app.get('/api/config', (_req, res) => {
  res.json({
    maxFileMb: MAX_FILE_MB,
    maxFiles: MAX_FILES,
    maxCombinedMb: MAX_COMBINED_MB,
    supportedFormats: ['PDF', 'DOCX', 'PPTX', 'TXT', 'JPG', 'JPEG', 'PNG', 'WEBP'],
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
});

const chunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 12 * 1024 * 1024,
    files: 1,
  },
});

type ExtractedMaterialResult = {
  originalName: string;
  mimeType: string;
  extension: string;
  fileSize: number;
  sha256: string;
  sourceText: string;
  pageCount?: number;
  usedOcr?: boolean;
  extractionStatus: 'success' | 'warning' | 'error';
  warnings: string[];
  error?: string;
};

async function extractSingleMaterial(params: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
}): Promise<ExtractedMaterialResult> {
  const safeName = path.basename(params.originalName).slice(0, 180);
  const ext = path.extname(safeName).replace('.', '').toLowerCase();
  const normalizedMime = (params.mimeType || '').split(';')[0].trim().toLowerCase();
  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      originalName: safeName,
      mimeType: normalizedMime || 'application/octet-stream',
      extension: ext || 'unknown',
      fileSize: params.buffer.length,
      sha256,
      sourceText: '',
      extractionStatus: 'error',
      warnings: [],
      error: `Unsupported file format (.${ext || 'unknown'}). Allowed: PDF, DOCX, PPTX, TXT, JPG, PNG, WEBP.`,
    };
  }

  if (params.buffer.length === 0) {
    return {
      originalName: safeName,
      mimeType: normalizedMime || 'application/octet-stream',
      extension: ext,
      fileSize: 0,
      sha256,
      sourceText: '',
      extractionStatus: 'error',
      warnings: [],
      error: 'This file is empty and contains no readable content.',
    };
  }

  // Verify real file content using magic bytes (trust content over quirky browser MIME aliases)
  if (!verifyMagicBytes(params.buffer, ext)) {
    const allowedMimes = EXTENSION_MIME_MAP[ext] ?? [];
    const mimeMatches = !normalizedMime || allowedMimes.includes(normalizedMime);
    return {
      originalName: safeName,
      mimeType: normalizedMime || 'application/octet-stream',
      extension: ext,
      fileSize: params.buffer.length,
      sha256,
      sourceText: '',
      extractionStatus: 'error',
      warnings: [],
      error: mimeMatches
        ? `This .${ext} file appears corrupted or does not match its declared file format.`
        : `File content does not match .${ext} (received ${normalizedMime}).`,
    };
  }

  try {
    let sourceText = '';
    let pageCount: number | undefined;
    let usedOcr = false;
    const warnings: string[] = [];

    if (ext === 'txt') {
      sourceText = params.buffer.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
    } else if (ext === 'docx') {
      const out = await extractDocxText(params.buffer);
      sourceText = out.text;
      warnings.push(...out.warnings);
    } else if (ext === 'pptx') {
      const out = await extractPptxText(params.buffer);
      sourceText = out.text;
      pageCount = out.slideCount;
    } else if (ext === 'pdf') {
      const out = await extractPdfText(params.buffer);
      sourceText = out.text;
      pageCount = out.pageCount || undefined;
      usedOcr = out.usedOcr;
      warnings.push(...out.warnings);
    } else if (ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'webp') {
      const imageMime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
      sourceText = await extractImageText(params.buffer, imageMime, safeName);
      usedOcr = true;
    }

    if (!sourceText || sourceText.trim().length === 0) {
      return {
        originalName: safeName,
        mimeType: normalizedMime || 'application/octet-stream',
        extension: ext,
        fileSize: params.buffer.length,
        sha256,
        sourceText: '',
        pageCount,
        usedOcr,
        extractionStatus: 'error',
        warnings,
        error: 'No readable text could be extracted from this file. Try a clearer copy or paste notes manually.',
      };
    }

    if (sourceText.length > MAX_EXTRACTED_CHARS) {
      sourceText = sourceText.slice(0, MAX_EXTRACTED_CHARS);
      warnings.push(`Very large document truncated to ${MAX_EXTRACTED_CHARS.toLocaleString()} characters for smooth processing.`);
    }

    return {
      originalName: safeName,
      mimeType: normalizedMime || (ext === 'jpg' ? 'image/jpeg' : `application/${ext}`),
      extension: ext,
      fileSize: params.buffer.length,
      sha256,
      sourceText,
      pageCount,
      usedOcr,
      extractionStatus: warnings.length > 0 ? 'warning' : 'success',
      warnings,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Could not read this file.';
    return {
      originalName: safeName,
      mimeType: normalizedMime || 'application/octet-stream',
      extension: ext,
      fileSize: params.buffer.length,
      sha256,
      sourceText: '',
      extractionStatus: 'error',
      warnings: [],
      error: msg,
    };
  }
}

// Temporary session store for chunked uploads (bypasses Cloud Run 32 MB single-request cap)
interface ChunkSession {
  id: string;
  filePath: string;
  originalName: string;
  mimeType: string;
  expectedSize: number;
  receivedBytes: number;
  createdAt: number;
}
const chunkSessions = new Map<string, ChunkSession>();
const CHUNK_SESSION_TTL_MS = 15 * 60 * 1000;

function cleanupChunkSession(id: string) {
  const session = chunkSessions.get(id);
  if (!session) return;
  chunkSessions.delete(id);
  try {
    if (fs.existsSync(session.filePath)) fs.unlinkSync(session.filePath);
  } catch {
    // Ignore cleanup errors
  }
}

function purgeExpiredChunkSessions() {
  const now = Date.now();
  for (const [id, session] of chunkSessions.entries()) {
    if (now - session.createdAt > CHUNK_SESSION_TTL_MS) {
      cleanupChunkSession(id);
    }
  }
}

purgeExpiredChunkSessions();
const purgeTimer = setInterval(purgeExpiredChunkSessions, 60 * 60 * 1000);
if (typeof purgeTimer.unref === 'function') purgeTimer.unref();

const chunkInitSchema = z.object({
  originalName: z.string().min(1).max(200),
  mimeType: z.string().max(120).optional().default(''),
  fileSize: z.number().int().positive(),
});

app.post('/api/materials/upload/init', (req, res) => {
  purgeExpiredChunkSessions();
  const parsed = chunkInitSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid upload metadata.' });
  }
  const { originalName, mimeType, fileSize } = parsed.data;
  const safeName = path.basename(originalName).slice(0, 180);
  const ext = path.extname(safeName).replace('.', '').toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return res.status(400).json({
      error: `Unsupported file format (.${ext || 'unknown'}). Allowed: PDF, DOCX, PPTX, TXT, JPG, PNG, WEBP.`,
    });
  }
  if (fileSize > MAX_COMBINED_BYTES) {
    return res.status(413).json({
      error: `File exceeds the ${MAX_COMBINED_MB} MB total upload limit.`,
    });
  }

  const id = crypto.randomBytes(16).toString('hex');
  const filePath = path.join(os.tmpdir(), `shelly-upload-${id}.${ext}`);
  fs.writeFileSync(filePath, Buffer.alloc(0));
  chunkSessions.set(id, {
    id,
    filePath,
    originalName: safeName,
    mimeType,
    expectedSize: fileSize,
    receivedBytes: 0,
    createdAt: Date.now(),
  });
  return res.json({ uploadId: id });
});

app.post('/api/materials/upload/chunk', (req, res) => {
  purgeExpiredChunkSessions();
  chunkUpload.single('chunk')(req, res, (err: unknown) => {
    if (err) {
      return res.status(400).json({ error: 'Could not receive this file chunk. Please try again.' });
    }
    const uploadId = String(req.body?.uploadId ?? '');
    const session = chunkSessions.get(uploadId);
    if (!session) {
      return res.status(404).json({ error: 'Upload session expired. Please try uploading the file again.' });
    }
    const chunk = req.file;
    if (!chunk || chunk.buffer.length === 0) {
      return res.status(400).json({ error: 'Empty upload chunk received.' });
    }
    if (session.receivedBytes + chunk.buffer.length > MAX_COMBINED_BYTES) {
      cleanupChunkSession(uploadId);
      return res.status(413).json({ error: `File exceeds the ${MAX_COMBINED_MB} MB total upload limit.` });
    }
    try {
      fs.appendFileSync(session.filePath, chunk.buffer);
      session.receivedBytes += chunk.buffer.length;
      return res.json({ receivedBytes: session.receivedBytes });
    } catch {
      cleanupChunkSession(uploadId);
      return res.status(500).json({ error: 'Could not save uploaded file chunk on the server.' });
    }
  });
});

app.post('/api/materials/upload/complete', async (req, res) => {
  purgeExpiredChunkSessions();
  const uploadId = String(req.body?.uploadId ?? '');
  const session = chunkSessions.get(uploadId);
  if (!session) {
    return res.status(404).json({ error: 'Upload session expired. Please try uploading the file again.' });
  }
  try {
    const buffer = fs.readFileSync(session.filePath);
    const result = await extractSingleMaterial({
      buffer,
      originalName: session.originalName,
      mimeType: session.mimeType,
    });
    return res.json({ files: [result] });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Could not process the uploaded file.';
    return res.status(500).json({ error: msg });
  } finally {
    cleanupChunkSession(uploadId);
  }
});

app.post('/api/materials/extract', (req, res) => {
  upload.array('files', MAX_FILES)(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      if (uploadErr instanceof multer.MulterError) {
        if (uploadErr.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            error: `Upload exceeds the ${MAX_COMBINED_MB} MB total upload limit.`,
          });
        }
        if (uploadErr.code === 'LIMIT_FILE_COUNT') {
          return res.status(400).json({
            error: `You can upload up to ${MAX_FILES} files at a time.`,
          });
        }
      }
      return res.status(400).json({ error: 'Upload failed. Please check your selected files.' });
    }

    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) {
      return res.status(400).json({ error: 'Please select at least one study file to process.' });
    }

    const totalSize = files.reduce((sum, f) => sum + f.size, 0);
    if (totalSize > MAX_COMBINED_BYTES) {
      return res.status(413).json({
        error: `Combined upload size exceeds the ${MAX_COMBINED_MB} MB limit.`,
      });
    }

    const results: ExtractedMaterialResult[] = [];
    for (const file of files) {
      const result = await extractSingleMaterial({
        buffer: file.buffer,
        originalName: file.originalname,
        mimeType: file.mimetype,
      });
      results.push(result);
    }

    return res.json({ files: results });
  });
});

// --- AI SUMMARIZE ---
const summarizeSchema = z.object({
  sources: z.array(z.object({ title: z.string(), text: z.string() })).min(1),
  length: z.enum(['quick', 'balanced', 'detailed']).default('balanced'),
  format: z.enum(['organized', 'key_points', 'exam_revision', 'table']).default('organized'),
  focus: z.string().max(800).optional().default(''),
});

app.post('/api/ai/summarize', async (req, res) => {
  const parsed = summarizeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please include at least one source material before generating notes.' });
  }

  const { sources, length, format, focus } = parsed.data;
  const combinedSource = sources
    .map((s, i) => `SOURCE MATERIAL ${i + 1} (${s.title}):\n${s.text.trim()}`)
    .filter((s) => s.length > 0)
    .join('\n\n');

  if (combinedSource.trim().length < 20) {
    return res.status(400).json({ error: 'There is not enough readable text to create study notes.' });
  }

  const lengthInstructions: Record<string, string> = {
    quick: 'Keep the notes concise and high-yield. Include the most important concepts, exact definitions, key numbers, equations, and core facts.',
    balanced: 'Create moderately detailed, concrete notes. Explain every important concept clearly with exact facts, locations, numbers, formulas, mechanisms, and comparisons—without unnecessary repetition.',
    detailed: 'Create comprehensive, thorough notes. Explain every concept deeply and preserve all relevant facts, dates, quantities, formulas, mechanisms, exceptions, comparisons, and examples from the source.',
  };

  const formatInstructions: Record<string, string> = {
    organized: 'Use clear Markdown headings (##), subheadings (###), concise concrete explanations, and bullet points.',
    key_points: 'Prioritize concrete, testable information using crisp bullet points grouped under clear ## headings. Highlight exact facts, numbers, and terms.',
    exam_revision: 'Create exam-focused revision notes highlighting exact definitions, comparisons, cause-effect mechanisms, formulas, exceptions, and testable facts under ## headings. Use bold (**term**) for essential terms.',
    table: `Create study notes using MULTIPLE clearly separated topic sections.

MANDATORY OUTPUT STRUCTURE:
1. Divide the material into logical sections based on its actual topics.
2. Create a descriptive Markdown H2 heading (##) for every section.
3. Each heading MUST be on its own line OUTSIDE the table.
4. Under EVERY heading, create a separate Markdown table.
5. Do not combine all topics into one continuous table.
6. Do not put section headings inside table cells.

EXACT TABLE COLUMNS:
| Concept | Explanation | Important Details |
| --- | --- | --- |

COLUMN RULES:
- Keep column names exactly as shown.
- Give each concept its own row.
- Fill all three columns in every row using only supplied materials.
- Important Details must add concrete supporting details—exact numbers, yields, dates, locations, formulas, examples, exceptions, or functions—never just repeat Explanation.
- Never invent facts to fill a cell.
- Do not include citations or source lists.`,
  };

  const system = `You are Shelly, an accurate study-note writer. Create concrete, well-structured study notes using ONLY the supplied study materials. Never invent facts or introduce outside knowledge.

STRICT FORMATTING RULES:
- Output ONLY the study notes themselves. Start immediately with the first ## heading and end with the last note item. Do NOT include any greeting, preamble, sign-off, encouragement, or follow-up questions (e.g., never write "Here are your notes", "You've got this!", or "Feel free to ask").
- NEVER output LaTeX or math delimiters (no $...$, $$...$$, \\text{...}, \\frac{...}, \\rightarrow, \\sim). Always write formulas, ions, and symbols in clean readable plain text or Unicode (e.g., C₆H₁₂O₆, O₂, CO₂, H₂O, H⁺, NAD⁺, →, ~, ×, ≤, ≥).
- Preserve concrete specifics accurately: exact definitions, numbers, units, yields, dates, names, locations, equations, cause-and-effect steps, comparisons, and exceptions.`;

  const sourceTitles = sources
    .filter((s) => s.text.trim().length > 0)
    .map((s, i) => `${i + 1}. ${s.title}`)
    .join('\n');

  try {
    let summary = '';

    if (combinedSource.length <= SUMMARIZE_SINGLE_PASS_CHARS) {
      summary = await callGeminiText({
        systemInstruction: system,
        input: `${combinedSource}\n\nCreate one complete set of concrete study notes covering ALL source materials listed below:\n${sourceTitles}\n\nIMPORTANT:\n- Read and include EVERY source material and pasted note above (do not skip later files).\n- Preserve meaningful information, exact values, definitions, and unique facts from every file.\n- Do not treat short titles or slide text as empty.\n- Do not invent missing explanations.\n\nLENGTH:\n${lengthInstructions[length]}\n\nFORMAT:\n${formatInstructions[format]}\n\nAdditional student instructions:\n${focus.trim() || 'Organize the material clearly for focused studying.'}\n\nFollow the selected format and strict formatting rules faithfully.`,
        thinkingLevel: 'minimal',
      });
    } else {
      const chunks = splitTextIntoChunks(combinedSource, SUMMARIZE_CHUNK_SIZE).slice(0, 12);
      const chunkNotes = await runWithConcurrency(chunks, 3, async (chunk, i) => {
        const note = await callGeminiText({
          systemInstruction: system,
          input: `Section ${i + 1} of ${chunks.length}:\n\n${chunk}\n\nExtract accurate, concrete, source-grounded study notes from this section. Preserve meaningful headings, definitions, exact numbers, dates, formulas, facts, examples, and details. Do not invent information or use LaTeX.`,
          thinkingLevel: 'minimal',
        });
        return `### Section ${i + 1}\n${note}`;
      });
      summary = await callGeminiText({
        systemInstruction: system,
        input: `ALL source materials to cover:\n${sourceTitles}\n\nProcessed section notes:\n\n${chunkNotes.join('\n\n')}\n\nCreate the final polished study notes combining ALL sections and EVERY source listed above without losing unique concrete details.\n\nLENGTH:\n${lengthInstructions[length]}\n\nFORMAT:\n${formatInstructions[format]}\n\nAdditional student instructions:\n${focus.trim() || 'Organize the material clearly.'}\n\nFollow the selected format and strict formatting rules exactly.`,
        thinkingLevel: 'low',
      });
    }

    return res.json({ summary: stripStrayLatex(summary) });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// --- AI FLASHCARDS ---
const flashcardsSchema = z.object({
  sources: z.array(z.object({ title: z.string(), text: z.string() })).min(1),
  count: z.number().int().min(1).max(100).default(20),
});

app.post('/api/ai/flashcards', async (req, res) => {
  const parsed = flashcardsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please select a valid card count (1–100) and include study materials.' });
  }

  const { sources, count } = parsed.data;
  const fullText = sources
    .map((s) => `${s.title}\n${s.text.trim()}`)
    .filter((t) => t.trim().length > 0)
    .join('\n\n');

  if (fullText.trim().length < 20) {
    return res.status(400).json({ error: 'There is not enough readable text to generate flashcards.' });
  }

  const chunks = splitTextIntoChunks(fullText, CHUNK_SIZE).slice(0, 10);
  const allocations = distributeCount(count, chunks.length);
  const allCards: Array<{ front: string; back: string }> = [];
  const seen = new Set<string>();

  const system =
    'You are Shelly, a precise study-flashcard creator. Use ONLY the provided study materials. Never invent facts. Never use LaTeX ($...$, \\text{...}, \\rightarrow)—use clean plain text or Unicode symbols (e.g., CO₂, H₂O, O₂, H⁺, →). Return valid JSON only.';

  const cardJsonSchema = {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        front: { type: 'string', description: 'A clear, specific, testable question or term' },
        back: { type: 'string', description: 'A concrete, accurate answer with exact facts, numbers, definitions, or conditions from the material' },
      },
      required: ['front', 'back'],
    },
  };

  try {
    let carryOver = 0;
    for (let i = 0; i < chunks.length && allCards.length < count; i++) {
      let remaining = allocations[i] + carryOver;
      carryOver = 0;
      let safetyRounds = 0;
      while (remaining > 0 && allCards.length < count && safetyRounds < 10) {
        safetyRounds++;
        const batchSize = Math.min(12, remaining);
        const recentQuestions = allCards.slice(-30).map((c) => `- ${c.front}`).join('\n');
        const prompt = `Study material section:\n\n${chunks[i]}\n\nGenerate up to ${batchSize} NEW, concrete, non-repetitive flashcards from ONLY this section.\nFocus on high-yield definitions, exact numbers/yields/dates, formulas, locations, mechanisms, comparisons, cause-and-effect, and exceptions.\nEach answer must give the exact concrete fact—never vague summaries.\nIf the material does not contain enough distinct facts for ${batchSize} unique cards, return fewer cards rather than repeating or inventing information.\n${recentQuestions ? `\nDo NOT create questions similar to these already generated:\n${recentQuestions}\n` : ''}\nReturn a JSON array of objects with "front" and "back" strings (no LaTeX).`;

        const raw = await callGeminiText({
          systemInstruction: system,
          input: prompt,
          json: true,
          schema: cardJsonSchema,
          thinkingLevel: 'minimal',
        });

        let items: unknown;
        try {
          items = decodeJsonSafe(raw);
        } catch {
          break;
        }
        if (!Array.isArray(items)) break;

        const before = allCards.length;
        for (const item of items) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as { front?: unknown; back?: unknown };
          const front = String(obj.front ?? '').trim();
          const back = String(obj.back ?? '').trim();
          if (!front || !back) continue;
          const norm = normalizeTextForMatch(front);
          if (!norm || seen.has(norm)) continue;
          seen.add(norm);
          allCards.push({ front, back });
          if (allCards.length >= count) break;
        }
        const added = allCards.length - before;
        if (added === 0) break;
        remaining -= added;
      }
      if (remaining > 0) carryOver = remaining;
    }

    if (allCards.length === 0) {
      return res.status(422).json({
        error: 'Shelly could not generate flashcards from this material. Try uploading clearer or more detailed study notes.',
      });
    }

    const partialNote =
      allCards.length < count
        ? `Shelly generated ${allCards.length} unique cards out of ${count} requested because your uploaded material didn't contain enough distinct facts for more without repeating or inventing information.`
        : null;

    return res.json({
      cards: allCards.slice(0, count),
      requestedCount: count,
      generatedCount: allCards.length,
      partialNote,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// --- AI QUIZ ---
const quizSchema = z.object({
  sources: z.array(z.object({ title: z.string(), text: z.string() })).min(1),
  count: z.number().int().min(1).max(100).default(10),
  type: z.enum(['true_false', 'multiple_choice', 'mixed']).default('multiple_choice'),
  customInstructions: z.string().max(600).optional().default(''),
});

app.post('/api/ai/quiz', async (req, res) => {
  const parsed = quizSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please select valid quiz settings (1–100 questions) and include study materials.' });
  }

  const { sources, count, type, customInstructions } = parsed.data;
  const fullText = sources
    .map((s) => `${s.title}\n${s.text.trim()}`)
    .filter((t) => t.trim().length > 0)
    .join('\n\n');

  if (fullText.trim().length < 20) {
    return res.status(400).json({ error: 'There is not enough readable text to build a quiz.' });
  }

  const formatInstruction =
    type === 'true_false'
      ? 'Every question MUST be True or False with type "true_false", options strictly ["True", "False"], and correct_index 0 or 1.'
      : type === 'multiple_choice'
        ? 'Every question MUST be multiple choice with type "multiple_choice", exactly 4 distinct answer options, and correct_index between 0 and 3.'
        : 'Mix True/False ("true_false", options ["True", "False"], correct_index 0 or 1) and 4-option multiple-choice ("multiple_choice", 4 distinct options, correct_index 0–3).';

  const system =
    'You are Shelly, a rigorous and accurate quiz author. Use ONLY the supplied study materials. Every question, option, correct_index, and explanation must be strictly grounded in those materials. Never invent facts. Never use LaTeX ($...$, \\text{...}, \\rightarrow)—use clean plain text or Unicode symbols (e.g., CO₂, H₂O, O₂, H⁺, →). Return valid JSON only.';

  const quizJsonSchema = {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        type: { type: 'string', enum: ['true_false', 'multiple_choice'] },
        options: { type: 'array', items: { type: 'string' } },
        correct_index: { type: 'integer' },
        explanation: { type: 'string' },
      },
      required: ['question', 'type', 'options', 'correct_index', 'explanation'],
    },
  };

  const chunks = splitTextIntoChunks(fullText, CHUNK_SIZE).slice(0, 10);
  const allocations = distributeCount(count, chunks.length);
  const allQuestions: Array<{
    question: string;
    type: 'true_false' | 'multiple_choice';
    options: string[];
    correctIndex: number;
    explanation: string;
  }> = [];
  const seen = new Set<string>();

  try {
    let carryOver = 0;
    for (let i = 0; i < chunks.length && allQuestions.length < count; i++) {
      let remaining = allocations[i] + carryOver;
      carryOver = 0;
      let safetyRounds = 0;
      while (remaining > 0 && allQuestions.length < count && safetyRounds < 10) {
        safetyRounds++;
        const batchSize = Math.min(12, remaining);
        const recent = allQuestions.slice(-30).map((q) => `- ${q.question}`).join('\n');
        const prompt = `Study material section:\n\n${chunks[i]}\n\nGenerate up to ${batchSize} NEW, concrete quiz questions from ONLY this section.\n${formatInstruction}\nTest exact definitions, numbers/yields/dates, locations, formulas, mechanisms, comparisons, and exceptions.\nFor multiple-choice questions, make all 3 distractors plausible and from the same domain/topic. For true/false questions, write one clear verifiable statement (no double negatives).\nDouble-check that correct_index points to the exact right option in the array.\nEach explanation must be 1–2 concrete sentences stating why the right answer is correct based directly on the material.\n${customInstructions.trim() ? `Additional student instructions: ${customInstructions.trim()}\n` : ''}${recent ? `Do NOT repeat these questions:\n${recent}\n` : ''}\nReturn a valid JSON array only (no LaTeX).`;

        const raw = await callGeminiText({
          systemInstruction: system,
          input: prompt,
          json: true,
          schema: quizJsonSchema,
          thinkingLevel: 'minimal',
        });

        let items: unknown;
        try {
          items = decodeJsonSafe(raw);
        } catch {
          break;
        }
        if (!Array.isArray(items)) break;

        const before = allQuestions.length;
        for (const item of items) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          const question = String(obj.question ?? '').trim();
          const explanation = String(obj.explanation ?? '').trim();
          let qType: 'true_false' | 'multiple_choice' =
            obj.type === 'true_false' || obj.type === 'multiple_choice'
              ? obj.type
              : type === 'true_false'
                ? 'true_false'
                : 'multiple_choice';
          if (type !== 'mixed') qType = type;

          if (!question || !explanation || !Array.isArray(obj.options)) continue;
          let options = obj.options.map((o) => String(o ?? '').trim()).filter(Boolean);
          let correctIndex = Number(obj.correct_index);

          if (!Number.isInteger(correctIndex)) continue;

          if (qType === 'true_false') {
            if (options.length !== 2) continue;
            const lower = options.map((o) => o.toLowerCase());
            if (lower[0] === 'true' && lower[1] === 'false') {
              // ok
            } else if (lower[0] === 'false' && lower[1] === 'true') {
              correctIndex = 1 - correctIndex;
            } else {
              continue;
            }
            options = ['True', 'False'];
            if (correctIndex !== 0 && correctIndex !== 1) continue;
          } else {
            if (options.length !== 4 || new Set(options.map((o) => o.toLowerCase())).size !== 4) continue;
            if (correctIndex < 0 || correctIndex > 3) continue;
          }

          const norm = normalizeTextForMatch(question);
          if (!norm || seen.has(norm)) continue;
          seen.add(norm);

          allQuestions.push({ question, type: qType, options, correctIndex, explanation });
          if (allQuestions.length >= count) break;
        }
        const added = allQuestions.length - before;
        if (added === 0) break;
        remaining -= added;
      }
      if (remaining > 0) carryOver = remaining;
    }

    if (allQuestions.length === 0) {
      return res.status(422).json({
        error: 'Shelly could not create quiz questions from this material. Try a smaller count or more detailed notes.',
      });
    }

    const partialNote =
      allQuestions.length < count
        ? `Shelly generated ${allQuestions.length} of ${count} requested questions based on the distinct facts available in your materials.`
        : null;

    return res.json({
      questions: allQuestions.slice(0, count),
      requestedCount: count,
      generatedCount: allQuestions.length,
      partialNote,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// --- REAL EMAIL DOMAIN VALIDATION (blocks fake, disposable, and non-existent domains) ---
const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'example.com', 'example.org', 'example.net', 'test.com', 'fake.com', 'invalid.com',
  'localhost', 'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org',
  'sharklasers.com', 'grr.la', 'tempmail.com', 'temp-mail.org', 'temp-mail.io',
  '10minutemail.com', '10minutemail.net', 'yopmail.com', 'yopmail.fr', 'yopmail.net',
  'trashmail.com', 'trashmail.net', 'maildrop.cc', 'getnada.com', 'nada.email',
  'dispostable.com', 'fakeinbox.com', 'mintemail.com', 'throwaway.email', 'mohmal.com',
  'emailondeck.com', 'mailnesia.com', 'mytemp.email', 'tmpmail.org', 'tmpmail.net',
  'inboxbear.com', 'burnermail.io', 'getairmail.com', 'crazymailing.com', 'spamgourmet.com',
]);

const emailValidateSchema = z.object({
  email: z.string().trim().toLowerCase().min(5).max(160).email(),
});

async function domainAcceptsEmail(domain: string): Promise<'valid' | 'missing' | 'unknown'> {
  const timeout = new Promise<'unknown'>((resolve) =>
    setTimeout(() => resolve('unknown'), 3500)
  );
  const check = (async (): Promise<'valid' | 'missing' | 'unknown'> => {
    try {
      const mx = await dns.resolveMx(domain);
      if (Array.isArray(mx) && mx.some((r) => r.exchange && r.exchange.trim() !== '' && r.exchange !== '.')) {
        return 'valid';
      }
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'ENOTFOUND' || code === 'NXDOMAIN') {
        return 'missing';
      }
      // ENODATA falls through to A/AAAA check per RFC 5321
      if (code !== 'ENODATA') {
        return 'unknown';
      }
    }
    try {
      const addrs = await dns.resolve4(domain);
      if (Array.isArray(addrs) && addrs.length > 0) return 'valid';
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'ENOTFOUND' || code === 'NXDOMAIN') return 'missing';
    }
    return 'missing';
  })();
  return Promise.race([check, timeout]);
}

app.post('/api/auth/validate-email', async (req, res) => {
  const parsed = emailValidateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ valid: false, error: 'Please enter a real, valid email address.' });
  }

  const email = parsed.data.email;
  const atIdx = email.lastIndexOf('@');
  const domain = atIdx >= 0 ? email.slice(atIdx + 1) : '';
  const local = atIdx >= 0 ? email.slice(0, atIdx) : '';

  if (!domain || !domain.includes('.') || domain.endsWith('.local') || domain.endsWith('.invalid') || domain.endsWith('.test')) {
    return res.status(400).json({ valid: false, error: 'Please enter a real email address (fake or test domains are not allowed).' });
  }

  if (local.length < 1 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return res.status(400).json({ valid: false, error: 'Please enter a valid email address.' });
  }

  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return res.status(400).json({
      valid: false,
      error: 'Temporary, test, or disposable email addresses are not allowed. Please use your real email.',
    });
  }

  const mxStatus = await domainAcceptsEmail(domain);
  if (mxStatus === 'missing') {
    return res.status(400).json({
      valid: false,
      error: `The email domain "@${domain}" does not exist or cannot receive emails. Please use a real email address.`,
    });
  }

  return res.json({ valid: true });
});

// --- VITE DEV / STATIC PROD ---
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api/')) {
          return res.status(404).json({ error: 'API route not found' });
        }
        return res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`Shelly server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Shelly server:', err);
  process.exit(1);
});
