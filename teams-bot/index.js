/**
 * Q2T Automation Teams Bot — group chat only.
 * Mentions / messages like "run prod all" → dashboard /api/bot/trigger
 * Dashboard POSTs results → /automation-callback → Adaptive Card in same chat.
 */

import 'dotenv/config';
import express from 'express';
import {
  CloudAdapter,
  ConfigurationBotFrameworkAuthentication,
  ConfigurationServiceClientCredentialFactory,
  ActivityHandler,
  MessageFactory,
  CardFactory,
  TurnContext,
} from 'botbuilder';

const PORT = Number(process.env.TEAMS_BOT_PORT || process.env.PORT || 3987);
const AUTOMATION_BASE = (
  process.env.AUTOMATION_API_BASE_URL || 'http://10.212.125.210:8001'
).replace(/\/$/, '');

/** @type {Map<string, object>} jobId → conversation reference */
const jobConversations = new Map();
/** @type {Map<string, object>} conversation id → last reference (fallback) */
const lastConversationById = new Map();

function automationCallbackUrl() {
  const explicit = (process.env.AUTOMATION_CALLBACK_URL || '').trim();
  if (explicit) return explicit.replace(/\/$/, '');
  return `http://127.0.0.1:${PORT}/automation-callback`;
}

async function triggerAutomation(message, callbackUrl) {
  const res = await fetch(`${AUTOMATION_BASE}/api/bot/trigger`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ message, callbackUrl }),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

async function fetchHelp() {
  const res = await fetch(`${AUTOMATION_BASE}/api/bot/help`);
  return res.json().catch(() => ({}));
}

function stripMention(text, activity) {
  let t = String(text || '');
  for (const ent of activity?.entities || []) {
    if (ent.type === 'mention' && ent.text) {
      t = t.replace(ent.text, '');
    }
  }
  return t.replace(/<at>[^<]*<\/at>/gi, '').trim();
}

function isTriggerIntent(text) {
  const t = String(text || '').toLowerCase();
  if (/^(help|\?|commands)$/i.test(t.trim())) return 'help';
  if (/\b(run|execute|trigger|start|launch)\b/.test(t)) return 'run';
  if (/\b(automation|suite|suites|e2e|playwright)\b/.test(t) && /\b(prod|uat|staging|all|flight|hotel)\b/.test(t)) {
    return 'run';
  }
  return null;
}

function resultCard(payload) {
  const result = String(payload?.result || '').toLowerCase();
  const failed = result === 'failed' || payload?.summary?.status === 'FAILED';
  const title = failed ? '❌ Q2T automation failed' : '✅ Q2T automation passed';
  const color = failed ? 'Attention' : 'Good';
  const fail = payload?.details?.failedStep || (payload?.details?.errors || [])[0] || '';
  const facts = [
    { title: 'Suite', value: String(payload?.suite || payload?.summary?.testSuite || '—') },
    { title: 'Env', value: String(payload?.details?.environment || '—') },
    { title: 'Result', value: String(payload?.summary?.status || payload?.result || '—') },
    { title: 'Passed', value: String(payload?.summary?.stepsPassed || '—') },
    { title: 'Duration', value: String(payload?.summary?.duration || '—') },
  ];
  if (fail) facts.push({ title: 'Break', value: String(fail).slice(0, 350) });

  const actions = [];
  if (payload?.links?.report) {
    actions.push({ type: 'Action.OpenUrl', title: 'Open report', url: payload.links.report });
  }
  if (payload?.links?.dashboard) {
    actions.push({ type: 'Action.OpenUrl', title: 'Dashboard', url: payload.links.dashboard });
  }

  return {
    type: 'AdaptiveCard',
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    version: '1.4',
    body: [
      { type: 'TextBlock', text: title, weight: 'Bolder', size: 'Large', color },
      {
        type: 'TextBlock',
        text: payload?.message || '',
        wrap: true,
        spacing: 'Small',
      },
      { type: 'FactSet', facts },
    ],
    actions,
  };
}

function startedCard(body) {
  return {
    type: 'AdaptiveCard',
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    version: '1.4',
    body: [
      {
        type: 'TextBlock',
        text: '🚀 Q2T automation started',
        weight: 'Bolder',
        size: 'Large',
        color: 'Accent',
      },
      {
        type: 'FactSet',
        facts: [
          { title: 'Suite', value: String(body.suite || '—') },
          { title: 'Job', value: String(body.jobId || '—') },
          { title: 'TestId', value: String(body.testId || '—') },
        ],
      },
      {
        type: 'TextBlock',
        text: 'Results post here when the run finishes. Prod never Submits (safety guard).',
        wrap: true,
        size: 'Small',
        isSubtle: true,
      },
    ],
    actions: body.links?.dashboard
      ? [{ type: 'Action.OpenUrl', title: 'Dashboard', url: body.links.dashboard }]
      : [],
  };
}

