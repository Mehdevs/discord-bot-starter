import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  OverwriteType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type GuildMember,
  type GuildTextBasedChannel,
  type Message,
  type OverwriteResolvable,
} from 'discord.js';
import { COLORS, embed, sendToChannel } from '../../core/discord.js';
import { defineModule, type CommandContext, type ComponentHandler, type SlashCommand } from '../../core/types.js';
import { repo } from '../../db/repository.js';
import { localize } from '../../i18n/index.js';
import { canTransition, TicketRepository, type Ticket, type TicketAction } from './state.js';
import { renderTranscript, type TranscriptMessage } from './transcript.js';

const MEMBER_ALLOW = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AttachFiles,
];

function isStaff(member: GuildMember, ctx: CommandContext): boolean {
  return (
    member.permissions.has(PermissionFlagsBits.ManageChannels) ||
    ctx.config.tickets.staffRoleIds.some((id) => member.roles.cache.has(id))
  );
}

function controls(ticket: Ticket, ctx: CommandContext) {
  const row = new ActionRowBuilder<ButtonBuilder>();
  if (ticket.status === 'closed') {
    row.addComponents(
      new ButtonBuilder().setCustomId(`tickets:act:reopen`).setLabel(ctx.t('tickets.reopen')).setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`tickets:act:delete`).setLabel(ctx.t('tickets.delete')).setStyle(ButtonStyle.Danger),
    );
  } else {
    row.addComponents(
      new ButtonBuilder().setCustomId(`tickets:act:close`).setLabel(ctx.t('tickets.close')).setStyle(ButtonStyle.Danger).setEmoji('🔒'),
      ticket.status === 'claimed'
        ? new ButtonBuilder().setCustomId(`tickets:act:unclaim`).setLabel(ctx.t('tickets.unclaim')).setStyle(ButtonStyle.Secondary)
        : new ButtonBuilder().setCustomId(`tickets:act:claim`).setLabel(ctx.t('tickets.claim')).setStyle(ButtonStyle.Primary),
    );
  }
  return [row];
}

async function collectMessages(channel: GuildTextBasedChannel, max = 1000): Promise<TranscriptMessage[]> {
  const collected: Message[] = [];
  let before: string | undefined;
  while (collected.length < max) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!batch.size) break;
    collected.push(...batch.values());
    before = batch.last()?.id;
    if (batch.size < 100) break;
  }
  return collected.map((m) => ({
    authorTag: m.author.tag,
    authorId: m.author.id,
    content: m.content,
    createdAt: m.createdTimestamp,
    attachments: [...m.attachments.values()].map((a) => a.url),
    embedCount: m.embeds.length,
  }));
}

async function performAction(
  interaction: Parameters<ComponentHandler['execute']>[0] | Parameters<SlashCommand['execute']>[0],
  ctx: CommandContext,
  action: TicketAction,
  reason?: string | null,
) {
  const tickets = repo(ctx.db, TicketRepository);
  const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  const ticket = interaction.channelId ? tickets.getByChannel(interaction.channelId) : null;
  if (!ticket) return reply(ctx.t('tickets.notTicket'));
  const staff = isStaff(interaction.member, ctx);
  const isOwner = ticket.ownerId === interaction.user.id;
  if (!(staff || (isOwner && action === 'close'))) return reply(ctx.t('tickets.staffOnly'));
  if (!canTransition(ticket.status, action)) return reply(ctx.t('tickets.invalidAction', { action, status: ticket.status }));

  const channel = interaction.channel;
  if (!channel || channel.type !== ChannelType.GuildText) return reply(ctx.t('tickets.notTicket'));

  if (action === 'delete') {
    await interaction.reply(ctx.t('tickets.deleting'));
    const owner = await interaction.client.users.fetch(ticket.ownerId).catch(() => null);
    const transcript = renderTranscript(
      {
        ticketId: ticket.id,
        guildName: interaction.guild.name,
        channelName: channel.name,
        ownerTag: owner?.tag ?? ticket.ownerId,
        subject: ticket.subject,
        closedBy: interaction.user.tag,
        generatedAt: Date.now(),
      },
      await collectMessages(channel),
    );
    const file = new AttachmentBuilder(Buffer.from(transcript, 'utf8'), { name: `ticket-${ticket.id}.txt` });
    await sendToChannel(interaction.guild, ctx.config.tickets.transcriptChannelId, {
      embeds: [
        embed(COLORS.muted)
          .setTitle(ctx.t('tickets.transcriptTitle', { id: ticket.id }))
          .addFields(
            { name: ctx.t('tickets.owner'), value: `<@${ticket.ownerId}>`, inline: true },
            { name: ctx.t('tickets.closedBy'), value: interaction.user.toString(), inline: true },
          ),
      ],
      files: [file],
    });
    tickets.apply(ticket, 'delete', interaction.user.id);
    setTimeout(() => void channel.delete(`Ticket #${ticket.id} deleted`).catch(() => undefined), 5_000).unref();
    return;
  }

  const updated = tickets.apply(ticket, action, interaction.user.id);
  if (action === 'close' || action === 'reopen') {
    await channel.permissionOverwrites
      .edit(ticket.ownerId, { SendMessages: action === 'reopen' }, { type: OverwriteType.Member })
      .catch(() => undefined);
  }
  const text = ctx.t(`tickets.done.${action}`, { user: interaction.user.toString(), reason: reason ?? '-' });
  await interaction.reply({ content: text, components: controls(updated, ctx), allowedMentions: { parse: [] } });
}

