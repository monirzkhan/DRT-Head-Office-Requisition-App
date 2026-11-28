const crypto = require('node:crypto');

// Ed25519 SubjectPublicKeyInfo (SPKI) DER prefix for raw 32-byte public keys
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

const OFFICES = [
  'Head Office (DHK)',
  'Branch Office (CTG)'
];

const CATEGORIES = [
  'IT & Hardware',
  'Office Supplies',
  'Branding & ID',
  'Furniture & Admin',
  'Maintenance',
  'Digital Assets'
];

const DEPARTMENTS = [
  'Reservation',
  'Office',
  'Sales & Marketing',
  'HR & Admin',
  'Accounts & Finance'
];

const DECISIONS = [
  'Approved',
  'On Hold',
  'Rejected'
];

const STAFF_MEMBERS = [
  'Tanvir',
  'Tarek',
  'Nabil',
  'Tauhid',
  'Bashar',
  'Tamim',
  'Atiq'
];

const toChoices = list => list.map(value => ({ name: value, value }));

const COMMANDS = [
  {
    name: 'requisition',
    description: 'Submit a new requisition to DRT-HEAD-OFFICE-OPS',
    options: [
      {
        type: 3, // STRING
        name: 'office',
        description: 'Select Office',
        required: true,
        choices: toChoices(OFFICES)
      },
      {
        type: 3, // STRING
        name: 'category',
        description: 'Select Category',
        required: true,
        choices: toChoices(CATEGORIES)
      },
      {
        type: 3, // STRING
        name: 'department',
        description: 'Select Department',
        required: true,
        choices: toChoices(DEPARTMENTS)
      }
    ]
  },
  {
    name: 'ceo-decision',
    description: 'CEO: Approve, Put On Hold, or Reject a requisition',
    options: [
      {
        type: 3, // STRING
        name: 'decision',
        description: 'CEO Decision',
        required: true,
        choices: toChoices(DECISIONS)
      },
      {
        type: 3, // STRING
        name: 'assigned_to',
        description: 'Assign to staff member',
        required: false,
        choices: toChoices(STAFF_MEMBERS)
      }
    ]
  },
  {
    name: 'complete-requisition',
    description: 'Mark an Approved requisition as Completed with final amount & optional invoice',
    options: [
      {
        type: 11, // ATTACHMENT
        name: 'invoice',
        description: 'Optional Invoice file (JPG, PNG, or PDF)',
        required: false
      }
    ]
  },
  {
    name: 'report',
    description: 'Executive Dashboard Report (CEO, Director & Chairman)',
    options: [
      {
        type: 3, // STRING
        name: 'office',
        description: 'Filter by Office (default: All Offices)',
        required: false,
        choices: [
          { name: 'All Offices (DHK + CTG)', value: 'All' },
          { name: 'Head Office (DHK)', value: 'Head Office (DHK)' },
          { name: 'Branch Office (CTG)', value: 'Branch Office (CTG)' }
        ]
      },
      {
        type: 3, // STRING
        name: 'visibility',
        description: 'Show only to you or post in channel (default: Only Me)',
        required: false,
        choices: [
          { name: 'Only Me (Private)', value: 'private' },
          { name: 'Post to Channel', value: 'public' }
        ]
      }
    ]
  }
];

