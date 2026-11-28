require('dotenv').config();
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  EmbedBuilder
} = require('discord.js');

const {
  DISCORD_TOKEN,
  DISCORD_CLIENT_ID,
  DISCORD_GUILD_ID,
  APPS_SCRIPT_URL,
  BOT_API_SECRET
} = process.env;

// Cache dropdown/attachment selections between slash command and modal submit
const pendingModalContext = new Map();

const ALLOWED_INVOICE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'application/pdf'
]);

const commands = [
  // 1. /requisition (Manager / Director / Employee submits new requisition)
  new SlashCommandBuilder()
    .setName('requisition')
    .setDescription('Submit a new requisition to DRT-HEAD-OFFICE-OPS')
    .addStringOption(opt =>
      opt.setName('office')
        .setDescription('Select Office')
        .setRequired(true)
        .addChoices(
          { name: 'Head Office (DHK)', value: 'Head Office (DHK)' },
          { name: 'Branch Office (CTG)', value: 'Branch Office (CTG)' }
        )
    )
    .addStringOption(opt =>
      opt.setName('category')
        .setDescription('Select Category')
        .setRequired(true)
        .addChoices(
          { name: 'IT & Hardware', value: 'IT & Hardware' },
          { name: 'Office Supplies', value: 'Office Supplies' },
          { name: 'Branding & ID', value: 'Branding & ID' },
          { name: 'Furniture & Admin', value: 'Furniture & Admin' },
          { name: 'Maintenance', value: 'Maintenance' },
          { name: 'Digital Assets', value: 'Digital Assets' }
        )
    )
    .addStringOption(opt =>
      opt.setName('department')
        .setDescription('Select Department')
        .setRequired(true)
        .addChoices(
          { name: 'Reservation', value: 'Reservation' },
          { name: 'Office', value: 'Office' },
          { name: 'Sales & Marketing', value: 'Sales & Marketing' },
          { name: 'HR & Admin', value: 'HR & Admin' },
          { name: 'Accounts & Finance', value: 'Accounts & Finance' }
        )
    ),

  // 2. /ceo-decision (CEO approves, holds, or rejects and assigns)
  new SlashCommandBuilder()
    .setName('ceo-decision')
    .setDescription('CEO: Approve, Put On Hold, or Reject a requisition')
    .addStringOption(opt =>
      opt.setName('decision')
        .setDescription('CEO Decision')
        .setRequired(true)
        .addChoices(
          { name: 'Approved', value: 'Approved' },
          { name: 'On Hold', value: 'On Hold' },
          { name: 'Rejected', value: 'Rejected' }
        )
    )
    .addStringOption(opt =>
      opt.setName('assigned_to')
        .setDescription('Assign to staff member')
        .setRequired(false)
        .addChoices(
          { name: 'Tanvir', value: 'Tanvir' },
          { name: 'Tarek', value: 'Tarek' },
          { name: 'Nabil', value: 'Nabil' },
          { name: 'Tauhid', value: 'Tauhid' },
          { name: 'Bashar', value: 'Bashar' },
          { name: 'Tamim', value: 'Tamim' },
          { name: 'Atiq', value: 'Atiq' }
        )
    ),

  // 3. /complete-requisition (Assigned person marks requisition Done with Completed Amount + Optional Invoice)
  new SlashCommandBuilder()
    .setName('complete-requisition')
    .setDescription('Mark an Approved requisition as Completed with final amount & optional invoice')
    .addAttachmentOption(opt =>
      opt.setName('invoice')
        .setDescription('Optional Invoice file (JPG, PNG, or PDF)')
        .setRequired(false)
    )
].map(cmd => cmd.toJSON());

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('ready', async () => {
  console.log(`Logged in as ${client.user.tag}`);
  const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);
  await rest.put(Routes.applicationGuildCommands(DISCORD_CLIENT_ID, DISCORD_GUILD_ID), { body: commands });
  console.log('Slash commands registered.');
});

