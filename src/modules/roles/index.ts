import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Role,
} from 'discord.js';
import { COLORS, embed } from '../../core/discord.js';
import { defineModule, type ComponentHandler, type SlashCommand } from '../../core/types.js';
import type { Db } from '../../db/database.js';
import { repo } from '../../db/repository.js';
import { localize, type MessageKey } from '../../i18n/index.js';
import { checkSelfAssignableRole } from './safety.js';

const ROLE_SLOTS = 5;

class RoleButtonRepository {
  constructor(private readonly db: Db) {}

  register(guildId: string, messageId: string, roleIds: string[]): void {
    const insert = this.db.prepare('INSERT OR IGNORE INTO role_buttons (guild_id, message_id, role_id) VALUES (?, ?, ?)');
    this.db.transaction(() => roleIds.forEach((roleId) => insert.run(guildId, messageId, roleId)))();
  }

  isRegistered(messageId: string, roleId: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM role_buttons WHERE message_id = ? AND role_id = ?').get(messageId, roleId));
  }
}

const panel: SlashCommand = {
  data: (() => {
    const builder = localize(new SlashCommandBuilder().setName('roles'), 'cmd.roles').addSubcommand((s) => {
      localize(s.setName('panel'), 'cmd.roles.panel')
        .addStringOption((o) => localize(o.setName('title'), 'opt.title').setRequired(true).setMaxLength(100))
        .addRoleOption((o) => localize(o.setName('role1'), 'opt.role').setRequired(true));
      for (let i = 2; i <= ROLE_SLOTS; i++) s.addRoleOption((o) => localize(o.setName(`role${i}`), 'opt.role'));
      return s
        .addStringOption((o) => localize(o.setName('description'), 'opt.description').setMaxLength(1000))
        .addChannelOption((o) => localize(o.setName('channel'), 'opt.channel').addChannelTypes(ChannelType.GuildText));
    });
    return builder;
  })(),
  userPermissions: [PermissionFlagsBits.ManageRoles],
  botPermissions: [PermissionFlagsBits.ManageRoles],
  async execute(interaction, ctx) {
    const roles: Role[] = [];
    for (let i = 1; i <= ROLE_SLOTS; i++) {
      const role = interaction.options.getRole(`role${i}`);
      if (role && !roles.some((r) => r.id === role.id)) roles.push(role);
    }
    const botTop = interaction.guild.members.me?.roles.highest.position ?? 0;
    for (const role of roles) {
      const check = checkSelfAssignableRole(role, interaction.guildId, botTop);
      if (check !== 'ok') {
        await interaction.reply({
          content: ctx.t(`roles.check.${check}` as MessageKey, { role: role.toString() }),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
    }
    const target = interaction.options.getChannel('channel') ?? interaction.channel;
    if (!target || target.type !== ChannelType.GuildText) {
      await interaction.reply({ content: ctx.t('common.invalidChannel'), flags: MessageFlags.Ephemeral });
      return;
    }
    const message = await target.send({
      embeds: [
        embed(COLORS.primary)
          .setTitle(interaction.options.getString('title', true))
          .setDescription(
            interaction.options.getString('description') ?? roles.map((r) => `• ${r.toString()}`).join('\n'),
          ),
      ],
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          roles.map((role) =>
            new ButtonBuilder().setCustomId(`roles:toggle:${role.id}`).setLabel(role.name.slice(0, 80)).setStyle(ButtonStyle.Secondary),
          ),
        ),
      ],
      allowedMentions: { parse: [] },
    });
    repo(ctx.db, RoleButtonRepository).register(interaction.guildId, message.id, roles.map((r) => r.id));
    await interaction.reply({ content: ctx.t('roles.panelSent', { channel: target.toString() }), flags: MessageFlags.Ephemeral });
  },
};

const toggle: ComponentHandler = {
  id: 'roles:toggle',
  cooldown: 2,
  async execute(interaction, ctx, [roleId]) {
    if (!interaction.isButton() || !roleId) return;
    const reply = (key: MessageKey, role?: string) =>
      interaction.reply({ content: ctx.t(key, { role: role ?? '' }), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    if (!repo(ctx.db, RoleButtonRepository).isRegistered(interaction.message.id, roleId)) return reply('roles.unknown');
    const role = interaction.guild.roles.cache.get(roleId);
    const botTop = interaction.guild.members.me?.roles.highest.position ?? 0;
    if (!role || checkSelfAssignableRole(role, interaction.guildId, botTop) !== 'ok') return reply('roles.unavailable');
    if (interaction.member.roles.cache.has(roleId)) {
      await interaction.member.roles.remove(role, 'Self-role panel');
      return reply('roles.removed', role.toString());
    }
    await interaction.member.roles.add(role, 'Self-role panel');
    return reply('roles.added', role.toString());
  },
};

export default defineModule({
  name: 'roles',
  commands: [panel],
  components: [toggle],
});
