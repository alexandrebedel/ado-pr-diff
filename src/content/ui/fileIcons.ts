import { DEFAULT_ICONS, FILE_ICON_LIGHT, FILE_ICON_SVGS, FILE_ICON_TABLES } from './generated/icons';

type Table = keyof typeof FILE_ICON_TABLES;

function lookup(table: Table, key: string, light: boolean): string | undefined {
  const icon = (light ? FILE_ICON_LIGHT[table][key] : undefined) ?? FILE_ICON_TABLES[table][key];
  return icon && FILE_ICON_SVGS[icon] ? icon : undefined;
}

export function folderKey(name: string): string {
  const last = name.slice(name.lastIndexOf('/') + 1).toLowerCase();
  if (/\.tests?$/.test(last)) return 'tests';
  return last.replace(/^[._]+/, '').replace(/_+$/, '');
}

export function fileIconName(fileName: string, light: boolean): string {
  const name = fileName.toLowerCase();
  const byName = lookup('fileNames', name, light);
  if (byName) return byName;
  const parts = name.split('.');
  for (let i = 1; i < parts.length; i++) {
    const byExtension = lookup('fileExtensions', parts.slice(i).join('.'), light);
    if (byExtension) return byExtension;
  }
  return DEFAULT_ICONS.file;
}

export function folderIconName(name: string, open: boolean, light: boolean): string {
  const key = folderKey(name);
  return lookup(open ? 'folderNamesExpanded' : 'folderNames', key, light) ?? (open ? DEFAULT_ICONS.folderOpen : DEFAULT_ICONS.folder);
}

export function iconSvg(name: string): string {
  return FILE_ICON_SVGS[name] ?? FILE_ICON_SVGS[DEFAULT_ICONS.file];
}