const openButton: ComponentHandler = {
  id: 'tickets:open',
  cooldown: 5,
  async execute(interaction, ctx) {
    if (!interaction.isButton()) return;
    const modal = new ModalBuilder()
      .setCustomId('tickets:create')
      .setTitle(ctx.t('tickets.modalTitle'))
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('subject')
            .setLabel(ctx.t('tickets.subjectLabel'))
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(500)
            .setRequired(true),
        ),
      );
    await interaction.showModal(modal);
  },
};

const createModal: ComponentHandler = {
  id: 'tickets:create',
  async execute(interaction, ctx) {
    if (!interaction.isModalSubmit()) return;
    const tickets = repo(ctx.db, TicketRepository);
    const { guild, user } = interaction;
    const cfg = ctx.config.tickets;
    const subject = interaction.fields.getTextInputValue('subject');
    const ticket = tickets.openIfAllowed(guild.id, user.id, subject, cfg.maxOpenPerUser);
    if (!ticket) {
      await interaction.reply({ content: ctx.t('tickets.limit', { max: cfg.maxOpenPerUser }), flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const overwrites: OverwriteResolvable[] = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: user.id, allow: MEMBER_ALLOW, type: OverwriteType.Member },
      {
        id: interaction.client.user.id,
        allow: [...MEMBER_ALLOW, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles],
        type: OverwriteType.Member,
      },
      ...cfg.staffRoleIds
        .filter((id) => guild.roles.cache.has(id))
        .map((id) => ({ id, allow: MEMBER_ALLOW, type: OverwriteType.Role })),
    ];
    const parent = cfg.categoryId && guild.channels.cache.get(cfg.categoryId)?.type === ChannelType.GuildCategory ? cfg.categoryId : null;

    try {
      const channel = await guild.channels.create({
        name: `ticket-${String(ticket.id).padStart(4, '0')}`,
        type: ChannelType.GuildText,
        parent,
        topic: `Ticket #${ticket.id} • ${user.tag} (${user.id})`,
        permissionOverwrites: overwrites,
      });
      tickets.attachChannel(ticket.id, channel.id);
      const staffPing = cfg.staffRoleIds.map((id) => `<@&${id}>`).join(' ');
      await channel.send({
        content: `${user} ${staffPing}`.trim(),
        embeds: [
          embed(COLORS.primary)
            .setTitle(ctx.t('tickets.welcomeTitle', { id: ticket.id }))
            .setDescription(ctx.t('tickets.welcomeBody'))
            .addFields({ name: ctx.t('tickets.subject'), value: subject }),
        ],
        components: controls(ticket, ctx),
        allowedMentions: { users: [user.id], roles: cfg.staffRoleIds },
      });
      await interaction.editReply(ctx.t('tickets.created', { channel: channel.toString() }));
    } catch (error) {
      tickets.remove(ticket.id);
      ctx.logger.error({ err: error, guildId: guild.id }, 'Failed to create ticket channel');
      await interaction.editReply(ctx.t('tickets.createFailed'));
    }
  },
};

const actionButton: ComponentHandler = {
  id: 'tickets:act',
  async execute(interaction, ctx, [action]) {
    await performAction(interaction, ctx, action as TicketAction);
  },
};

const ticket: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('ticket'), 'cmd.ticket')
    .addSubcommand((s) =>
      localize(s.setName('setup'), 'cmd.ticket.setup')
        .addChannelOption((o) => localize(o.setName('category'), 'opt.category').addChannelTypes(ChannelType.GuildCategory))
        .addRoleOption((o) => localize(o.setName('staff_role'), 'opt.staffRole'))
        .addChannelOption((o) => localize(o.setName('transcripts'), 'opt.transcripts').addChannelTypes(ChannelType.GuildText))
        .addIntegerOption((o) => localize(o.setName('max_open'), 'opt.maxOpen').setMinValue(1).setMaxValue(10)),
    )
    .addSubcommand((s) =>
      localize(s.setName('panel'), 'cmd.ticket.panel')
        .addChannelOption((o) => localize(o.setName('channel'), 'opt.channel').addChannelTypes(ChannelType.GuildText))
        .addStringOption((o) => localize(o.setName('title'), 'opt.title').setMaxLength(100))
        .addStringOption((o) => localize(o.setName('description'), 'opt.description').setMaxLength(1000)),
    )
    .addSubcommand((s) =>
      localize(s.setName('close'), 'cmd.ticket.close').addStringOption((o) => localize(o.setName('reason'), 'opt.reason').setMaxLength(300)),
    )
    .addSubcommand((s) =>
      localize(s.setName('add'), 'cmd.ticket.add').addUserOption((o) => localize(o.setName('user'), 'opt.user').setRequired(true)),
    )
    .addSubcommand((s) =>
      localize(s.setName('remove'), 'cmd.ticket.remove').addUserOption((o) => localize(o.setName('user'), 'opt.user').setRequired(true)),
    ),
  botPermissions: [PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles],
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

    if (sub === 'close') return performAction(interaction, ctx, 'close', interaction.options.getString('reason'));

    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild) && !isStaff(interaction.member, ctx)) {
      return reply(ctx.t('tickets.staffOnly'));
    }

    if (sub === 'setup') {
      if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) return reply(ctx.t('tickets.staffOnly'));
      const category = interaction.options.getChannel('category');
      const role = interaction.options.getRole('staff_role');
      const transcripts = interaction.options.getChannel('transcripts');
      const maxOpen = interaction.options.getInteger('max_open');
      ctx.settings.update(interaction.guildId, {
        tickets: {
          ...(category ? { categoryId: category.id } : {}),
          ...(role ? { staffRoleIds: [role.id] } : {}),
          ...(transcripts ? { transcriptChannelId: transcripts.id } : {}),
          ...(maxOpen ? { maxOpenPerUser: maxOpen } : {}),
        },
      });
      return reply(ctx.t('common.saved'));
    }

    if (sub === 'panel') {
      const target = interaction.options.getChannel('channel') ?? interaction.channel;
      if (!target || target.type !== ChannelType.GuildText) return reply(ctx.t('common.invalidChannel'));
      await target.send({
        embeds: [
          embed(COLORS.primary)
            .setTitle(interaction.options.getString('title') ?? ctx.t('tickets.panelTitle'))
            .setDescription(interaction.options.getString('description') ?? ctx.t('tickets.panelBody')),
        ],
        components: [
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId('tickets:open').setLabel(ctx.t('tickets.openButton')).setStyle(ButtonStyle.Primary).setEmoji('🎫'),
          ),
        ],
      });
      return reply(ctx.t('tickets.panelSent', { channel: target.toString() }));
    }

    const current = interaction.channelId ? repo(ctx.db, TicketRepository).getByChannel(interaction.channelId) : null;
    if (!current || interaction.channel?.type !== ChannelType.GuildText) return reply(ctx.t('tickets.notTicket'));
    const user = interaction.options.getUser('user', true);
    if (sub === 'add') {
      await interaction.channel.permissionOverwrites.edit(user.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
      return interaction.reply(ctx.t('tickets.userAdded', { user: user.toString() }));
    }
    await interaction.channel.permissionOverwrites.delete(user.id);
    return interaction.reply(ctx.t('tickets.userRemoved', { user: user.toString() }));
  },
};

export default defineModule({
  name: 'tickets',
  commands: [ticket],
  components: [openButton, createModal, actionButton],
});
