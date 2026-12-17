import { ChannelType, Events, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type GuildMember, type PartialGuildMember } from 'discord.js';
import { guildContext } from '../../core/context.js';
import { COLORS, embed, fillTemplate, sendToChannel } from '../../core/discord.js';
import { defineEvent, defineModule, type BotContext, type CommandContext, type SlashCommand } from '../../core/types.js';
import { localize } from '../../i18n/index.js';

export function templateVars(member: GuildMember | PartialGuildMember) {
  return {
    user: `<@${member.id}>`,
    username: member.user?.username ?? member.id,
    server: member.guild.name,
    count: member.guild.memberCount,
  };
}

function welcomeEmbed(member: GuildMember | PartialGuildMember, ctx: CommandContext, kind: 'welcome' | 'goodbye') {
  const cfg = ctx.config.welcome;
  const template = kind === 'welcome' ? cfg.message : cfg.goodbyeMessage;
  return embed(kind === 'welcome' ? COLORS.success : COLORS.muted)
    .setTitle(ctx.t(kind === 'welcome' ? 'welcome.title' : 'welcome.goodbyeTitle'))
    .setDescription(fillTemplate(template, templateVars(member)))
    .setThumbnail(member.user?.displayAvatarURL() ?? null);
}

async function greet(ctx: BotContext, member: GuildMember) {
  if (!ctx.settings.isEnabled(member.guild.id, 'welcome')) return;
  const cctx = guildContext(ctx, member.guild);
  const cfg = cctx.config.welcome;
  await sendToChannel(member.guild, cfg.channelId, {
    content: `<@${member.id}>`,
    embeds: [welcomeEmbed(member, cctx, 'welcome')],
    allowedMentions: { users: [member.id] },
  });
  const roles = cfg.autoRoleIds.filter((id) => member.guild.roles.cache.get(id)?.editable);
  if (roles.length && !member.pending) await member.roles.add(roles, 'Auto-role').catch(() => undefined);
}

const onJoin = defineEvent({ name: Events.GuildMemberAdd, execute: (ctx, member) => greet(ctx, member) });

const onScreeningPassed = defineEvent({
  name: Events.GuildMemberUpdate,
  async execute(ctx, before, after) {
    if (!before.pending || after.pending || !ctx.settings.isEnabled(after.guild.id, 'welcome')) return;
    const roles = ctx.settings.get(after.guild.id).welcome.autoRoleIds.filter((id) => after.guild.roles.cache.get(id)?.editable);
    if (roles.length) await after.roles.add(roles, 'Auto-role').catch(() => undefined);
  },
});

const onLeave = defineEvent({
  name: Events.GuildMemberRemove,
  async execute(ctx, member) {
    if (!ctx.settings.isEnabled(member.guild.id, 'welcome')) return;
    const cctx = guildContext(ctx, member.guild);
    await sendToChannel(member.guild, cctx.config.welcome.goodbyeChannelId, {
      embeds: [welcomeEmbed(member, cctx, 'goodbye')],
      allowedMentions: { parse: [] },
    });
  },
});

const welcome: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('welcome'), 'cmd.welcome')
    .addSubcommand((s) =>
      localize(s.setName('setup'), 'cmd.welcome.setup')
        .addChannelOption((o) => localize(o.setName('channel'), 'opt.channel').setRequired(true).addChannelTypes(ChannelType.GuildText))
        .addStringOption((o) => localize(o.setName('message'), 'opt.welcomeMessage').setMaxLength(1500)),
    )
    .addSubcommand((s) =>
      localize(s.setName('goodbye'), 'cmd.welcome.goodbye')
        .addChannelOption((o) => localize(o.setName('channel'), 'opt.channel').setRequired(true).addChannelTypes(ChannelType.GuildText))
        .addStringOption((o) => localize(o.setName('message'), 'opt.welcomeMessage').setMaxLength(1500)),
    )
    .addSubcommand((s) =>
      localize(s.setName('autorole'), 'cmd.welcome.autorole').addRoleOption((o) => localize(o.setName('role'), 'opt.role').setRequired(true)),
    )
    .addSubcommand((s) => localize(s.setName('test'), 'cmd.welcome.test')),
  userPermissions: [PermissionFlagsBits.ManageGuild],
  async execute(interaction, ctx) {
    const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
    const sub = interaction.options.getSubcommand();
    const cfg = ctx.config.welcome;
    if (sub === 'setup' || sub === 'goodbye') {
      const channel = interaction.options.getChannel('channel', true);
      const message = interaction.options.getString('message');
      ctx.settings.update(interaction.guildId, {
        welcome:
          sub === 'setup'
            ? { channelId: channel.id, ...(message ? { message } : {}) }
            : { goodbyeChannelId: channel.id, ...(message ? { goodbyeMessage: message } : {}) },
      });
      return reply(ctx.t('common.saved'));
    }
    if (sub === 'autorole') {
      const role = interaction.options.getRole('role', true);
      const has = cfg.autoRoleIds.includes(role.id);
      if (!has && cfg.autoRoleIds.length >= 5) return reply(ctx.t('welcome.autoroleLimit'));
      ctx.settings.update(interaction.guildId, {
        welcome: { autoRoleIds: has ? cfg.autoRoleIds.filter((id) => id !== role.id) : [...cfg.autoRoleIds, role.id] },
      });
      return reply(ctx.t(has ? 'welcome.autoroleRemoved' : 'welcome.autoroleAdded', { role: role.toString() }));
    }
    return interaction.reply({
      embeds: [welcomeEmbed(interaction.member, ctx, 'welcome'), welcomeEmbed(interaction.member, ctx, 'goodbye')],
      flags: MessageFlags.Ephemeral,
    });
  },
};

export default defineModule({
  name: 'welcome',
  commands: [welcome],
  events: [onJoin, onScreeningPassed, onLeave],
});
