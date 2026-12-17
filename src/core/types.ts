import type {
  AutocompleteInteraction,
  ButtonInteraction,
  ChatInputCommandInteraction,
  Client,
  ClientEvents,
  ModalSubmitInteraction,
  PermissionResolvable,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
  StringSelectMenuInteraction,
} from 'discord.js';
import type { Env } from '../config/env.js';
import type { GuildConfig, ModuleName } from '../config/guild.js';
import type { Db } from '../db/database.js';
import type { GuildSettingsService } from '../db/guildSettings.js';
import type { Locale, Translator } from '../i18n/index.js';
import type { CooldownManager } from './cooldowns.js';
import type { Registry } from './loader.js';
import type { Logger } from './logger.js';

export interface BotContext {
  client: Client;
  db: Db;
  env: Env;
  logger: Logger;
  settings: GuildSettingsService;
  cooldowns: CooldownManager;
  registry: Registry;
}

export interface CommandContext extends BotContext {
  config: GuildConfig;
  locale: Locale;
  t: Translator;
}

export interface SlashCommand {
  data: { name: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
  cooldown?: number;
  userPermissions?: PermissionResolvable[];
  botPermissions?: PermissionResolvable[];
  ownerOnly?: boolean;
  execute(interaction: ChatInputCommandInteraction<'cached'>, ctx: CommandContext): Promise<unknown>;
  autocomplete?(interaction: AutocompleteInteraction<'cached'>, ctx: CommandContext): Promise<unknown>;
}

export type ComponentInteraction =
  | ButtonInteraction<'cached'>
  | StringSelectMenuInteraction<'cached'>
  | ModalSubmitInteraction<'cached'>;

export interface ComponentHandler {
  id: string;
  cooldown?: number;
  execute(interaction: ComponentInteraction, ctx: CommandContext, args: string[]): Promise<unknown>;
}

export interface BotEvent<K extends keyof ClientEvents> {
  name: K;
  once?: boolean;
  execute(ctx: BotContext, ...args: ClientEvents[K]): unknown;
}

export type AnyBotEvent = { [K in keyof ClientEvents]: BotEvent<K> }[keyof ClientEvents];

export type ModuleId = ModuleName | 'core' | (string & {});

export interface BotModule {
  name: ModuleId;
  commands?: SlashCommand[];
  components?: ComponentHandler[];
  events?: AnyBotEvent[];
  start?(ctx: BotContext): void | Promise<void>;
  stop?(): void | Promise<void>;
}

export function defineModule(module: BotModule): BotModule {
  return module;
}

export function defineEvent<K extends keyof ClientEvents>(event: BotEvent<K>): AnyBotEvent {
  return event as unknown as AnyBotEvent;
}

export function customId(...parts: Array<string | number>): string {
  return parts.join(':');
}
