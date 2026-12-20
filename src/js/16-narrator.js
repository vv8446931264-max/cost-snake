/* 16-narrator.js — CS.narrator: the Claude CFO. The ONLY network code in the game (SPEC 9.2).
   The API key lives in the closure variable below and nowhere else: not storage, not the URL, not the DOM, and never logged. */
(function () {
  'use strict';
  const CS = window.CS = window.CS || {};
  const N = CS.CONFIG.narrator;   // endpoint, models, labels, timeouts, max tokens: all from CONFIG

  const CFO_SYSTEM = 'You are the CFO of a mid-size software company reacting to the cloud bill inside a FinOps video game called Cost Snake. You receive the run\'s numbers as JSON. Reply with exactly one sentence of at most 140 characters: dry, witty, never cruel, and it must reference at least one specific number or event from the data (a dollar amount, a percentage, a month, a boss, a lesson learned). No emojis, no hashtags, no quotation marks, no preamble, no second sentence. Vary your openings; never start with "Well", "Ah", or "Congratulations". If the player did well, be grudgingly impressed. If they breached the budget, be theatrically weary. If they learned a saving technique, you may nod to it by name.';
  const PING_SYSTEM = 'Reply with the single word OK.';
  const LAST_RESORT = 'The invoice speaks for itself.';   // only if CS.content is unusable

  let apiKey = null;          // closure only; never persisted, never logged
  let model = 'sonnet';
  let lastSrc = 'offline';    // 'live' | 'offline' for the most recent narrate() result
  let current = null;         // the one narrate() run allowed to be in flight
  const reuse = new Map();    // event -> { line, source, at }

  /* ---------------- the request ---------------- */
  // Claude Opus 5.5 fast mode (beta "fast-mode-2026-02-01", body speed:"fast"): up to ~2.5x faster output, so an Opus
  // CFO line fits inside the 4-second window far more often. Fast mode has its own rate limit: on a 429 we retry once
  // at standard speed. Sonnet requests are unchanged.
  const FAST_BETA = 'fast-mode-2026-02-01';

  async function post(body, signal, fast) {
    const key = apiKey;
    if (!key) throw new Error('no key');
    const headers = {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',   // required for browser CORS; without it the API returns 401
    };
    const payload = fast ? Object.assign({}, body, { speed: 'fast' }) : body;
    if (fast) headers['anthropic-beta'] = FAST_BETA;
    const res = await fetch(N.endpoint, { method: 'POST', signal, headers, body: JSON.stringify(payload) });
    if (fast && res.status === 429) return post(body, signal, false);   // fast-mode limit hit: standard speed instead
    if (!res.ok) { const err = new Error('http ' + res.status); err.status = res.status; throw err; }
    const data = await res.json();
    if (!data || typeof data !== 'object') throw new Error('empty');
    if (data.stop_reason !== 'end_turn') throw new Error('stop:' + data.stop_reason);   // includes "refusal"
    const block = (Array.isArray(data.content) ? data.content : []).find(b => b && b.type === 'text' && b.text && b.text.trim());
    if (!block) throw new Error('empty');
    return block.text;
  }

  async function callClaude(system, userText, signal) {
    const isOpus = model === 'opus';
    const body = {
      model: N.models[model],
      max_tokens: isOpus ? N.maxTokens.opus : N.maxTokens.sonnet,   // thinking tokens count toward max_tokens; never go tiny
      system,
      messages: [{ role: 'user', content: userText }],
      output_config: { effort: 'low' },
    };
    if (!isOpus) body.thinking = { type: 'between_tools' };   // Sonnet 5.5: thinking off (no tools => no thinking)
    // Opus 5.5 cannot disable thinking; effort low + larger max_tokens + fast mode keep it quick.
    return post(body, signal, isOpus);
  }

  /* ---------------- the Opus 5.5 coach: a personal "Monday morning checklist" as structured output ---------------- */
  // output_config.format = json_schema guarantees parseable JSON (no prompt-and-pray parsing). Always Opus 5.5 + fast mode:
  // this is the judgment-heavy call (what should THIS player do first?), and it never blocks play: the offline checklist
  // shows immediately and the coach replaces it if it answers within COACH_TIMEOUT_MS.
  const COACH_SYSTEM = 'You are a pragmatic FinOps coach. A player just finished Cost Snake, a game about cutting AWS and AI costs. ' +
    'From the run JSON (traps they hit, techniques they used or missed, quiz results), write a Monday-morning checklist of exactly 5 concrete actions ' +
    'a real engineering team could do this week. Prioritize the traps they hit most. Each action: imperative, specific (name the AWS service or setting), ' +
    'under 90 characters; each why: one short clause with the benefit. No markdown.';
  const COACH_SCHEMA = {
    type: 'object', additionalProperties: false, required: ['items'],
    properties: {
      items: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, required: ['action', 'why'],
                 properties: { action: { type: 'string' }, why: { type: 'string' } } },
      },
    },
  };
  const COACH_TIMEOUT_MS = 15000;

  async function coach(context) {
    if (!apiKey) return null;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), COACH_TIMEOUT_MS);
    try {
      const text = await post({
        model: N.models.opus, max_tokens: 2000, system: COACH_SYSTEM,
        messages: [{ role: 'user', content: JSON.stringify(context).slice(0, 4000) }],
        output_config: { effort: 'low', format: { type: 'json_schema', schema: COACH_SCHEMA } },
      }, ctrl.signal, true);
      const items = (JSON.parse(text).items || [])
        .filter(x => x && typeof x.action === 'string' && x.action.trim())
        .slice(0, 5).map(x => ({ action: x.action.trim().slice(0, 140), why: String(x.why || '').trim().slice(0, 140) }));
      return items.length ? items : null;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(t);
    }
  }

  function tidy(text) {
    let s = text.replace(/\s+/g, ' ').replace(/^["'“”]+|["'“”]+$/g, '').trim();
    const m = s.match(/^.*?[.!?](?=\s|$)/);
    if (m) s = m[0];
    return s.length > 140 ? s.slice(0, 137).trimEnd() + '…' : s;
  }

  /* ---------------- error text (SPEC 9.6). Fixed strings only: nothing from the error message is echoed. ---------------- */
  function describeError(e) {
    const status = e && e.status;
    if (status === 401) return 'Invalid API key';
    if (status === 403) return 'Key not permitted for this model';
    if (status === 400 || status === 404) return 'Request rejected — try the other model';
    if (status === 429) return 'Rate limited — offline lines for now';
    if (status === 500 || status === 529 || (typeof status === 'number' && status >= 500)) return 'Claude is busy — offline lines';
    const name = e && e.name;
    if (name === 'AbortError') return 'Timed out after ' + Math.round(N.timeoutMs / 1000) + ' s';
    // Checked by name as well as instanceof so a TypeError from another realm still counts as a network failure.
    if (e instanceof TypeError || name === 'TypeError') return 'Network blocked — check connection or extensions';
    const msg = e && typeof e.message === 'string' ? e.message : '';
    if (msg.indexOf('stop:') === 0 || msg === 'empty') return '';   // silent: the canned line covers it
    if (msg === 'no key') return 'No key set';
    if (typeof status === 'number') return 'Request rejected — try the other model';
    return 'Unexpected response — offline lines';
  }

  /* ---------------- settings-side API ---------------- */
  async function test() {
    try {
      if (!apiKey) return { ok: false, message: 'No key set' };
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), N.testTimeoutMs);
      try {
        await callClaude(PING_SYSTEM, 'ping', ctrl.signal);
        return { ok: true, message: 'Connected' };
      } catch (e) {
        const status = e && e.status;
        if (status === 400 || status === 404) {
          return { ok: false, message: 'This key can\'t use that model — try the other one or edit CONFIG.narrator.models.' };
        }
        return { ok: false, message: describeError(e) || 'Claude replied, but not with usable text — try again' };
      } finally {
        clearTimeout(t);
      }
    } catch (e) {
      return { ok: false, message: describeError(e) || 'Test failed' };
    }
  }

  /* ---------------- narrate ---------------- */
  // A "run" is one narrate() call. It can be cancelled by a newer call (or by forgetKey): the cancelled call
  // resolves right away with a canned line and leaves no trace in lastSource() or the reuse cache.
  function startRun() {
    const run = {
      cancelled: false, ctrl: null, wake: null,
      cancel() {
        run.cancelled = true;
        if (run.ctrl) { try { run.ctrl.abort(); } catch (e) { /* nothing to abort */ } }
        if (run.wake) run.wake();
      },
    };
    current = run;
    return run;
  }
  function supersede() {
    const old = current;
    current = null;
    if (old) old.cancel();
  }
  function pause(run, ms) {
    return new Promise(resolve => {
      const t = setTimeout(done, ms);
      function done() { clearTimeout(t); run.wake = null; resolve(); }
      run.wake = done;
    });
  }

  function canned(ctx) {
    try {
      const s = CS.content.cfoLine(ctx);
      if (typeof s === 'string' && s) return s;
    } catch (e) { /* fall through */ }
    return LAST_RESORT;
  }

  function recall(event) {
    if (!event) return null;
    const hit = reuse.get(event);
    if (hit && Date.now() - hit.at <= N.reuseSameEventMs) return hit;
    return null;
  }

  // Records the outcome of a finished run (unless a newer call cancelled it) and returns the line.
  function settle(run, ctx, line, source, remember) {
    if (current === run) current = null;
    if (!run.cancelled) {
      lastSrc = source;
      if (remember && ctx.event) reuse.set(ctx.event, { line, source, at: Date.now() });
    }
    return line;
  }

  async function narrate(context) {
    const ctx = context && typeof context === 'object' ? context : {};
    let run = null;
    try {
      supersede();
      run = startRun();
      const hit = recall(ctx.event);

      if (!apiKey) {
        await pause(run, N.offlineDelayMs);   // fake typing delay so the UX matches the live path
        return hit ? settle(run, ctx, hit.line, hit.source, false) : settle(run, ctx, canned(ctx), 'offline', true);
      }
      if (hit) return settle(run, ctx, hit.line, hit.source, false);

      const ctrl = new AbortController();
      run.ctrl = ctrl;
      const timer = setTimeout(() => ctrl.abort(), N.timeoutMs);
      try {
        const line = tidy(await callClaude(CFO_SYSTEM, JSON.stringify(ctx), ctrl.signal));
        if (!line) throw new Error('empty');
        return settle(run, ctx, line, 'live', true);
      } catch (e) {
        return settle(run, ctx, canned(ctx), 'offline', true);
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      // Never reject: anything unexpected still ends in a canned line.
      try { if (run) return settle(run, ctx, canned(ctx), 'offline', false); } catch (e2) { /* fall through */ }
      return canned(ctx);
    }
  }

  const ASK_SYSTEM = 'You are a friendly FinOps teacher inside Cost Snake, a game about cutting AWS and AI costs. ' +
    'Answer the player\'s question about the lesson in at most 3 short sentences of plain text, with one concrete example or number. ' +
    'If a figure is approximate, say so. No markdown.';

  CS.narrator = {
    // "Ask why" in the Field Guide. Always Sonnet 5.5 (cheap, fast); 20 s timeout; rejects with a readable message.
    ask(lesson, question) {
      if (!apiKey) return Promise.reject(new Error('Add a Claude API key in Settings to ask questions.'));
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
      return post({
        model: N.models.sonnet, max_tokens: 400, system: ASK_SYSTEM, output_config: { effort: 'low' }, thinking: { type: 'between_tools' },
        messages: [{ role: 'user', content: 'Lesson: ' + lesson.title + '. ' + lesson.how + '\nQuestion: ' + question }],
      }, ctl.signal, false).finally(() => clearTimeout(t));
    },
    // Changing the key or the model drops the reuse cache so the next line comes from the new setup.
    setKey(k) {
      const next = (typeof k === 'string' ? k.trim() : '') || null;
      if (next !== apiKey) reuse.clear();
      apiKey = next;
    },
    hasKey() { return !!apiKey; },
    forgetKey() { apiKey = null; reuse.clear(); supersede(); },
    setModel(m) {
      const next = m === 'opus' ? 'opus' : 'sonnet';
      if (next !== model) reuse.clear();
      model = next;
    },
    getModel() { return model; },
    test,
    narrate,
    describeError,
    lastSource() { return lastSrc; },
    coach,
  };
})();
