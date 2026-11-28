import { waitUntil } from '@vercel/functions';
import requisition from '../lib/requisition.js';

const {
  buildRequisitionModal,
  buildCeoDecisionModal,
  buildCompleteModal,
  cacheInvoiceToAppsScript,
  processModalSubmission,
  verifyDiscordSignature
} = requisition;

const ALLOWED_INVOICE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'application/pdf'
]);

function getStringOption(options, name) {
  return options?.find(opt => opt.name === name)?.value || '';
}

function getModalFields(components) {
  const fields = {};
  for (const row of components || []) {
    for (const component of row.components || []) {
      if (component.custom_id) {
        fields[component.custom_id] = component.value ?? '';
      }
    }
  }
  return fields;
}

async function sendFollowUp(interaction, body) {
  const url = `https://discord.com/api/v10/webhooks/${interaction.application_id}/${interaction.token}/messages/@original`;
  const response = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    console.error(`Discord follow-up failed (${response.status}): ${errText}`);
  }
}

async function handleDeferredModal(interaction) {
  try {
    const fields = getModalFields(interaction.data?.components);
    const replyPayload = await processModalSubmission(interaction.data?.custom_id || '', fields);
    await sendFollowUp(interaction, replyPayload);
  } catch (err) {
    console.error('Modal processing error:', err);
    await sendFollowUp(interaction, {
      content: `❌ Unexpected error: ${err?.message || 'Unknown error'}`
    });
  }
}

export async function GET() {
  return Response.json({
    ok: true,
    endpoint: '/api/interactions',
    configured: Boolean(process.env.DISCORD_PUBLIC_KEY)
  });
}

export async function POST(request) {
  const publicKey = process.env.DISCORD_PUBLIC_KEY;
  if (!publicKey) {
    console.error('DISCORD_PUBLIC_KEY is not configured');
    return Response.json({ error: 'Server misconfigured: missing DISCORD_PUBLIC_KEY' }, { status: 500 });
  }

  const signature = request.headers.get('x-signature-ed25519');
  const timestamp = request.headers.get('x-signature-timestamp');
  const rawBody = await request.text();

  if (!verifyDiscordSignature(rawBody, signature, timestamp, publicKey)) {
    return new Response('Invalid request signature', { status: 401 });
  }

  let interaction;
  try {
    interaction = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  // 1. PING (required by Discord when saving Interactions Endpoint URL)
  if (interaction.type === 1) {
    return Response.json({ type: 1 });
  }

  // 2. APPLICATION_COMMAND (Slash commands -> respond immediately with Modal)
  if (interaction.type === 2) {
    const { name, options, resolved } = interaction.data || {};

    if (name === 'requisition') {
      const modal = buildRequisitionModal(
        getStringOption(options, 'office'),
        getStringOption(options, 'category'),
        getStringOption(options, 'department')
      );
      return Response.json({ type: 9, data: modal });
    }

    if (name === 'ceo-decision') {
      const modal = buildCeoDecisionModal(
        getStringOption(options, 'decision'),
        getStringOption(options, 'assigned_to')
      );
      return Response.json({ type: 9, data: modal });
    }

    if (name === 'complete-requisition') {
      const attachmentId = getStringOption(options, 'invoice');
      const attachment = attachmentId ? resolved?.attachments?.[attachmentId] : null;
      let invoiceKey = '';

      if (attachment) {
        const contentType = (attachment.content_type || '').split(';')[0].trim().toLowerCase();
        const extOk = /\.(jpe?g|png|pdf)$/i.test(attachment.filename || '');
        if (!ALLOWED_INVOICE_TYPES.has(contentType) && !extOk) {
          return Response.json({
            type: 4,
            data: { content: '❌ Invalid invoice file type. Please upload a **JPG**, **PNG**, or **PDF**.', flags: 64 }
          });
        }
        if ((attachment.size || 0) > 10 * 1024 * 1024) {
          return Response.json({
            type: 4,
            data: { content: '❌ Invoice file is too large (max 10 MB).', flags: 64 }
          });
        }

        invoiceKey = String(interaction.id);
        waitUntil(cacheInvoiceToAppsScript(invoiceKey, attachment));
      }

      return Response.json({ type: 9, data: buildCompleteModal(invoiceKey) });
    }

    return Response.json({
      type: 4,
      data: { content: `❌ Unknown command: ${name}`, flags: 64 }
    });
  }

  // 3. MODAL_SUBMIT (Defer immediately within 3s, finish Apps Script call via waitUntil)
  if (interaction.type === 5) {
    waitUntil(handleDeferredModal(interaction));
    return Response.json({
      type: 5,
      data: { flags: 64 }
    });
  }

  return Response.json({ error: 'Unsupported interaction type' }, { status: 400 });
}