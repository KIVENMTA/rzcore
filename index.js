const fs = require('fs');
const path = require('path');
const D = require('discord.js');

process.chdir(__dirname);
// find the token anywhere inside token.txt (or DISCORD_TOKEN)
const fromFile = fs.existsSync('token.txt') ? fs.readFileSync('token.txt', 'utf8') : null;
const PATTERN = /[\w-]{23,30}\.[\w-]{6}\.[\w-]{27,}/;
const match = (fromFile || '').match(PATTERN) || (process.env.DISCORD_TOKEN || '').match(PATTERN);
const TOKEN = match ? match[0] : '';

const RULES_CHANNEL_ID = '1586423536615161879';
const SERVER_LINK = 'https://rzcore.xyz.ci/';
const STAFF_ROLE_NAME = 'RZcore Staff';
const PREFIX = 'rzcore';
const TYPES = {
  bug: { label: 'Bug report', ar: 'الابلاغ عن مشكلة', emoji: '🛠️', category: 'Bug Tickets' },
  partner: { label: 'Partner', ar: 'الشراكة', emoji: '🤝', category: 'Partner Tickets' },
  prime: { label: 'Prime Subscription', ar: 'اشتراك البرايم', emoji: '💎', category: 'Prime Tickets' },
};
const ALLOW = [
  D.PermissionFlagsBits.ViewChannel, D.PermissionFlagsBits.SendMessages,
  D.PermissionFlagsBits.ReadMessageHistory, D.PermissionFlagsBits.AttachFiles,
];
const V2 = D.MessageFlags.IsComponentsV2;
const HIDDEN = D.MessageFlags.Ephemeral;
let logo = { name: '🎫' };
let logoText = '🎫';

const load = () => fs.existsSync('data.json')
  ? JSON.parse(fs.readFileSync('data.json', 'utf8')) : { counter: 0, tickets: {} };
const save = (data) => {
  fs.writeFileSync('data.json.tmp', JSON.stringify(data));
  fs.renameSync('data.json.tmp', 'data.json');
};

// one ticket creation at a time
let queue = Promise.resolve();
const locked = (fn) => {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
};

// images: in assets/ or next to index.js
const asset = (name) => (fs.existsSync(path.join('assets', name)) ? path.join('assets', name) : name);
const file = (name) => new D.AttachmentBuilder(asset(name), { name });
const text = (t) => new D.TextDisplayBuilder().setContent(t);
const sep = () => new D.SeparatorBuilder();
const gallery = (name) => new D.MediaGalleryBuilder().addItems(
  new D.MediaGalleryItemBuilder().setURL(`attachment://${name}`));
const button = (id, label, emoji) => new D.ButtonBuilder()
  .setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(D.ButtonStyle.Secondary);
const row = (...c) => new D.ActionRowBuilder().addComponents(...c);

function panel(guildId) {
  const select = new D.StringSelectMenuBuilder()
    .setCustomId('rz:type').setPlaceholder('Select from the options')
    .addOptions(
      ...Object.entries(TYPES).map(([value, t]) => ({ label: `${t.label} | ${t.ar}`, value, emoji: t.emoji })),
      { label: 'Refresh', value: 'refresh', emoji: '🔄' },
    );
  return new D.ContainerBuilder()
    .addTextDisplayComponents(text(`## ${logoText} | RZcore Ticket`))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(
      text('**Welcome!** 👋\n> Please select the type of ticket you want to open from the menu below.\n> Make sure to choose the correct category so our team can help you faster.'),
      text('⚠️ **Before opening a ticket, please make sure to read the ticket rules**\nby clicking the button 🎫 **Ticket Rules** before you continue.'))
    .addSeparatorComponents(sep())
    .addMediaGalleryComponents(gallery('panel.png'))
    .addSeparatorComponents(sep())
    .addActionRowComponents(
      row(select),
      row(
        new D.ButtonBuilder().setStyle(D.ButtonStyle.Link).setURL(SERVER_LINK).setEmoji(logo),
        new D.ButtonBuilder().setStyle(D.ButtonStyle.Link).setLabel('Ticket Rules').setEmoji('🎫')
          .setURL(`https://discord.com/channels/${guildId}/${RULES_CHANNEL_ID}`),
      ));
}

