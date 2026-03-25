// ORBIX Local Server v1.1
// Run: node server.js

const express = require('express');
const axios   = require('axios');
const cors    = require('cors');
require('dotenv').config();

const app  = express();
const PORT = process.env.PORT || 3000;

const OPENROUTER_URL   = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini';

// ── Middleware ─────────────────────────────────────────────────────────────
app.use(express.json({ limit: '1mb' }));
app.use(cors({ origin: '*' }));

// ── JSON helpers ───────────────────────────────────────────────────────────
function tryParseJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function extractJsonObject(text) {
  if (typeof text !== 'string') return null;

  const direct = tryParseJson(text);
  if (direct && typeof direct === 'object' && !Array.isArray(direct)) return direct;

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) {
    const parsed = tryParseJson(fenced[1]);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  }

  const start = text.indexOf('{');
  const end   = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    const parsed = tryParseJson(text.slice(start, end + 1));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  }

  return null;
}

// ── Normalizers ────────────────────────────────────────────────────────────
function normalizeAnalysis(obj, fallbackCode) {
  return {
    title:       typeof obj?.title       === 'string' ? obj.title       : 'Code Analysis',
    explanation: typeof obj?.explanation === 'string' ? obj.explanation : 'Analysis complete.',
    fix_before:  typeof obj?.fix_before  === 'string' ? obj.fix_before  : fallbackCode,
    fix_after:   typeof obj?.fix_after   === 'string' ? obj.fix_after   : fallbackCode,
    why:         typeof obj?.why         === 'string' ? obj.why         : 'See explanation above.',
    intent:      typeof obj?.intent      === 'string' ? obj.intent      : 'Code quality improvement.',
  };
}

function normalizeBugs(obj) {
  const bugs = Array.isArray(obj?.bugs) ? obj.bugs.map(b => ({
    severity:    typeof b.severity    === 'string' ? b.severity    : 'info',
    type:        typeof b.type        === 'string' ? b.type        : 'Issue',
    description: typeof b.description === 'string' ? b.description : '',
    fix:         typeof b.fix         === 'string' ? b.fix         : '',
  })) : [];

  return {
    bugs,
    explanation: typeof obj?.explanation === 'string' ? obj.explanation : '',
  };
}

// ── Prompts ────────────────────────────────────────────────────────────────
function buildAnalyzePrompt(code, intent, language) {
  const lang = language ? ` The language is ${language}.` : '';
  return `You are a senior software engineer.${lang}

Goal: "${intent}"

Respond with ONLY a JSON object — no markdown, no extra text:
{
  "title": "Short descriptive title",
  "explanation": "Clear detailed explanation of the code, issues found, and recommendations",
  "fix_before": "Original code or relevant section",
  "fix_after": "Improved version of the code",
  "why": "Why these changes improve the code",
  "intent": "The goal that was addressed"
}

Code:
\`\`\`
${code}
\`\`\``;
}

function buildBugsPrompt(code, language) {
  const lang = language ? ` The language is ${language}.` : '';
  return `You are a security-focused code reviewer.${lang}

Find ALL bugs, security vulnerabilities, logic errors, and code smells in the code below.

Respond with ONLY a JSON object — no markdown, no extra text:
{
  "bugs": [
    {
      "severity": "high|medium|low|info",
      "type": "Bug type (e.g. SQL Injection, Null Pointer, Off-by-one, Memory Leak, etc.)",
      "description": "Clear description of the issue and where it occurs",
      "fix": "Specific fix suggestion"
    }
  ],
  "explanation": "Overall summary of code quality and security posture"
}

If no bugs are found, return { "bugs": [], "explanation": "Code looks clean." }

Code:
\`\`\`
${code}
\`\`\``;
}

// ── Routes ─────────────────────────────────────────────────────────────────
app.get('/', (_req, res) => res.send('ORBIX server is running!'));

app.post('/analyze', async (req, res) => {
  const { code, intent, language, action } = req.body || {};

  if (typeof code !== 'string' || code.trim() === '') {
    return res.status(400).json({
      title: 'Invalid input',
      explanation: 'Request body must include a non-empty "code" string.',
      fix_before: '', fix_after: '',
      why: 'No code was provided.',
      intent: intent || '',
    });
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      title: 'Missing API Key',
      explanation: 'OPENROUTER_API_KEY is not set in your .env file. Please add it and restart the server.',
      fix_before: code, fix_after: code,
      why: 'The server needs an API key to call the AI model.',
      intent: 'Configure the server.',
    });
  }

  const isBugs = action === 'find_bugs';

  const userPrompt = isBugs
    ? buildBugsPrompt(code, language || '')
    : buildAnalyzePrompt(code, intent?.trim() || 'General code quality improvement', language || '');

  const systemPrompt = isBugs
    ? 'You are a security code reviewer. Respond with a single valid JSON object containing keys: bugs (array), explanation. Never use markdown fences.'
    : 'You are a code review assistant. Respond with a single valid JSON object containing keys: title, explanation, fix_before, fix_after, why, intent. Never use markdown fences.';

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user',   content: userPrompt   },
  ];

  const headers = {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type':  'application/json',
  };
  if (process.env.OPENROUTER_SITE_URL) headers['HTTP-Referer'] = process.env.OPENROUTER_SITE_URL;
  if (process.env.OPENROUTER_APP_NAME) headers['X-Title']      = process.env.OPENROUTER_APP_NAME;

  try {
    const apiResponse = await axios.post(
      OPENROUTER_URL,
      { model: OPENROUTER_MODEL, messages, temperature: 0.2 },
      { headers }
    );

    const rawContent = apiResponse?.data?.choices?.[0]?.message?.content || '';
    const parsed     = extractJsonObject(rawContent);

    const result = isBugs
      ? normalizeBugs(parsed)
      : normalizeAnalysis(parsed, code);

    return res.json(result);

  } catch (error) {
    const status  = error?.response?.status || 502;
    const message = error?.response?.data?.error?.message || error?.message || 'OpenRouter request failed.';

    if (isBugs) {
      return res.status(status).json({
        bugs: [],
        explanation: message,
      });
    }

    return res.status(status).json({
      title:       'AI request failed',
      explanation: message,
      fix_before:  code, fix_after: code,
      why:         'Could not retrieve a response from the AI model.',
      intent:      intent || '',
    });
  }
});

// ── Start ──────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🚀 ORBIX server running at http://localhost:${PORT}\n`);
  if (!process.env.OPENROUTER_API_KEY) {
    console.warn('⚠  OPENROUTER_API_KEY is not set in .env — AI calls will fail.\n');
  }
});
