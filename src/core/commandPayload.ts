import {
  InteractionContextType,
  PermissionsBitField,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import type { Registry } from './loader.js';

export function buildCommandPayload(registry: Registry): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  return [...registry.commands.values()].map((command) => {
    const json = command.data.toJSON();
    const defaultPermissions =
      json.default_member_permissions ??
      (command.userPermissions?.length
        ? PermissionsBitField.resolve(command.userPermissions).toString()
        : undefined);
    return {
      ...json,
      contexts: [InteractionContextType.Guild],
      ...(defaultPermissions !== undefined ? { default_member_permissions: defaultPermissions } : {}),
    };
  });
}