function parseIdList(raw) {
  return String(raw || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * Restrict /ceo-decision to designated CEO channel (CEO_CHANNEL_ID) and CEO user/role (CEO_USER_IDS / CEO_ROLE_IDS)
 */
function checkCeoPermission(interaction, env = process.env) {
  const allowedChannel = String(env.CEO_CHANNEL_ID || '').trim();
  if (allowedChannel && interaction.channel_id !== allowedChannel) {
    return {
      allowed: false,
      reason: `🔒 \`/ceo-decision\` can only be used in <#${allowedChannel}>.`
    };
  }

  const allowedUsers = parseIdList(env.CEO_USER_IDS);
  const allowedRoles = parseIdList(env.CEO_ROLE_IDS);
  if (allowedUsers.length > 0 || allowedRoles.length > 0) {
    const userId = interaction.member?.user?.id || interaction.user?.id || '';
    const userRoles = interaction.member?.roles || [];
    const hasUser = allowedUsers.includes(userId);
    const hasRole = userRoles.some(r => allowedRoles.includes(r));

    if (!hasUser && !hasRole) {
      return {
        allowed: false,
        reason: '🔒 Access denied: Only the **CEO** can approve, hold, or reject requisitions.'
      };
    }
  }

  return { allowed: true };
}

/**
 * Optional restriction for /report (CEO, Director, Chairman via REPORT_USER_IDS / REPORT_ROLE_IDS)
 */
function checkReportPermission(interaction, env = process.env) {
  const allowedUsers = parseIdList(env.REPORT_USER_IDS);
  const allowedRoles = parseIdList(env.REPORT_ROLE_IDS);
  if (allowedUsers.length === 0 && allowedRoles.length === 0) {
    return { allowed: true };
  }

  const userId = interaction.member?.user?.id || interaction.user?.id || '';
  const userRoles = interaction.member?.roles || [];
  const hasUser = allowedUsers.includes(userId);
  const hasRole = userRoles.some(r => allowedRoles.includes(r));

  if (!hasUser && !hasRole) {
    return {
      allowed: false,
      reason: '🔒 Access denied: `/report` is restricted to **CEO, Director, and Chairman**.'
    };
  }

  return { allowed: true };
}

function encodeRequisitionCustomId(office, category, department) {
  return `modal_req:${OFFICES.indexOf(office)}:${CATEGORIES.indexOf(category)}:${DEPARTMENTS.indexOf(department)}`;
}

function decodeRequisitionCustomId(customId) {
  const [, oIdx, cIdx, dIdx] = customId.split(':');
  return {
    office: OFFICES[Number(oIdx)] || '',
    category: CATEGORIES[Number(cIdx)] || '',
    department: DEPARTMENTS[Number(dIdx)] || ''
  };
}

function encodeCeoCustomId(decision, assignedTo) {
  const dIdx = DECISIONS.indexOf(decision);
  const aIdx = assignedTo ? STAFF_MEMBERS.indexOf(assignedTo) : -1;
  return `modal_ceo:${dIdx}:${aIdx}`;
}

function decodeCeoCustomId(customId) {
  const [, dIdx, aIdx] = customId.split(':');
  return {
    decision: DECISIONS[Number(dIdx)] || '',
    assignedTo: Number(aIdx) >= 0 ? (STAFF_MEMBERS[Number(aIdx)] || '') : ''
  };
}

function buildRequisitionModal(office, category, department) {
  return {
    custom_id: encodeRequisitionCustomId(office, category, department),
    title: 'New Requisition Form',
    components: [
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'item',
            label: 'Requirement / Item',
            style: 1,
            placeholder: 'e.g., Need PC for Reservation Office',
            required: true
          }
        ]
      },
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'reqBy',
            label: 'Requisition By',
            style: 1,
            placeholder: 'e.g., Mohammad Moniruzzaman',
            required: true
          }
        ]
      },
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'targetDate',
            label: 'Targeted Complete (YYYY-MM-DD)',
            style: 1,
            placeholder: 'e.g., 2026-12-05',
            required: true
          }
        ]
      },
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'budget',
            label: 'Budget (৳)',
            style: 1,
            placeholder: 'e.g., 50000',
            required: true
          }
        ]
      }
    ]
  };
}

function buildCeoDecisionModal(decision, assignedTo) {
  return {
    custom_id: encodeCeoCustomId(decision, assignedTo),
    title: `CEO Decision: ${decision}`,
    components: [
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'reqId',
            label: 'Requisition ID',
            style: 1,
            placeholder: 'e.g., REQ-2026-004',
            required: true
          }
        ]
      },
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'ceoRemarks',
            label: 'CEO Remarks / Reason',
            style: 2,
            placeholder: decision === 'Approved' ? 'Optional remarks' : 'Required reason for On Hold / Rejected',
            required: decision !== 'Approved'
          }
        ]
      }
    ]
  };
}

function buildCompleteModal(invoiceKey = '') {
  return {
    custom_id: invoiceKey ? `modal_complete:${invoiceKey}` : 'modal_complete',
    title: 'Complete Requisition (Done)',
    components: [
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'reqId',
            label: 'Requisition ID',
            style: 1,
            placeholder: 'e.g., REQ-2026-004',
            required: true
          }
        ]
      },
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'completedAmount',
            label: 'Completed Amount (৳)',
            style: 1,
            placeholder: 'e.g., 48500',
            required: true
          }
        ]
      },
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'notes',
            label: 'Notes / Vendor (Optional)',
            style: 2,
            placeholder: 'e.g., Purchased from Star Tech',
            required: false
          }
        ]
      }
    ]
  };
}

