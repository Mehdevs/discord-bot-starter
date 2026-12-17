import type { Guild, GuildMember, User } from 'discord.js';
import { COLORS, embed, sendToChannel } from '../../core/discord.js';
import { formatDuration } from '../../core/duration.js';
import type { HierarchyMember } from '../../core/permissions.js';
import type { CommandContext } from '../../core/types.js';
import { repo } from '../../db/repository.js';
import { CaseRepository, type CaseAction, type ModCase } from './cases.js';

const ACTION_COLORS: Record<CaseAction, number> = {
  ban: COLORS.danger,
  unban: COLORS.success,
  kick: COLORS.warning,
  timeout: COLORS.warning,
  untimeout: COLORS.success,
  warn: COLORS.warning,
  automod: COLORS.muted,
};

export function toHierarchy(member: GuildMember): HierarchyMember {
  return { id: member.id, highestRolePosition: member.roles.highest.position, isOwner: member.guild.ownerId === member.id };
}

export function caseEmbed(modCase: ModCase, target: User, ctx: CommandContext) {
  const result = embed(ACTION_COLORS[modCase.action])
    .setAuthor({ name: `${ctx.t(`mod.action.${modCase.action}`)} • #${modCase.id}`, iconURL: target.displayAvatarURL() })
    .addFields(
      { name: ctx.t('mod.user'), value: `${target} (\`${target.id}\`)`, inline: true },
      { name: ctx.t('mod.moderator'), value: `<@${modCase.moderatorId}>`, inline: true },
      { name: ctx.t('mod.reason'), value: modCase.reason ?? ctx.t('mod.noReason') },
    );
  if (modCase.durationMs) result.addFields({ name: ctx.t('mod.duration'), value: formatDuration(modCase.durationMs), inline: true });
  return result;
}

export async function recordCase(
  guild: Guild,
  ctx: CommandContext,
  target: User,
  input: { moderatorId: string; action: CaseAction; reason: string | null; durationMs?: number | null },
): Promise<ModCase> {
  const modCase = repo(ctx.db, CaseRepository).create({
    guildId: guild.id,
    userId: target.id,
    moderatorId: input.moderatorId,
    action: input.action,
    reason: input.reason,
    durationMs: input.durationMs ?? null,
  });
  await sendToChannel(guild, ctx.config.moderation.modLogChannelId, { embeds: [caseEmbed(modCase, target, ctx)] });
  return modCase;
}

export async function notifyUser(target: User, guild: Guild, ctx: CommandContext, action: CaseAction, reason: string | null) {
  if (!ctx.config.moderation.dmOnAction) return;
  await target
    .send(ctx.t('mod.dm', { action: ctx.t(`mod.action.${action}`).toLowerCase(), guild: guild.name, reason: reason ?? ctx.t('mod.noReason') }))
    .catch(() => undefined);
}
