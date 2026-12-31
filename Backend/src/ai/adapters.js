const { parseAiResult } = require('./result-validator');

const PROMPT = `Compare only these two images from the same fixed viewpoint.
Use this exact JSON object and no markdown:
{"result":"visible_progress | no_visible_change | possible_damage | cannot_compare","component":"","visible_evidence":[""],"region":"","not_visible":[""],"uncertainty":"low | medium | high","reason":"","quantity_mismatch":""}
Do not produce progress percentages. Possible damage only indicates inspection is needed.`;

function fallbackStatus(status) {
  return status === 408
    || status === 429
    || status >= 500;
}

async function fetchJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const text = await response.text();
    if (!response.ok) {
      const error = new Error(text.slice(0, 500) || `Provider HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return JSON.parse(text);
  } catch (error) {
    if (error.name === 'AbortError') {
      error.status = 408;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function geminiAdapter(config, firstImage, secondImage) {
  if (!config.geminiApiKey) {
    throw Object.assign(new Error('Gemini is not configured'), { status: 503 });
  }
  const payload = {
    contents: [{
      role: 'user',
      parts: [
        { text: PROMPT },
        { text: 'Earlier viewpoint photo:' },
        { inlineData: { mimeType: firstImage.mediaType, data: firstImage.base64 } },
        { text: 'Current viewpoint photo:' },
        { inlineData: { mimeType: secondImage.mediaType, data: secondImage.base64 } },
      ],
    }],
    generationConfig: { responseMimeType: 'application/json' },
  };
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.geminiModel)}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
  const response = await fetchJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }, config.timeoutMs);
  const text = response.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('');
  if (!text) {
    throw new Error('Gemini returned no text result');
  }
  return {
    provider: 'gemini',
    model: config.geminiModel,
    modelVersion: response.modelVersion || config.geminiModel,
    result: parseAiResult(text),
  };
}

async function cloudflareAdapter(config, firstImage, secondImage) {
  if (!config.cloudflareAccountId || !config.cloudflareApiToken) {
    throw Object.assign(new Error('Cloudflare is not configured'), { status: 503 });
  }
  const payload = {
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: PROMPT },
        { type: 'image_url', image_url: { url: `data:${firstImage.mediaType};base64,${firstImage.base64}` } },
        { type: 'image_url', image_url: { url: `data:${secondImage.mediaType};base64,${secondImage.base64}` } },
      ],
    }],
    max_tokens: 1024,
  };
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.cloudflareAccountId)}/ai/run/${encodeURIComponent(config.cloudflareModel)}`;
  const response = await fetchJson(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.cloudflareApiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  }, config.timeoutMs);
  const text = typeof response.result?.response === 'string'
    ? response.result.response
    : typeof response.result === 'string'
      ? response.result
      : null;
  if (!text) {
    throw new Error('Cloudflare returned no text result');
  }
  return {
    provider: 'cloudflare',
    model: config.cloudflareModel,
    modelVersion: config.cloudflareModel,
    result: parseAiResult(text),
  };
}

async function grokAdapter(config, firstImage, secondImage) {
  if (!config.grokApiKey) {
    throw Object.assign(new Error('Grok is not configured'), { status: 503 });
  }
  const payload = {
    model: config.grokModel,
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: PROMPT },
        { type: 'image_url', image_url: { url: `data:${firstImage.mediaType};base64,${firstImage.base64}` } },
        { type: 'image_url', image_url: { url: `data:${secondImage.mediaType};base64,${secondImage.base64}` } },
      ],
    }],
    response_format: { type: 'json_object' },
  };
  const response = await fetchJson('https://api.x.ai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.grokApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  }, config.timeoutMs);
  const text = response.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error('Grok returned no text result');
  }
  return {
    provider: 'grok',
    model: config.grokModel,
    modelVersion: response.model || config.grokModel,
    result: parseAiResult(text),
  };
}

async function runAiAdapters(providerConfig, firstImage, secondImage) {
  const config = {
    ...providerConfig,
    timeoutMs: providerConfig.timeoutMs,
  };
  const adapters = [];
  if (providerConfig.geminiEnabled) {
    adapters.push(['gemini', () => geminiAdapter(config, firstImage, secondImage)]);
  }
  if (providerConfig.cloudflareEnabled) {
    adapters.push(['cloudflare', () => cloudflareAdapter(config, firstImage, secondImage)]);
  }
  if (providerConfig.grokEnabled) {
    adapters.push(['grok', () => grokAdapter(config, firstImage, secondImage)]);
  }
  if (!adapters.length) {
    const error = new Error('No district-approved AI provider is enabled');
    error.status = 503;
    error.provider = null;
    throw error;
  }

  const attemptOrder = [];
  let lastError = null;
  for (const [provider, adapter] of adapters) {
    attemptOrder.push(provider);
    try {
      const outcome = await adapter();
      return { ...outcome, attemptOrder };
    } catch (error) {
      lastError = error;
      if (
        !fallbackStatus(error.status)
        && error.status !== 408
        && error.status !== 429
        && !(error.status >= 500)
      ) {
        throw { error, attemptOrder };
      }
    }
  }
  throw { error: lastError, attemptOrder };
}

module.exports = { runAiAdapters };