async function fetchDashboardReport(office = 'All', env = process.env) {
  const res = await postToAppsScript({ action: 'report', office }, env);
  if (!res.ok) return { content: `❌ Error loading report: ${res.error || 'Unknown error'}` };

  const scopeLabel = res.officeFilter === 'All' ? 'All Offices (DHK + CTG)' : res.officeFilter;
  const fields = [
    { name: '📋 Total Requisitions', value: String(res.total), inline: true },
    { name: '🔴 Pending CEO Approval', value: String(res.pending), inline: true },
    { name: '🔵 Approved & Active', value: `${res.approvedActive} (${res.inProgress} In Progress)`, inline: true },
    { name: '🟢 Completed Purchases', value: String(res.completed), inline: true },
    { name: '⏸️ On Hold / ❌ Rejected', value: `${res.onHold} Hold • ${res.rejected} Rejected`, inline: true },
    { name: '📈 Completion Rate', value: String(res.completionRate), inline: true },
    { name: '💰 Total Budget', value: String(res.totalBudgetFormatted), inline: true },
    { name: '💸 Completed Spend', value: String(res.completedSpendFormatted), inline: true },
    { name: '✨ Budget Savings', value: String(res.budgetSavingsFormatted), inline: true },
    {
      name: `📅 Today (${res.todayStr}) & ${res.monthLabel}`,
      value: `Today: **${res.todayCount}** items (${res.todaySpendFormatted}) • This Month: **${res.monthCount}** items (${res.monthSpendFormatted})`,
      inline: false
    }
  ];

  if (res.officeFilter === 'All') {
    fields.push(
      {
        name: '🏢 Head Office (DHK)',
        value: `Req: **${res.dhk.total}** | Pending: **${res.dhk.pending}** | Active: **${res.dhk.inProgress}** | Done: **${res.dhk.completed}**\nBudget: ${res.dhk.budgetFormatted} • Spend: ${res.dhk.spendFormatted} • Savings: ${res.dhk.savingsFormatted}`,
        inline: false
      },
      {
        name: '🏢 Branch Office (CTG)',
        value: `Req: **${res.ctg.total}** | Pending: **${res.ctg.pending}** | Active: **${res.ctg.inProgress}** | Done: **${res.ctg.completed}**\nBudget: ${res.ctg.budgetFormatted} • Spend: ${res.ctg.spendFormatted} • Savings: ${res.ctg.savingsFormatted}`,
        inline: false
      }
    );
  }

  if (Array.isArray(res.pendingItems) && res.pendingItems.length > 0) {
    fields.push({
      name: '⏳ Awaiting CEO Sign-off (Top 5)',
      value: res.pendingItems.join('\n'),
      inline: false
    });
  }

  return {
    embeds: [
      {
        title: `📊 DRT-HEAD-OFFICE-OPS • Executive Report (${scopeLabel})`,
        url: 'https://docs.google.com/spreadsheets/d/10weLY_MAHcDZdZhynGGEXem-R24YdiAbKU2s8uJ8Q68/edit',
        color: 0x1b2a4a,
        fields,
        footer: { text: `Dhiofur Rahman Travels • Generated ${res.generatedAt}` }
      }
    ]
  };
}

async function cacheInvoiceToAppsScript(invoiceKey, attachment, env = process.env) {
  try {
    const fileRes = await fetch(attachment.url);
    if (!fileRes.ok) {
      console.error(`Failed to download Discord invoice (${fileRes.status})`);
      return;
    }
    const arrayBuf = await fileRes.arrayBuffer();
    const invoiceBase64 = Buffer.from(arrayBuf).toString('base64');
    const contentType = (attachment.content_type || 'application/octet-stream').split(';')[0].trim();

    const res = await postToAppsScript({
      action: 'cache_invoice',
      invoiceKey,
      invoiceName: attachment.filename || 'invoice',
      invoiceMimeType: contentType,
      invoiceBase64
    }, env);

    if (!res.ok) {
      console.error('Apps Script cache_invoice failed:', res.error);
    }
  } catch (err) {
    console.error('cacheInvoiceToAppsScript error:', err);
  }
}

async function postToAppsScript(payload, env = process.env) {
  const { APPS_SCRIPT_URL, BOT_API_SECRET } = env;
  if (!APPS_SCRIPT_URL) {
    return { ok: false, error: 'Missing APPS_SCRIPT_URL environment variable' };
  }

  const response = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, secret: BOT_API_SECRET })
  });

  const text = await response.text();
  try {
    const parsed = JSON.parse(text);
    if (!response.ok && parsed && parsed.ok === undefined) {
      return { ok: false, error: parsed.error || `Apps Script HTTP ${response.status}` };
    }
    return parsed;
  } catch {
    return {
      ok: false,
      error: `Apps Script returned invalid JSON (HTTP ${response.status})`
    };
  }
}