const credentialsFactory = new ConfigurationServiceClientCredentialFactory({
  MicrosoftAppId: process.env.MicrosoftAppId || '',
  MicrosoftAppPassword: process.env.MicrosoftAppPassword || '',
  MicrosoftAppType: process.env.MicrosoftAppType || 'MultiTenant',
  MicrosoftAppTenantId: process.env.MicrosoftAppTenantId || undefined,
});

const botFrameworkAuthentication = new ConfigurationBotFrameworkAuthentication(
  {},
  credentialsFactory
);
const adapter = new CloudAdapter(botFrameworkAuthentication);

adapter.onTurnError = async (context, error) => {
  console.error('[Q2T BOT] onTurnError:', error);
  await context.sendActivity('Sorry — bot error. Check bot server logs.');
};

class Q2TAutomationBot extends ActivityHandler {
  constructor() {
    super();

    this.onMessage(async (context, next) => {
      const raw = context.activity.text || '';
      const text = stripMention(raw, context.activity);
      const intent = isTriggerIntent(text);

      const ref = TurnContext.getConversationReference(context.activity);
      if (ref?.conversation?.id) {
        lastConversationById.set(ref.conversation.id, ref);
      }

      if (intent === 'help' || !intent) {
        if (intent === 'help' || /help/i.test(text)) {
          const help = await fetchHelp();
          const lines = (help.phrases || []).map((p) => `• ${p}`).join('\n');
          await context.sendActivity(
            MessageFactory.text(
              `**Q2T Automation bot**\nDashboard: ${AUTOMATION_BASE}\n\nSay:\n${lines}\n\nSchedule: prod **all** suites every ${help.schedule?.prodAllEveryHours || 3}h when enabled on dashboard.`
            )
          );
        } else {
          await context.sendActivity(
            MessageFactory.text(
              'Q2T Automation — try `run prod all`, `run uat flights`, `run prod dom flight`, or `help`.'
            )
          );
        }
        await next();
        return;
      }

      const callbackUrl = automationCallbackUrl();
      const { ok, status, body } = await triggerAutomation(text, callbackUrl);
      if (!ok || !body?.jobId) {
        await context.sendActivity(
          MessageFactory.text(
            `Failed to start automation (HTTP ${status}): ${body?.message || JSON.stringify(body).slice(0, 200)}`
          )
        );
        await next();
        return;
      }

      jobConversations.set(body.jobId, ref);
      await context.sendActivity(
        MessageFactory.attachment(CardFactory.adaptiveCard(startedCard(body)))
      );
      await next();
    });

    this.onMembersAdded(async (context, next) => {
      for (const member of context.activity.membersAdded || []) {
        if (member.id !== context.activity.recipient.id) {
          await context.sendActivity(
            MessageFactory.text(
              'Q2T Automation bot ready. Try `run prod all` or `help`. Results post back to this chat.'
            )
          );
        }
      }
      await next();
    });
  }
}

const bot = new Q2TAutomationBot();
const app = express();
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    automation: AUTOMATION_BASE,
    callback: automationCallbackUrl(),
  });
});

app.post('/api/messages', async (req, res) => {
  await adapter.process(req, res, (context) => bot.run(context));
});

app.post('/automation-callback', async (req, res) => {
  try {
    const payload = req.body || {};
    const jobId = payload.jobId;
    console.log('[Q2T BOT] automation-callback', {
      jobId,
      result: payload.result,
      suite: payload.suite,
    });

    const ref = (jobId && jobConversations.get(jobId)) || null;
    if (!ref) {
      console.warn('[Q2T BOT] No conversation reference for job', jobId);
      return res.status(202).json({ ok: true, delivered: false, reason: 'no_conversation_ref' });
    }

    await adapter.continueConversationAsync(
      process.env.MicrosoftAppId || '',
      ref,
      async (context) => {
        await context.sendActivity(
          MessageFactory.attachment(CardFactory.adaptiveCard(resultCard(payload)))
        );
      }
    );
    if (jobId) jobConversations.delete(jobId);
    return res.json({ ok: true, delivered: true });
  } catch (err) {
    console.error('[Q2T BOT] callback error', err);
    return res.status(500).json({ ok: false, error: String(err?.message || err) });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Q2T Automation Teams bot on :${PORT}`);
  console.log(`  Dashboard API: ${AUTOMATION_BASE}`);
  console.log(`  Callback:      ${automationCallbackUrl()}`);
  console.log(`  Messages:      POST /api/messages`);
});
