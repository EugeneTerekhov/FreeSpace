import { readFileSync, readdirSync } from 'node:fs';
import { resolve, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

const themesCss = readFileSync(
  resolve(process.cwd(), 'src/styles/themes.css'),
  'utf8',
);
const tokensCss = readFileSync(
  resolve(process.cwd(), 'src/styles/tokens.css'),
  'utf8',
);

function blockFor(theme: 'dark' | 'light'): string {
  const marker = `:root[data-theme="${theme}"] {`;
  const start = themesCss.indexOf(marker);
  if (start === -1) throw new Error(`missing ${theme} theme`);
  const end = themesCss.indexOf('}', start);
  return themesCss.slice(start + marker.length, end);
}

function variables(block: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const match of block.matchAll(/(--fs-[\w-]+)\s*:\s*([^;]+);/g)) {
    const name = match[1];
    const value = match[2];
    if (name !== undefined && value !== undefined) {
      map.set(name, value.trim());
    }
  }
  return map;
}

function luminance(hex: string): number {
  let value = hex.replace('#', '');
  if (value.length === 3) {
    value = value
      .split('')
      .map((char) => char + char)
      .join('');
  }
  const channels = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const [red = 0, green = 0, blue = 0] = channels;
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(foreground: string, background: string): number {
  const first = luminance(foreground);
  const second = luminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Resolves `#rrggbb` or `rgb(r g b / a%)` into channels and alpha. */
function channels(value: string): [number, number, number, number] {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex?.[1] !== undefined) {
    const raw = Number.parseInt(hex[1], 16);
    return [(raw >> 16) & 0xff, (raw >> 8) & 0xff, raw & 0xff, 1];
  }

  const rgb = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)%\s*)?\)$/i.exec(
    value,
  );
  if (rgb !== null) {
    return [
      Number(rgb[1]),
      Number(rgb[2]),
      Number(rgb[3]),
      rgb[4] === undefined ? 1 : Number(rgb[4]) / 100,
    ];
  }

  throw new Error(`unsupported colour: ${value}`);
}

/** Composites a translucent wash over an opaque surface as `#rrggbb`. */
function blend(top: string, bottom: string): string {
  const [red, green, blue, alpha] = channels(top);
  const [baseRed, baseGreen, baseBlue] = channels(bottom);
  const mix = (channel: number, base: number) =>
    Math.round(channel * alpha + base * (1 - alpha))
      .toString(16)
      .padStart(2, '0');

  return `#${mix(red, baseRed)}${mix(green, baseGreen)}${mix(blue, baseBlue)}`;
}

const PAIRS: [string, string, number][] = [
  ['--fs-text', '--fs-bg', 4.5],
  ['--fs-text', '--fs-surface', 4.5],
  ['--fs-text', '--fs-surface-overlay', 4.5],
  ['--fs-text-muted', '--fs-surface', 4.5],
  ['--fs-text-subtle', '--fs-surface-raised', 4.5],
  ['--fs-accent-ink', '--fs-accent', 4.5],
  ['--fs-accent-strong', '--fs-surface', 4.5],
  ['--fs-danger', '--fs-surface', 4.5],
  ['--fs-success', '--fs-surface', 4.5],
  ['--fs-warning', '--fs-surface', 4.5],
  ['--fs-info', '--fs-surface', 4.5],
];

describe('design tokens', () => {
  for (const theme of ['dark', 'light'] as const) {
    const variablesInTheme = variables(blockFor(theme));

    it(`${theme}: text and status pairs pass WCAG AA`, () => {
      for (const [foreground, background, minimum] of PAIRS) {
        const fg = variablesInTheme.get(foreground);
        const bg = variablesInTheme.get(background);
        expect(fg, `${foreground} is missing`).toBeDefined();
        expect(bg, `${background} is missing`).toBeDefined();
        const ratio = contrast(fg ?? '#000', bg ?? '#fff');
        expect(
          ratio,
          `${theme} ${foreground} on ${background}: ${ratio.toFixed(2)}`,
        ).toBeGreaterThanOrEqual(minimum);
      }
    });

    it(`${theme}: the tree share fill keeps row text at WCAG AA`, () => {
      const fill = variablesInTheme.get('--fs-tree-fill-strong');
      const surface = variablesInTheme.get('--fs-surface');
      const text = variablesInTheme.get('--fs-text');
      expect(fill, '--fs-tree-fill-strong is missing').toBeDefined();
      expect(surface, '--fs-surface is missing').toBeDefined();
      expect(text, '--fs-text is missing').toBeDefined();

      const ratio = contrast(text ?? '#000', blend(fill ?? '#000', surface ?? '#fff'));
      expect(ratio, `${theme} tree fill: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    });

    it(`${theme}: defines the full surface palette`, () => {
      for (const token of [
        '--fs-bg',
        '--fs-surface',
        '--fs-surface-raised',
        '--fs-surface-overlay',
        '--fs-text',
        '--fs-selection',
      ]) {
        expect(variablesInTheme.get(token), `${theme} ${token}`).toBeDefined();
      }
    });
  }

  it('defines spacing, radius, density, layering and motion tokens', () => {
    for (const token of [
      '--fs-space-1',
      '--fs-space-10',
      '--fs-radius-sm',
      '--fs-radius-pill',
      '--fs-row-comfortable',
      '--fs-row-compact',
      '--fs-header',
      '--fs-sidebar',
      '--fs-sidebar-collapsed',
      '--fs-status',
      '--fs-z-dialog',
      '--fs-motion-hover',
      '--fs-ease',
    ]) {
      expect(tokensCss, token).toContain(token);
    }
  });
});

/**
 * The `--fs-text-*` tokens are `size/leading` pairs, which only the `font`
 * shorthand can consume. Every other property needs the split tokens, so this
 * suite reads the stylesheets instead of trusting the call sites: a pair used as
 * a length resolves to an invalid value and is dropped by the browser.
 */
describe('typography token usage', () => {
  const stylesRoot = resolve(process.cwd(), 'src');

  function stylesheets(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true, recursive: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.css'))
      .map((entry) => resolve(entry.parentPath, entry.name))
      .filter((file) => !file.includes(`${'i18n'}${sep}generated`));
  }

  const files = stylesheets(stylesRoot);

  it('finds the application stylesheets', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('never uses a size/leading pair outside the font shorthand', () => {
    const offenders: string[] = [];

    for (const file of files) {
      const css = readFileSync(file, 'utf8');
      for (const match of css.matchAll(
        /(?:^|[;{\s])([a-z-]+)\s*:\s*[^;{}]*var\(--fs-text-(?!muted\b|subtle\b)[\w-]+\)/g,
      )) {
        const property = match[1];
        if (property !== 'font') {
          offenders.push(`${file}: ${property}: var(--fs-text-*)`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });

  it('publishes a size and a leading for every scale step', () => {
    const declared = new Set(
      [...tokensCss.matchAll(/(--fs-(?:font-size|leading)-[\w-]+)\s*:/g)].map(
        (match) => match[1] ?? '',
      ),
    );
    const referenced = new Set<string>();

    for (const file of files) {
      const css = readFileSync(file, 'utf8');
      for (const match of css.matchAll(/var\((--fs-(?:font-size|leading)-[\w-]+)\)/g)) {
        const token = match[1];
        if (token !== undefined) referenced.add(token);
      }
    }

    expect(referenced.size).toBeGreaterThan(10);
    for (const token of referenced) {
      expect(declared.has(token), `${token} is referenced but not declared`).toBe(true);
    }
  });
});

