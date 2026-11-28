export async function GET() {
  return Response.json({
    ok: true,
    service: 'drt-head-office-ops-bot',
    mode: 'vercel-serverless-http-interactions',
    interactionsEndpoint: '/api/interactions',
    envConfigured: {
      DISCORD_PUBLIC_KEY: Boolean(process.env.DISCORD_PUBLIC_KEY),
      DISCORD_TOKEN: Boolean(process.env.DISCORD_TOKEN),
      DISCORD_CLIENT_ID: Boolean(process.env.DISCORD_CLIENT_ID),
      DISCORD_GUILD_ID: Boolean(process.env.DISCORD_GUILD_ID),
      APPS_SCRIPT_URL: Boolean(process.env.APPS_SCRIPT_URL),
      BOT_API_SECRET: Boolean(process.env.BOT_API_SECRET)
    }
  });
}

