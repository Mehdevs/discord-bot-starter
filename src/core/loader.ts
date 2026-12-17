import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AnyBotEvent, BotModule, ComponentHandler, ModuleId, SlashCommand } from './types.js';

export const DEFAULT_MODULES_DIR = fileURLToPath(new URL('../modules', import.meta.url));

export interface Registry {
  modules: BotModule[];
  commands: Map<string, SlashCommand & { module: ModuleId }>;
  components: Map<string, ComponentHandler & { module: ModuleId }>;
  events: Array<AnyBotEvent & { module: ModuleId }>;
}

function isBotModule(value: unknown): value is BotModule {
  return typeof value === 'object' && value !== null && typeof (value as BotModule).name === 'string';
}

export async function discoverModules(dir: string = DEFAULT_MODULES_DIR): Promise<BotModule[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const modules: BotModule[] = [];
  for (const entry of entries.filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = ['index.js', 'index.ts'].map((f) => join(dir, entry.name, f)).find((f) => existsSync(f));
    if (!file) continue;
    const imported = (await import(pathToFileURL(file).href)) as { default?: unknown };
    if (!isBotModule(imported.default)) {
      throw new Error(`Module "${entry.name}" must default-export a BotModule (see defineModule).`);
    }
    modules.push(imported.default);
  }
  return modules;
}

export function buildRegistry(modules: BotModule[], disabled: readonly string[] = []): Registry {
  const registry: Registry = { modules: [], commands: new Map(), components: new Map(), events: [] };
  const seen = new Set<string>();

  for (const module of modules) {
    if (seen.has(module.name)) throw new Error(`Duplicate module name "${module.name}".`);
    seen.add(module.name);
    if (module.name !== 'core' && disabled.includes(module.name)) continue;
    registry.modules.push(module);

    for (const command of module.commands ?? []) {
      const name = command.data.name;
      if (registry.commands.has(name)) throw new Error(`Duplicate slash command "/${name}" in module "${module.name}".`);
      registry.commands.set(name, { ...command, module: module.name });
    }
    for (const component of module.components ?? []) {
      if (registry.components.has(component.id)) {
        throw new Error(`Duplicate component id "${component.id}" in module "${module.name}".`);
      }
      registry.components.set(component.id, { ...component, module: module.name });
    }
    for (const event of module.events ?? []) {
      registry.events.push({ ...event, module: module.name } as AnyBotEvent & { module: ModuleId });
    }
  }
  return registry;
}

export function resolveComponent(
  registry: Registry,
  rawId: string,
): { handler: ComponentHandler & { module: ModuleId }; args: string[] } | null {
  const parts = rawId.split(':');
  for (let length = parts.length; length > 0; length--) {
    const handler = registry.components.get(parts.slice(0, length).join(':'));
    if (handler) return { handler, args: parts.slice(length) };
  }
  return null;
}
