// server.js — Puppet Builder v4.7 AI Proxy
// Deploy on Render.com, Railway, or Netlify Functions
// Set environment variables: LLM_API_KEY, ALLOWED_ORIGIN

const express = require('express');
const cors    = require('cors');
const fetch   = require('node-fetch');
require('dotenv').config();

const app  = express();
const PORT = process.env.PORT || 3000;

const LLM_API_KEY     = process.env.LLM_API_KEY;
const ALLOWED_ORIGIN  = process.env.ALLOWED_ORIGIN || 'https://arkangel9491.github.io';

// ── CORS: only your hosted app can call this ──────────────────────────────────
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || origin === ALLOWED_ORIGIN) return cb(null, true);
    cb(new Error('CORS blocked: ' + origin));
  }
}));

app.use(express.json({ limit: '2mb' }));

// ── Helpers ───────────────────────────────────────────────────────────────────
function extractJSON(text) {
  // Strip markdown fences if the model wrapped output in ```json ... ```
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : text;
  try {
    return { ok: true, data: JSON.parse(raw.trim()) };
  } catch (e) {
    return { ok: false, error: 'Model output was not valid JSON: ' + e.message, raw };
  }
}

function buildSystemPrompt(masterPrompt, state, sliceState) {
  return [
    masterPrompt || 'You are the AI operator of The Isolator puppet builder.',
    '',
    'RULES:',
    '- Output ONLY valid JSON. No prose. No markdown fences.',
    '- A single command: { "action": "...", ... }',
    '- A batch: [ { "action": "..." }, { "action": "..." } ]',
    '- Valid actions: selectBankPart, addPart, removeLayer, moveLayer,',
    '  rotateLayer, scaleLayer, flipLayer, lockLayer, setFrame, copyFrame,',
    '  clearFrame, mirrorFrame, makeAnimation, applyMemoryRule, exportProject,',
    '  exportStrip, labelFrame, applySliceRegions, addGhost, moveGhost,',
    '  setGhostOpacity, deleteGhost, clearGhosts, toggleGhosts',
    '',
    'CURRENT STATE:',
    JSON.stringify(state || {}, null, 2),
    '',
    sliceState ? 'SLICE STATE:\n' + JSON.stringify(sliceState, null, 2) : ''
  ].join('\n');
}

// ── /ping — health check ──────────────────────────────────────────────────────
app.get('/ping', (_req, res) => {
  res.json({ status: 'alive', version: '4.7', ts: Date.now() });
});

// ── /ai — main bridge endpoint ────────────────────────────────────────────────
app.post('/ai', async (req, res) => {
  if (!LLM_API_KEY) {
    return res.status(500).json({ success: false, error: 'LLM_API_KEY not set on server.' });
  }

  const { state, sliceState, task, masterPrompt, provider = 'claude' } = req.body;

  if (!task || typeof task !== 'string') {
    return res.status(400).json({ success: false, error: 'Missing required field: task' });
  }

  const systemPrompt = buildSystemPrompt(masterPrompt, state, sliceState);

  try {
    let rawText;

    // ── Claude (Anthropic) ────────────────────────────────────────────────────
    if (provider === 'claude') {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type':    'application/json',
          'x-api-key':       LLM_API_KEY,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model:      'claude-sonnet-4-6',
          max_tokens: 2000,
          system:     systemPrompt,
          messages:   [{ role: 'user', content: task }]
        })
      });

      if (!r.ok) {
        const body = await r.text();
        return res.status(502).json({ success: false, error: 'Anthropic API error ' + r.status + ': ' + body.slice(0, 300) });
      }

      const data = await r.json();
      rawText = data?.content?.[0]?.text;

    // ── OpenAI ────────────────────────────────────────────────────────────────
    } else if (provider === 'openai') {
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': 'Bearer ' + LLM_API_KEY
        },
        body: JSON.stringify({
          model:    'gpt-4o',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user',   content: task }
          ],
          max_tokens: 2000
        })
      });

      if (!r.ok) {
        const body = await r.text();
        return res.status(502).json({ success: false, error: 'OpenAI API error ' + r.status + ': ' + body.slice(0, 300) });
      }

      const data = await r.json();
      rawText = data?.choices?.[0]?.message?.content;

    } else {
      return res.status(400).json({ success: false, error: 'Unknown provider: ' + provider + '. Use "claude" or "openai".' });
    }

    if (!rawText) {
      return res.status(502).json({ success: false, error: 'Model returned empty response.' });
    }

    const parsed = extractJSON(rawText);
    if (!parsed.ok) {
      return res.status(422).json({ success: false, error: parsed.error, raw: parsed.raw });
    }

    return res.json({ success: true, commands: parsed.data });

  } catch (e) {
    return res.status(500).json({ success: false, error: 'Proxy error: ' + e.message });
  }
});

app.listen(PORT, () => console.log(`Puppet Proxy v4.7 running on port ${PORT}`));
