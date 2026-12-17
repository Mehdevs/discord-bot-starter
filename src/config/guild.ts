import { z } from 'zod';
import { LOCALES } from '../i18n/index.js';

export const MODULE_NAMES = [
  'moderation',
  'automod',
  'tickets',
  'roles',
  'welcome',
  'logging',
  'giveaways',
  'polls',
  'customCommands',
] as const;

export type ModuleName = (typeof MODULE_NAMES)[number];

export function isToggleableModule(name: string): name is ModuleName {
  return (MODULE_NAMES as readonly string[]).includes(name);
}

const snowflake = z.string().regex(/^\d{17,20}$/);
const channel = snowflake.nullable().default(null);

const modulesSchema = z.object(
  Object.fromEntries(MODULE_NAMES.map((name) => [name, z.boolean().default(true)])) as Record<
    ModuleName,
    z.ZodDefault<z.ZodBoolean>
  >,
);

export const guildConfigSchema = z.object({
  locale: z.enum(LOCALES).nullable().default(null),
  modules: modulesSchema.prefault({}),
  moderation: z
    .object({
      modLogChannelId: channel,
      dmOnAction: z.boolean().default(true),
    })
    .prefault({}),
  automod: z
    .object({
      action: z.enum(['delete', 'warn', 'timeout']).default('delete'),
      timeoutSeconds: z.number().int().min(5).max(2_419_200).default(60),
      exemptRoleIds: z.array(snowflake).default([]),
      exemptChannelIds: z.array(snowflake).default([]),
      spam: z
        .object({
          enabled: z.boolean().default(true),
          maxMessages: z.number().int().min(2).max(50).default(5),
          intervalSeconds: z.number().int().min(1).max(60).default(5),
        })
        .prefault({}),
      invites: z
        .object({
          enabled: z.boolean().default(true),
          allowOwnGuild: z.boolean().default(true),
        })
        .prefault({}),
      caps: z
        .object({
          enabled: z.boolean().default(false),
          minLength: z.number().int().min(1).max(2000).default(12),
          maxRatio: z.number().min(0.1).max(1).default(0.7),
        })
        .prefault({}),
    })
    .prefault({}),
  tickets: z
    .object({
      categoryId: channel,
      transcriptChannelId: channel,
      staffRoleIds: z.array(snowflake).default([]),
      maxOpenPerUser: z.number().int().min(1).max(10).default(1),
    })
    .prefault({}),
  welcome: z
    .object({
      channelId: channel,
      message: z.string().max(1500).default('Welcome {user} to **{server}**! You are member #{count}.'),
      goodbyeChannelId: channel,
      goodbyeMessage: z.string().max(1500).default('**{username}** has left the server.'),
      autoRoleIds: z.array(snowflake).max(5).default([]),
    })
    .prefault({}),
  logging: z
    .object({
      channelId: channel,
      ignoredChannelIds: z.array(snowflake).default([]),
    })
    .prefault({}),
  customCommands: z
    .object({
      prefix: z.string().min(1).max(3).default('!'),
    })
    .prefault({}),
});

export type GuildConfig = z.infer<typeof guildConfigSchema>;

export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export function defaultGuildConfig(): GuildConfig {
  return guildConfigSchema.parse({});
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function deepMerge<T>(base: T, patch: DeepPartial<T>): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) return (patch ?? base) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const current = out[key];
    out[key] = isPlainObject(current) && isPlainObject(value) ? deepMerge(current, value) : value;
  }
  return out as T;
}

export function parseGuildConfig(raw: unknown): GuildConfig {
  const result = guildConfigSchema.safeParse(raw);
  return result.success ? result.data : defaultGuildConfig();
}

export function isModuleEnabled(config: GuildConfig, module: string): boolean {
  return isToggleableModule(module) ? config.modules[module] : true;
}

export function applyGuildConfigPatch(current: GuildConfig, patch: DeepPartial<GuildConfig>): GuildConfig {
  return guildConfigSchema.parse(deepMerge(current, patch));
}