client.on('interactionCreate', async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'requisition') {
        pendingModalContext.set(interaction.user.id, {
          office: interaction.options.getString('office'),
          category: interaction.options.getString('category'),
          department: interaction.options.getString('department')
        });

        const modal = new ModalBuilder()
          .setCustomId('modal_requisition')
          .setTitle('New Requisition Form');

        modal.addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('item')
              .setLabel('Requirement / Item')
              .setPlaceholder('e.g., Need PC for Reservation Office')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('reqBy')
              .setLabel('Requisition By')
              .setPlaceholder('e.g., Mohammad Moniruzzaman')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('targetDate')
              .setLabel('Targeted Complete (YYYY-MM-DD)')
              .setPlaceholder('e.g., 2026-12-05')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('budget')
              .setLabel('Budget (৳)')
              .setPlaceholder('e.g., 50000')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
          )
        );

        await interaction.showModal(modal);
      }

      if (interaction.commandName === 'ceo-decision') {
        pendingModalContext.set(interaction.user.id, {
          decision: interaction.options.getString('decision'),
          assignedTo: interaction.options.getString('assigned_to') || ''
        });

        const decision = interaction.options.getString('decision');
        const modal = new ModalBuilder()
          .setCustomId('modal_ceo_decision')
          .setTitle(`CEO Decision: ${decision}`);

        modal.addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('reqId')
              .setLabel('Requisition ID')
              .setPlaceholder('e.g., REQ-2026-004')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('ceoRemarks')
              .setLabel('CEO Remarks / Reason')
              .setPlaceholder(decision === 'Approved' ? 'Optional remarks' : 'Required reason for On Hold / Rejected')
              .setStyle(TextInputStyle.Paragraph)
              .setRequired(decision !== 'Approved')
          )
        );

        await interaction.showModal(modal);
      }

      if (interaction.commandName === 'complete-requisition') {
        const attachment = interaction.options.getAttachment('invoice');
        if (attachment) {
          const contentType = (attachment.contentType || '').split(';')[0].trim().toLowerCase();
          const extOk = /\.(jpe?g|png|pdf)$/i.test(attachment.name || '');
          if (!ALLOWED_INVOICE_TYPES.has(contentType) && !extOk) {
            return interaction.reply({
              content: '❌ Invalid invoice file type. Please upload a **JPG**, **PNG**, or **PDF**.',
              ephemeral: true
            });
          }
          if (attachment.size > 10 * 1024 * 1024) {
            return interaction.reply({
              content: '❌ Invoice file is too large (max 10 MB).',
              ephemeral: true
            });
          }
        }

        pendingModalContext.set(interaction.user.id, {
          invoice: attachment ? {
            url: attachment.url,
            name: attachment.name || 'invoice',
            contentType: (attachment.contentType || 'application/octet-stream').split(';')[0].trim()
          } : null
        });

        const modal = new ModalBuilder()
          .setCustomId('modal_complete')
          .setTitle('Complete Requisition (Done)');

        modal.addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('reqId')
              .setLabel('Requisition ID')
              .setPlaceholder('e.g., REQ-2026-004')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('completedAmount')
              .setLabel('Completed Amount (৳)')
              .setPlaceholder('e.g., 48500')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('notes')
              .setLabel('Notes / Vendor (Optional)')
              .setPlaceholder('e.g., Purchased from Star Tech')
              .setStyle(TextInputStyle.Paragraph)
              .setRequired(false)
          )
        );

        await interaction.showModal(modal);
      }
    }

    if (interaction.isModalSubmit()) {
      await interaction.deferReply({ ephemeral: true });

      if (interaction.customId === 'modal_requisition') {
        const ctx = pendingModalContext.get(interaction.user.id) || {};
        pendingModalContext.delete(interaction.user.id);

        const res = await postToAppsScript({
          action: 'submit',
          item: interaction.fields.getTextInputValue('item'),
          office: ctx.office,
          category: ctx.category,
          department: ctx.department,
          reqBy: interaction.fields.getTextInputValue('reqBy'),
          targetDate: interaction.fields.getTextInputValue('targetDate'),
          budget: interaction.fields.getTextInputValue('budget')
        });

        if (!res.ok) return interaction.editReply(`❌ Error: ${res.error}`);

        const embed = new EmbedBuilder()
          .setTitle(`✅ Requisition Submitted: ${res.reqId}`)
          .setColor(0x1b2a4a)
          .addFields(
            { name: 'Submission ID', value: res.reqId, inline: true },
            { name: 'Status', value: res.status, inline: true },
            { name: 'CEO Approval', value: res.ceoApproval, inline: true },
            { name: 'Requirement / Item', value: res.item, inline: false },
            { name: 'Office', value: res.office, inline: true },
            { name: 'Category', value: res.category, inline: true },
            { name: 'Department', value: res.department, inline: true },
            { name: 'Requisition By', value: res.reqBy, inline: true },
            { name: 'Targeted Complete', value: res.targetDate, inline: true },
            { name: 'Budget', value: res.budgetFormatted, inline: true }
          );

        return interaction.editReply({ embeds: [embed] });
      }

      if (interaction.customId === 'modal_ceo_decision') {
        const ctx = pendingModalContext.get(interaction.user.id) || {};
        pendingModalContext.delete(interaction.user.id);

        const res = await postToAppsScript({
          action: 'ceo_decision',
          reqId: interaction.fields.getTextInputValue('reqId'),
          decision: ctx.decision,
          assignedTo: ctx.assignedTo,
          ceoRemarks: interaction.fields.getTextInputValue('ceoRemarks')
        });

        if (!res.ok) return interaction.editReply(`❌ Error: ${res.error}`);
        return interaction.editReply(`✅ **${res.reqId}** updated to **${res.decision}** (Status: **${res.status}**${res.assignedTo ? `, Assigned To: **${res.assignedTo}**` : ''}).`);
      }

      if (interaction.customId === 'modal_complete') {
        const ctx = pendingModalContext.get(interaction.user.id) || {};
        pendingModalContext.delete(interaction.user.id);

        let invoicePayload = {};
        if (ctx.invoice) {
          const fileRes = await fetch(ctx.invoice.url);
          if (!fileRes.ok) {
            throw new Error(`Failed to download invoice from Discord (HTTP ${fileRes.status})`);
          }
          const arrayBuf = await fileRes.arrayBuffer();
          const b64 = Buffer.from(arrayBuf).toString('base64');
          console.log(`Uploading invoice: ${ctx.invoice.name} (${ctx.invoice.contentType}), base64 length=${b64.length}`);
          invoicePayload = {
            invoiceName: ctx.invoice.name,
            invoiceMimeType: ctx.invoice.contentType,
            invoiceBase64: b64
          };
        }

        const res = await postToAppsScript({
          action: 'complete',
          reqId: interaction.fields.getTextInputValue('reqId'),
          completedAmount: interaction.fields.getTextInputValue('completedAmount'),
          notes: interaction.fields.getTextInputValue('notes'),
          ...invoicePayload
        });

        if (!res.ok) return interaction.editReply(`❌ Error: ${res.error}`);

        let invoiceMsg = '';
        if (ctx.invoice && !res.invoiceUrl) {
          invoiceMsg = '\n⚠️ **Invoice was attached, but Apps Script did not return a Drive link.** Make sure you deployed a **New version** of Code.gs.';
        } else if (res.invoiceUrl) {
          invoiceMsg = `\n📄 Invoice saved to Drive: ${res.invoiceUrl}`;
        }
        return interaction.editReply(`🏁 **${res.reqId}** (${res.item}) marked **Completed** with amount **${res.completedAmtFormatted}**!${invoiceMsg}`);
      }
    }
  } catch (err) {
    console.error(err);
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(`❌ Unexpected error: ${err.message}`);
    }
  }
});

async function postToAppsScript(payload) {
  const response = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, secret: BOT_API_SECRET })
  });
  return response.json();
}

client.login(DISCORD_TOKEN);