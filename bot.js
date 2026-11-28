require('dotenv').config();
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes
} = require('discord.js');
const {
  COMMANDS,
  buildRequisitionModal,
  buildCeoDecisionModal,
  buildCompleteModal,
  processModalSubmission
} = require('./lib/requisition');

const {
  DISCORD_TOKEN,
  DISCORD_CLIENT_ID,
  DISCORD_GUILD_ID
} = process.env;

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('ready', async () => {
  console.log(`Logged in as ${client.user.tag}`);
  const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);
  await rest.put(Routes.applicationGuildCommands(DISCORD_CLIENT_ID, DISCORD_GUILD_ID), { body: COMMANDS });
  console.log('Slash commands registered.');
});

client.on('interactionCreate', async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'requisition') {
        const modal = buildRequisitionModal(
          interaction.options.getString('office'),
          interaction.options.getString('category'),
          interaction.options.getString('department')
        );
        await interaction.showModal(modal);
      }

      if (interaction.commandName === 'ceo-decision') {
        const modal = buildCeoDecisionModal(
          interaction.options.getString('decision'),
          interaction.options.getString('assigned_to') || ''
        );
        await interaction.showModal(modal);
      }

      if (interaction.commandName === 'complete-requisition') {
        await interaction.showModal(buildCompleteModal());
      }
    }

    if (interaction.isModalSubmit()) {
      await interaction.deferReply({ ephemeral: true });

      const fields = {};
      for (const [key, component] of interaction.fields.fields) {
        fields[key] = component.value;
      }

      const replyPayload = await processModalSubmission(interaction.customId, fields);
      return interaction.editReply(replyPayload);
    }
  } catch (err) {
    console.error(err);
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(`❌ Unexpected error: ${err.message}`);
    }
  }
});

client.login(DISCORD_TOKEN);
