// Thailand is always a checkout destination: the shop is based there, so it cannot be switched off.
export function withThailand(countries: unknown): string[] {
  const list = Array.isArray(countries) ? countries.filter((code): code is string => typeof code === 'string') : [];
  return ['TH', ...list.filter(code => code !== 'TH')];
}
