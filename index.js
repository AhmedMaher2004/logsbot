require("http").createServer((req, res) => {
  res.end("OK");
}).listen(3000);

const {
  Client,
  GatewayIntentBits,
  Partials,
  AuditLogEvent,
  EmbedBuilder,
  Events   // أضفنا ده للـ events الجديدة
} = require('discord.js');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessageTyping   // مهم للـ typing detection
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
  return new Date().toLocaleString("en-US", { 
    timeZone: "Africa/Cairo",   // أو "Asia/Riyadh" لو سعودي
    hour12: true 
  });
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

// Ready Event
client.once(Events.ClientReady, () => {
  console.log(`🔥 ${client.user.tag} is online`);
});

// Voice State Update (Join / Leave / Move)
client.on("voiceStateUpdate", async (oldState, newState) => {
  const ch = newState.guild.channels.cache.get(LOG_CHANNEL_ID);
  if (!ch) return;

  const member = newState.member;
  if (!member) return;

  // ========== Join Voice ==========
  if (!oldState.channel && newState.channel) {
    voiceJoinTime.set(member.id, Date.now());

    ch.send({
      embeds: [logEmbed("Voice Join", `<@${member.id}> joined <#${newState.channel.id}>`)],
      allowedMentions: { parse: [] }
    });
  }

  // ========== Leave Voice ==========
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
      embeds: [logEmbed("Voice Leave", `<@${member.id}> left <#${oldState.channel.id}>\n⏱️ Session: ${duration}`)],
      allowedMentions: { parse: [] }
    });
  }

  // ========== Move Voice (Self or Admin) ==========
  if (oldState.channel && newState.channel && oldState.channel.id !== newState.channel.id) {
    let duration = "0s";
    const joinTime = voiceJoinTime.get(member.id);

    if (joinTime) {
      duration = formatDuration(Date.now() - joinTime);
    }
    voiceJoinTime.set(member.id, Date.now()); // reset للقناة الجديدة

    let executor = "Unknown";

    try {
      await new Promise(res => setTimeout(res, 800));

      const logs = await newState.guild.fetchAuditLogs({
        limit: 5,
        type: AuditLogEvent.MemberMove
      });

      const entry = logs.entries.find(e => 
        e.target?.id === member.id && 
        (Date.now() - e.createdTimestamp) < 8000
      );

      if (entry?.executor) {
        executor = entry.executor.tag;
      }
    } catch (err) {
      console.error("Audit Log Error:", err);
    }

    const isSelf = executor === "Unknown" || executor === member.user.tag;

    ch.send({
      embeds: [
        logEmbed(
          "Voice Move",
          isSelf 
            ? `👤 <@${member.id}> moved (self)\n📍 From: <#${oldState.channel.id}>\n➡️ To: <#${newState.channel.id}>\n⏱️ Previous: ${duration}`
            : `👮 ${executor} moved <@${member.id}>\n📍 From: <#${oldState.channel.id}>\n➡️ To: <#${newState.channel.id}>\n⏱️ Previous: ${duration}`
        )
      ],
      allowedMentions: { parse: [] }
    });
  }
});

// Typing Start (لما حد يفتح الشات ويبدأ يكتب)
client.on("typingStart", (typing) => {
  if (typing.user.bot) return;

  const logChannel = typing.guild?.channels.cache.get(LOG_CHANNEL_ID);
  if (!logChannel) return;

  logChannel.send({
    embeds: [logEmbed("Typing Started", `<@${typing.user.id}> started typing in <#${typing.channel.id}>`)],
    allowedMentions: { parse: [] }
  });
});

// Message Create (XP + Level + Anti-Spam + Commands)
client.on("messageCreate", async (message) => {
  if (message.author.bot) return;

  // XP & Level System
  let xp = (userXP.get(message.author.id) || 0) + 10;
  userXP.set(message.author.id, xp);

  const level = Math.floor(xp / 100);

  if (xp % 100 === 0) {
    message.channel.send(`🎉 <@${message.author.id}> leveled up to **${level}**!`);
  }

  // Anti-Spam
  let data = userMessages.get(message.author.id) || [];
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
      message.channel.send(`🚫 <@${message.author.id}> has been muted for spamming.`);
    } catch (err) {
      console.error("Mute Error:", err);
    }
  }

  // Commands
  if (message.content === "!voicetime") {
    const time = voiceTotalTime.get(message.author.id) || 0;
    message.reply(`⏱️ Total voice time: ${formatDuration(time)}`);
  }

  if (message.content === "!rank") {
    const xp = userXP.get(message.author.id) || 0;
    const level = Math.floor(xp / 100);
    message.reply(`📊 Level: **${level}** | XP: **${xp}**`);
  }
});

// Role Update Logs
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

client.login(process.env.TOKEN);
