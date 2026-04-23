require("http").createServer((req, res) => {
  res.end("OK");
}).listen(3000);

const {
  Client,
  GatewayIntentBits,
  Partials,
  AuditLogEvent,
  EmbedBuilder
} = require('discord.js');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates
  ],
  partials: [Partials.Message, Partials.Channel]
});

const LOG_CHANNEL_ID = "1496785616757719122";
const MUTED_ROLE_NAME = "Muted";

const voiceJoinTime = new Map();
const voiceTotalTime = new Map();
const userMessages = new Map();
const userXP = new Map();

function getTime() {
  return new Date().toLocaleString("en-US");
}

function formatDuration(ms) {
  const s = Math.floor(ms / 1000) % 60;
  const m = Math.floor(ms / 60000) % 60;
  const h = Math.floor(ms / 3600000);
  return `${h}h ${m}m ${s}s`;
}

function logEmbed(title, desc, color = 0x5865F2) {
  return new EmbedBuilder()
    .setTitle(title)
    .setDescription(desc)
    .setColor(color)
    .setFooter({ text: getTime() });
}

client.on("clientReady", () => {
  console.log(`🔥 ${client.user.tag} is online`);
});

client.on("voiceStateUpdate", async (oldState, newState) => {
  const ch = newState.guild.channels.cache.get(LOG_CHANNEL_ID);
  if (!ch) return;

  const member = newState.member;

  if (!oldState.channel && newState.channel) {
    voiceJoinTime.set(member.id, Date.now());

    ch.send({
      embeds: [
        logEmbed("Voice Join", `<@${member.id}> joined <#${newState.channel.id}>`)
      ],
      allowedMentions: { parse: [] }
    });
  }

  if (oldState.channel && !newState.channel) {
    const join = voiceJoinTime.get(member.id);
    let duration = "0s";

    if (join) {
      const time = Date.now() - join;
      duration = formatDuration(time);

      voiceJoinTime.delete(member.id);

      const total = (voiceTotalTime.get(member.id) || 0) + time;
      voiceTotalTime.set(member.id, total);
    }

    ch.send({
      embeds: [
        logEmbed(
          "Voice Leave",
          `<@${member.id}> left <#${oldState.channel.id}>\n⏱️ Session: ${duration}`
        )
      ],
      allowedMentions: { parse: [] }
    });
  }

  if (oldState.channel && newState.channel && oldState.channel.id !== newState.channel.id) {
    let join = voiceJoinTime.get(member.id);
    let duration = "0s";

    if (!join) {
      voiceJoinTime.set(member.id, Date.now());
    } else {
      const time = Date.now() - join;
      duration = formatDuration(time);
      voiceJoinTime.set(member.id, Date.now());
    }

    let executor = null;

    await new Promise(res => setTimeout(res, 800));

    try {
      const logs = await newState.guild.fetchAuditLogs({
        limit: 1,
        type: AuditLogEvent.MemberMove
      });

      const entry = logs.entries.first();

      if (entry && entry.target.id === member.id) {
        executor = entry.executor.tag;
      }
    } catch {}

    return ch.send({
      embeds: [
        logEmbed(
          "Voice Move",
          executor
            ? `👮 ${executor} moved <@${member.id}>
📍 From: <#${oldState.channel.id}>
➡️ To: <#${newState.channel.id}>
⏱️ Time in previous channel: ${duration}`
            : `👤 <@${member.id}> moved (self or unknown)
📍 From: <#${oldState.channel.id}>
➡️ To: <#${newState.channel.id}>
⏱️ Time in previous channel: ${duration}`
        )
      ],
      allowedMentions: { parse: [] }
    });
  }
});

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;

  const xp = (userXP.get(message.author.id) || 0) + 10;
  userXP.set(message.author.id, xp);

  const level = Math.floor(xp / 100);

  if (xp % 100 === 0) {
    message.channel.send(`🎉 <@${message.author.id}> leveled up to ${level}`);
  }

  const data = userMessages.get(message.author.id) || [];
  data.push(Date.now());
  userMessages.set(message.author.id, data);

  const recent = data.filter(t => Date.now() - t < 5000);

  if (recent.length >= 5) {
    try {
      await message.delete();

      let mutedRole = message.guild.roles.cache.find(r => r.name === MUTED_ROLE_NAME);

      if (!mutedRole) {
        mutedRole = await message.guild.roles.create({
          name: MUTED_ROLE_NAME,
          permissions: []
        });
      }

      await message.member.roles.add(mutedRole);

      message.channel.send(`🚫 <@${message.author.id}> muted for spam`);
    } catch {}
  }
});

client.on("guildMemberUpdate", (oldMember, newMember) => {
  const ch = newMember.guild.channels.cache.get(LOG_CHANNEL_ID);
  if (!ch) return;

  const oldRoles = oldMember.roles.cache;
  const newRoles = newMember.roles.cache;

  const added = newRoles.filter(r => !oldRoles.has(r.id));
  const removed = oldRoles.filter(r => !newRoles.has(r.id));

  added.forEach(role => {
    ch.send({
      embeds: [logEmbed("Role Added", `<@${newMember.id}> got role **${role.name}**`)],
      allowedMentions: { parse: [] }
    });
  });

  removed.forEach(role => {
    ch.send({
      embeds: [logEmbed("Role Removed", `<@${newMember.id}> lost role **${role.name}**`)],
      allowedMentions: { parse: [] }
    });
  });
});

client.on("messageCreate", (message) => {
  if (message.content === "!voicetime") {
    const time = voiceTotalTime.get(message.author.id) || 0;
    message.reply(`⏱️ Total voice time: ${formatDuration(time)}`);
  }

  if (message.content === "!rank") {
    const xp = userXP.get(message.author.id) || 0;
    const level = Math.floor(xp / 100);
    message.reply(`📊 Level: ${level} | XP: ${xp}`);
  }
});

client.login(process.env.TOKEN);