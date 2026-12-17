import {
  ChannelType,
  Events,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type EmbedBuilder,
  type Guild,
} from 'discord.js';
import { guildContext } from '../../core/context.js';
import { COLORS, embed, sendToChannel, truncate } from '../../core/discord.js';
import { defineEvent, defineModule, type BotContext, type SlashCommand } from '../../core/types.js';
import { localize } from '../../i18n/index.js';

async function log(ctx: BotContext, guild: Guild, build: (c: ReturnType<typeof guildContext>) => EmbedBuilder, channelId?: string) {
  if (!ctx.settings.isEnabled(guild.id, 'logging')) return;
  const cctx = guildContext(ctx, guild);
  const cfg = cctx.config.logging;
  if (!cfg.channelId || (channelId && (cfg.ignoredChannelIds.includes(channelId) || channelId === cfg.channelId))) return;
  await sendToChannel(guild, cfg.channelId, { embeds: [build(cctx)], allowedMentions: { parse: [] } });
}

const quote = (text: string | null | undefined) => (text ? truncate(text, 1000) : '*—*');

const onJoin = defineEvent({
  name: Events.GuildMemberAdd,
  execute: (ctx, member) =>
    log(ctx, member.guild, ({ t }) =>
      embed(COLORS.success)
        .setAuthor({ name: t('logging.memberJoined'), iconURL: member.user.displayAvatarURL() })
        .setDescription(`${member} \`${member.user.tag}\``)
        .addFields({ name: t('logging.accountCreated'), value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>` })
        .setFooter({ text: `ID: ${member.id}` }),
    ),
});

const onLeave = defineEvent({
  name: Events.GuildMemberRemove,
  execute: (ctx, member) =>
    log(ctx, member.guild, ({ t }) =>
      embed(COLORS.danger)
        .setAuthor({ name: t('logging.memberLeft'), iconURL: member.user?.displayAvatarURL() })
        .setDescription(`<@${member.id}> \`${member.user?.tag ?? member.id}\``)
        .addFields({
          name: t('logging.roles'),
          value: truncate(member.roles?.cache.filter((r) => r.id !== member.guild.id).map((r) => r.toString()).join(' ') || '—', 1000),
        })
        .setFooter({ text: `ID: ${member.id}` }),
    ),
});

const onEdit = defineEvent({
  name: Events.MessageUpdate,
  async execute(ctx, before, after) {
    if (!after.inGuild() || after.author.bot || before.content === after.content) return;
    await log(
      ctx,
      after.guild,
      ({ t }) =>
        embed(COLORS.warning)
          .setAuthor({ name: t('logging.messageEdited'), iconURL: after.author.displayAvatarURL() })
          .setDescription(`${after.author} • <#${after.channelId}> • [${t('logging.jump')}](${after.url})`)
          .addFields({ name: t('logging.before'), value: quote(before.partial ? null : before.content) }, { name: t('logging.after'), value: quote(after.content) })
          .setFooter({ text: `ID: ${after.author.id}` }),
      after.channelId,
    );
  },
});

const onDelete = defineEvent({
  name: Events.MessageDelete,
  async execute(ctx, message) {
    if (!message.guild || message.author?.bot) return;
    await log(
      ctx,
      message.guild,
      ({ t }) =>
        embed(COLORS.danger)
          .setAuthor({ name: t('logging.messageDeleted'), iconURL: message.author?.displayAvatarURL() })
          .setDescription(`${message.author ?? t('logging.unknownAuthor')} • <#${message.channelId}>`)
          .addFields(
            { name: t('logging.content'), value: quote(message.partial ? t('logging.notCached') : message.content) },
            ...(message.attachments?.size
              ? [{ name: t('logging.attachments'), value: truncate(message.attachments.map((a) => a.name).join(', '), 1000) }]
              : []),
          )
          .setFooter({ text: `ID: ${message.author?.id ?? message.id}` }),
      message.channelId,
    );
  },
});

const logging: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('logging'), 'cmd.logging')
    .addSubcommand((s) =>
      localize(s.setName('channel'), 'cmd.logging.channel').addChannelOption((o) =>
        localize(o.setName('channel'), 'opt.channel').setRequired(true).addChannelTypes(ChannelType.GuildText),
      ),
    )
    .addSubcommand((s) =>
      localize(s.setName('modlog'), 'cmd.logging.modlog').addChannelOption((o) =>
        localize(o.setName('channel'), 'opt.channel').setRequired(true).addChannelTypes(ChannelType.GuildText),
      ),
    )
    .addSubcommand((s) =>
      localize(s.setName('ignore'), 'cmd.logging.ignore').addChannelOption((o) =>
        localize(o.setName('channel'), 'opt.channel').setRequired(true).addChannelTypes(ChannelType.GuildText),
      ),
    ),
  userPermissions: [PermissionFlagsBits.ManageGuild],
  async execute(interaction, ctx) {
    const channel = interaction.options.getChannel('channel', true);
    const sub = interaction.options.getSubcommand();
    const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
    if (sub === 'channel') {
      ctx.settings.update(interaction.guildId, { logging: { channelId: channel.id } });
      return reply(ctx.t('common.saved'));
    }
    if (sub === 'modlog') {
      ctx.settings.update(interaction.guildId, { moderation: { modLogChannelId: channel.id } });
      return reply(ctx.t('common.saved'));
    }
    const ignored = ctx.config.logging.ignoredChannelIds;
    const has = ignored.includes(channel.id);
    ctx.settings.update(interaction.guildId, {
      logging: { ignoredChannelIds: has ? ignored.filter((id) => id !== channel.id) : [...ignored, channel.id] },
    });
    return reply(ctx.t(has ? 'logging.unignored' : 'logging.ignored', { channel: `<#${channel.id}>` }));
  },
};

export default defineModule({
  name: 'logging',
  commands: [logging],
  events: [onJoin, onLeave, onEdit, onDelete],
});