function ticketCard(ticket, roleId) {
  const t = TYPES[ticket.kind];
  const rows = [
    ['👤 Member', `<@${ticket.owner}>`],
    ['🛠️ Ticket Admins', `<@&${roleId}>`],
    ['🎫 Ticket Number', `**${PREFIX}・${ticket.number}**`],
    ['🔳 Ticket Section', `**${t.label.toLowerCase()} | ${t.ar}**`],
  ];
  if (ticket.claimed) rows.push(['✅ Claimed by', `<@${ticket.claimed}>`]);
  const card = new D.ContainerBuilder().addTextDisplayComponents(text('## New Ticket!'));
  for (const [title, value] of rows) {
    card.addSeparatorComponents(sep()).addTextDisplayComponents(text(`- ${title}\n${value}`));
  }
  return card
    .addSeparatorComponents(sep())
    .addMediaGalleryComponents(gallery(`${ticket.kind}.png`))
    .addActionRowComponents(row(
      button('rz:options', 'Options', '🔳'),
      button('rz:claim', ticket.claimed ? 'Claimed' : 'Claim', '✅').setDisabled(Boolean(ticket.claimed)),
      button('rz:close', 'Close', '🔒'),
    ));
}

async function staffRole(guild) {
  const roles = await guild.roles.fetch();
  return roles.find((r) => r.name === STAFF_ROLE_NAME)
    || guild.roles.create({ name: STAFF_ROLE_NAME, mentionable: true });
}

const isStaff = (member) => member.permissions.has(D.PermissionFlagsBits.Administrator)
  || member.roles.cache.some((r) => r.name === STAFF_ROLE_NAME);

const openTicket = (guild, user, kind) => locked(async () => {
  const data = load();
  const channels = await guild.channels.fetch();
  for (const [id, t] of Object.entries(data.tickets)) {
    if (t.owner === user.id && t.guild === guild.id) {
      if (channels.has(id)) return { channel: channels.get(id), isNew: false };
      delete data.tickets[id];
    }
  }
  const role = await staffRole(guild);
  const hidden = [
    { id: guild.id, deny: [D.PermissionFlagsBits.ViewChannel] },
    { id: role.id, allow: ALLOW },
    { id: guild.client.user.id, allow: ALLOW },
  ];
  const name = TYPES[kind].category;
  const category = channels.find((c) => c && c.type === D.ChannelType.GuildCategory && c.name === name)
    || await guild.channels.create({ name, type: D.ChannelType.GuildCategory, permissionOverwrites: hidden });
  const number = data.counter + 1;
  const channel = await guild.channels.create({
    name: `${PREFIX}・${number}`,
    type: D.ChannelType.GuildText,
    parent: category.id,
    permissionOverwrites: [...hidden, { id: user.id, allow: ALLOW }],
  });
  const ticket = { guild: guild.id, owner: user.id, kind, number, claimed: null };
  data.counter = number;
  data.tickets[channel.id] = ticket;
  save(data);
  await channel.send({
    components: [ticketCard(ticket, role.id)],
    files: [file(`${kind}.png`)],
    flags: V2,
    allowedMentions: { users: [user.id], roles: [role.id] },
  });
  return { channel, isNew: true };
});