async function processModalSubmission(customId, fields, env = process.env) {
  if (customId.startsWith('modal_req:')) {
    const ctx = decodeRequisitionCustomId(customId);
    const res = await postToAppsScript({
      action: 'submit',
      item: fields.item,
      office: ctx.office,
      category: ctx.category,
      department: ctx.department,
      reqBy: fields.reqBy,
      targetDate: fields.targetDate,
      budget: fields.budget
    }, env);

    if (!res.ok) return { content: `❌ Error: ${res.error || 'Unknown error'}` };

    return {
      embeds: [
        {
          title: `✅ Requisition Submitted: ${res.reqId}`,
          color: 0x1b2a4a,
          fields: [
            { name: 'Submission ID', value: String(res.reqId ?? 'N/A'), inline: true },
            { name: 'Status', value: String(res.status ?? 'N/A'), inline: true },
            { name: 'CEO Approval', value: String(res.ceoApproval ?? 'N/A'), inline: true },
            { name: 'Requirement / Item', value: String(res.item ?? 'N/A'), inline: false },
            { name: 'Office', value: String(res.office ?? 'N/A'), inline: true },
            { name: 'Category', value: String(res.category ?? 'N/A'), inline: true },
            { name: 'Department', value: String(res.department ?? 'N/A'), inline: true },
            { name: 'Requisition By', value: String(res.reqBy ?? 'N/A'), inline: true },
            { name: 'Targeted Complete', value: String(res.targetDate ?? 'N/A'), inline: true },
            { name: 'Budget', value: String(res.budgetFormatted ?? 'N/A'), inline: true }
          ]
        }
      ]
    };
  }

  if (customId.startsWith('modal_ceo:')) {
    const ctx = decodeCeoCustomId(customId);
    const res = await postToAppsScript({
      action: 'ceo_decision',
      reqId: fields.reqId,
      decision: ctx.decision,
      assignedTo: ctx.assignedTo,
      ceoRemarks: fields.ceoRemarks || ''
    }, env);

    if (!res.ok) return { content: `❌ Error: ${res.error || 'Unknown error'}` };

    const assignedSuffix = res.assignedTo ? `, Assigned To: **${res.assignedTo}**` : '';
    return {
      content: `✅ **${res.reqId}** updated to **${res.decision}** (Status: **${res.status}**${assignedSuffix}).`
    };
  }

  if (customId === 'modal_complete' || customId.startsWith('modal_complete:')) {
    const invoiceKey = customId.includes(':') ? customId.split(':')[1] : '';
    const res = await postToAppsScript({
      action: 'complete',
      reqId: fields.reqId,
      completedAmount: fields.completedAmount,
      notes: fields.notes || '',
      invoiceKey
    }, env);

    if (!res.ok) return { content: `❌ Error: ${res.error || 'Unknown error'}` };

    let invoiceMsg = '';
    if (invoiceKey && !res.invoiceUrl) {
      invoiceMsg = '\n⚠️ Invoice was attached, but could not be linked. Please check Apps Script deployment.';
    } else if (res.invoiceUrl) {
      invoiceMsg = `\n📄 Invoice saved to Drive: ${res.invoiceUrl}`;
    }

    return {
      content: `🏁 **${res.reqId}** (${res.item}) marked **Completed** with amount **${res.completedAmtFormatted}**!${invoiceMsg}`
    };
  }

  return { content: `❌ Unknown modal submission: ${customId}` };
}

function verifyDiscordSignature(rawBody, signatureHex, timestamp, publicKeyHex) {
  if (!rawBody || !signatureHex || !timestamp || !publicKeyHex) return false;
  if (!/^[0-9a-fA-F]{128}$/.test(signatureHex) || !/^[0-9a-fA-F]{64}$/.test(publicKeyHex)) {
    return false;
  }

  try {
    const keyObject = crypto.createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyHex, 'hex')]),
      format: 'der',
      type: 'spki'
    });
    return crypto.verify(
      null,
      Buffer.from(timestamp + rawBody),
      keyObject,
      Buffer.from(signatureHex, 'hex')
    );
  } catch {
    return false;
  }
}

module.exports = {
  COMMANDS,
  buildRequisitionModal,
  buildCeoDecisionModal,
  buildCompleteModal,
  cacheInvoiceToAppsScript,
  checkCeoPermission,
  checkReportPermission,
  decodeRequisitionCustomId,
  decodeCeoCustomId,
  fetchDashboardReport,
  postToAppsScript,
  processModalSubmission,
  verifyDiscordSignature
};