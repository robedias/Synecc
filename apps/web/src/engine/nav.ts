/**
 * Navigation model of the app shell (catalogue M01.1): module contexts (app switcher),
 * sidebar groups (accordion) and items (screens), breadcrumbs, favorites, recents and the command palette.
 */

export interface NavItem {
  id: string;
  label: string;
  /** Catalogue submodule this screen belongs to, for help links. */
  catalog?: string;
  keywords?: readonly string[];
}

export interface NavGroup {
  id: string;
  label: string;
  icon: string;
  items: readonly NavItem[];
}

export interface ModuleContext {
  id: string;
  label: string;
  icon: string;
  description: string;
  groups: readonly NavGroup[];
}

export interface Located {
  context: ModuleContext;
  group: NavGroup;
  item: NavItem;
}

export function locate(contexts: readonly ModuleContext[], itemId: string): Located | undefined {
  for (const context of contexts)
    for (const group of context.groups)
      for (const item of group.items)
        if (item.id === itemId) return { context, group, item };
  return undefined;
}

/** Breadcrumb trail: Context > Group > Screen (> record when the drawer is open). */
export function breadcrumbs(contexts: readonly ModuleContext[], itemId: string, record?: string): string[] {
  const at = locate(contexts, itemId);
  if (!at) return [];
  const trail = [at.context.label, at.group.label, at.item.label];
  if (record) trail.push(record);
  return trail;
}

export const MAX_FAVORITES = 5;
export const MAX_RECENTS = 5;

export function toggleFavorite(favorites: readonly string[], id: string, max = MAX_FAVORITES): { favorites: string[]; full: boolean } {
  if (favorites.includes(id)) return { favorites: favorites.filter(f => f !== id), full: false };
  if (favorites.length >= max) return { favorites: [...favorites], full: true };
  return { favorites: [...favorites, id], full: false };
}

export function pushRecent(recents: readonly string[], id: string, max = MAX_RECENTS): string[] {
  return [id, ...recents.filter(r => r !== id)].slice(0, max);
}

export interface Command {
  id: string;
  label: string;
  /** Where it lives, for example "Governance > Directory". */
  hint: string;
  kind: "screen" | "action" | "record";
  keywords?: readonly string[];
}

/**
 * Command palette search: every typed word must appear in the label, hint or keywords.
 * Label prefix matches rank first, then label word matches, then the rest; ties keep input order.
 */
export function searchCommands(commands: readonly Command[], query: string, limit = 12): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return commands.slice(0, limit);
  const scored: { c: Command; score: number; i: number }[] = [];
  commands.forEach((c, i) => {
    const label = c.label.toLowerCase();
    const hay = [label, c.hint.toLowerCase(), ...(c.keywords ?? []).map(k => k.toLowerCase())].join(" ");
    if (!words.every(w => hay.includes(w))) return;
    const first = words[0] ?? "";
    const score = label.startsWith(first) ? 0 : label.split(/[\s/>-]+/).some(t => t.startsWith(first)) ? 1 : 2;
    scored.push({ c, score, i });
  });
  return scored.sort((a, b) => a.score - b.score || a.i - b.i).slice(0, limit).map(s => s.c);
}

/** Commands for every screen in every context. */
export function screenCommands(contexts: readonly ModuleContext[]): Command[] {
  return contexts.flatMap(ctx => ctx.groups.flatMap(g => g.items.map(item => ({
    id: item.id,
    label: item.label,
    hint: `${ctx.label} > ${g.label}`,
    kind: "screen" as const,
    keywords: [...(item.keywords ?? []), item.catalog ?? ""]
  }))));
}