async function handle(i) {
  if (i.isChatInputCommand() && i.commandName === 'panel') {
    await i.deferReply({ flags: HIDDEN });
    await staffRole(i.guild);
    await i.channel.send({ files: [file('header.png')] });
    await i.channel.send({ components: [panel(i.guildId)], files: [file('panel.png')], flags: V2 });
    await i.channel.send({ files: [file('footer.png')] });
    return i.editReply('Done ✅');
  }
  if (!i.customId || !i.inGuild()) return;

  if (i.customId === 'rz:type') {
    const kind = i.values[0];
    if (kind === 'refresh') return i.update({ components: [panel(i.guildId)] });
    await i.deferReply({ flags: HIDDEN });
    const { channel, isNew } = await openTicket(i.guild, i.user, kind);
    return i.editReply(`${isNew ? 'Your ticket' : 'You already have a ticket'}: ${channel}`);
  }

  const reply = (content, components = []) => i.reply({ content, components, flags: HIDDEN });
  const ticket = load().tickets[i.channelId];
  if (!ticket) return reply('Unknown ticket.');
  const staff = isStaff(i.member);

  if (i.customId === 'rz:claim') {
    if (!staff) return reply('Staff only.');
    const data = load();
    const current = data.tickets[i.channelId];
    if (current.claimed) return reply('Already claimed.');
    current.claimed = i.user.id;
    save(data);
    const role = await staffRole(i.guild);
    return i.update({ components: [ticketCard(current, role.id)], allowedMentions: { parse: [] } });
  }
  if (i.customId === 'rz:close' || i.customId === 'rz:confirm') {
    if (!staff && ticket.owner !== i.user.id) return reply("You can't close this.");
    if (i.customId === 'rz:close') {
      return reply('Close this ticket?', [row(
        new D.ButtonBuilder().setCustomId('rz:confirm').setLabel('Confirm close').setStyle(D.ButtonStyle.Danger))]);
    }
    await i.reply('Closing...');
    await i.channel.delete(`Closed by ${i.user.tag}`);
    const data = load();
    delete data.tickets[i.channelId];
    return save(data);
  }
  if (!staff) return reply('Staff only.');
  if (i.customId === 'rz:options') {
    const pick = (id, label) => row(new D.UserSelectMenuBuilder().setCustomId(id).setPlaceholder(label));
    return reply('Options:', [pick('rz:add', 'Add a member'), pick('rz:remove', 'Remove a member')]);
  }
  if (i.customId === 'rz:add' || i.customId === 'rz:remove') {
    const id = i.values[0];
    if (id === ticket.owner || id === i.client.user.id || !i.members.has(id)) return reply('Not possible for this user.');
    await i.deferReply({ flags: HIDDEN });
    if (i.customId === 'rz:add') {
      await i.channel.permissionOverwrites.edit(id,
        { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true },
        { type: D.OverwriteType.Member });
    } else {
      await i.channel.permissionOverwrites.delete(id);
    }
    return i.editReply(`${i.customId === 'rz:add' ? 'Added' : 'Removed'} <@${id}>`);
  }
}

const client = new D.Client({ intents: [D.GatewayIntentBits.Guilds] });

client.once('clientReady', async () => {
  const app = client.application;
  let emoji = (await app.emojis.fetch()).find((e) => e.name === 'rzcore');
  if (!emoji) emoji = await app.emojis.create({ name: 'rzcore', attachment: asset('emoji.png') });
  logo = { id: emoji.id, name: emoji.name };
  logoText = emoji.toString();
  await app.commands.set([new D.SlashCommandBuilder()
    .setName('panel').setDescription('Send the ticket panel')
    .setDefaultMemberPermissions(D.PermissionFlagsBits.Administrator)
    .setContexts(D.InteractionContextType.Guild)
    .toJSON()]);
  console.log(`Online: ${client.user.tag}`);
});

client.on('interactionCreate', async (i) => {
  try {
    await handle(i);
  } catch (error) {
    console.error(error);
    const content = 'Error: check the bot permissions and the console.';
    if (i.deferred) await i.editReply(content).catch(() => {});
    else if (!i.replied) await i.reply({ content, flags: HIDDEN }).catch(() => {});
  }
});

if (require.main === module) {
  // never print the token itself
  if (!TOKEN) {
    console.error(fromFile === null
      ? 'token.txt NOT FOUND next to index.js'
      : `NO BOT TOKEN in token.txt (${fromFile.length} characters, ${fromFile.split('.').length} parts)`);
    process.exit(1);
  }
  console.log('Token found, connecting...');
  client.login(TOKEN).catch((error) => {
    console.error(error.code === 'TokenInvalid'
      ? 'TOKEN INVALID: Developer Portal > Bot > Reset Token, then paste it in token.txt'
      : error);
    process.exit(1);
  });
}
module.exports = { panel, ticketCard, openTicket };

// Render web services need an open port
if (require.main === module && process.env.PORT) {
  require('http').createServer((req, res) => res.end('RZcore bot online'))
    .listen(process.env.PORT, '0.0.0.0');
}
