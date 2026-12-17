import { isModuleEnabled } from '../config/guild.js';
import { MessageFlags, type Interaction, type InteractionReplyOptions, type RepliableInteraction } from 'discord.js';
import { formatDuration } from './duration.js';
import { commandContext } from './context.js';
import { resolveComponent, type Registry } from './loader.js';
import { formatPermission, missingPermissions } from './permissions.js';
import type { BotContext, CommandContext, ComponentInteraction, ModuleId } from './types.js';

export async function safeReply(interaction: RepliableInteraction, options: InteractionReplyOptions): Promise<void> {
  try {
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(options);
    } else {
      await interaction.reply(options);
    }
  } catch {
    // Interaction tokens expire after 15 minutes; nothing useful left to do.
  }
}

function ephemeral(content: string): InteractionReplyOptions {
  return { content, flags: MessageFlags.Ephemeral };
}

function moduleEnabled(cctx: CommandContext, module: ModuleId): boolean {
  return isModuleEnabled(cctx.config, module);
}

export function createInteractionHandler(registry: Registry, ctx: BotContext) {
  const isOwner = (userId: string) => ctx.env.OWNER_IDS.includes(userId);

  return async function handleInteraction(interaction: Interaction): Promise<void> {
    if (interaction.isAutocomplete()) {
      if (!interaction.inCachedGuild()) return;
      const command = registry.commands.get(interaction.commandName);
      if (!command?.autocomplete) return;
      const cctx = commandContext(ctx, interaction.guildId, interaction.locale);
      if (!moduleEnabled(cctx, command.module)) return interaction.respond([]).catch(() => undefined);
      try {
        await command.autocomplete(interaction, cctx);
      } catch (error) {
        ctx.logger.warn({ err: error, command: interaction.commandName }, 'Autocomplete failed');
      }
      return;
    }

    if (!interaction.isRepliable()) return;

    if (!interaction.inCachedGuild()) {
      await safeReply(interaction, ephemeral('This bot only works inside servers.'));
      return;
    }

    const cctx = commandContext(ctx, interaction.guildId, interaction.locale);
    const { t } = cctx;

    if (interaction.isChatInputCommand()) {
      const command = registry.commands.get(interaction.commandName);
      if (!command) {
        ctx.logger.warn({ command: interaction.commandName }, 'Received unknown command');
        return;
      }
      if (!moduleEnabled(cctx, command.module)) {
        await safeReply(interaction, ephemeral(t('core.moduleDisabled', { module: command.module })));
        return;
      }
      if (command.ownerOnly && !isOwner(interaction.user.id)) {
        await safeReply(interaction, ephemeral(t('core.ownerOnly')));
        return;
      }
      const missingUser = missingPermissions(interaction.memberPermissions, command.userPermissions ?? []);
      if (missingUser.length) {
        await safeReply(
          interaction,
          ephemeral(t('core.missingUserPermissions', { permissions: missingUser.map(formatPermission).join(', ') })),
        );
        return;
      }
      const missingBot = missingPermissions(interaction.appPermissions, command.botPermissions ?? []);
      if (missingBot.length) {
        await safeReply(
          interaction,
          ephemeral(t('core.missingBotPermissions', { permissions: missingBot.map(formatPermission).join(', ') })),
        );
        return;
      }
      if (!isOwner(interaction.user.id)) {
        const remaining = ctx.cooldowns.consume(`cmd:${command.data.name}`, interaction.user.id, command.cooldown ?? 3);
        if (remaining > 0) {
          await safeReply(interaction, ephemeral(t('core.cooldown', { time: formatDuration(remaining) })));
          return;
        }
      }
      try {
        await command.execute(interaction, cctx);
      } catch (error) {
        ctx.logger.error(
          { err: error, command: command.data.name, guildId: interaction.guildId, userId: interaction.user.id },
          'Command failed',
        );
        await safeReply(interaction, ephemeral(t('core.error')));
      }
      return;
    }

    if (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) {
      const resolved = resolveComponent(registry, interaction.customId);
      if (!resolved) return;
      const { handler, args } = resolved;
      if (!moduleEnabled(cctx, handler.module)) {
        await safeReply(interaction, ephemeral(t('core.moduleDisabled', { module: handler.module })));
        return;
      }
      if (handler.cooldown) {
        const remaining = ctx.cooldowns.consume(`cmp:${handler.id}`, interaction.user.id, handler.cooldown);
        if (remaining > 0) {
          await safeReply(interaction, ephemeral(t('core.cooldown', { time: formatDuration(remaining) })));
          return;
        }
      }
      try {
        await handler.execute(interaction as ComponentInteraction, cctx, args);
      } catch (error) {
        ctx.logger.error({ err: error, customId: interaction.customId }, 'Component handler failed');
        await safeReply(interaction, ephemeral(t('core.error')));
      }
    }
  };
}
