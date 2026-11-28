require('dotenv').config();
const { COMMANDS } = require('../lib/requisition');

const { DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_GUILD_ID } = process.env;

async function registerCommands() {
  if (!DISCORD_TOKEN || !DISCORD_CLIENT_ID || !DISCORD_GUILD_ID) {
    throw new Error('Missing DISCORD_TOKEN, DISCORD_CLIENT_ID, or DISCORD_GUILD_ID in environment.');
  }

  const url = `https://discord.com/api/v10/applications/${DISCORD_CLIENT_ID}/guilds/${DISCORD_GUILD_ID}/commands`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bot ${DISCORD_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(COMMANDS)
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Discord command registration failed (${response.status}): ${text}`);
  }

  const registered = JSON.parse(text);
  console.log(`Registered ${registered.length} guild slash commands: ${registered.map(c => '/' + c.name).join(', ')}`);
}

registerCommands().catch(err => {
  console.error(err.message || err);
  process.exit(1);
});

