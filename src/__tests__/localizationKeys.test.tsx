import en from '../locales/en.json';
import ta from '../locales/ta.json';
import mal from '../locales/mal.json';
import te from '../locales/te.json';
import hi from '../locales/hi.json';

function leafKeys(value: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return child && typeof child === 'object' && !Array.isArray(child)
      ? leafKeys(child as Record<string, unknown>, path)
      : [path];
  });
}

describe('translation key coverage', () => {
  const englishKeys = leafKeys(en);
  it.each([['Tamil', ta], ['Malayalam', mal], ['Telugu', te], ['Hindi', hi]])(
    '%s has every English translation key',
    (_name, translations) => {
      const available = new Set(leafKeys(translations));
      expect(englishKeys.filter((key) => !available.has(key))).toEqual([]);
    },
  );
});
