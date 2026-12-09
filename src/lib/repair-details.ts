// Repair details are plain text written by admins. A line starting with "-", "*", "•" or "✓"
// becomes a check-mark list item; other lines stay as paragraphs.
export type RepairDetailBlock =
  | { kind: 'text'; text: string }
  | { kind: 'list'; items: string[] };

const bullet = /^\s*[-*•✓✔]\s+/;

export function parseRepairDetails(value: string | undefined): RepairDetailBlock[] {
  const blocks: RepairDetailBlock[] = [];
  for (const raw of (value ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const last = blocks.at(-1);
    if (bullet.test(raw) && line.replace(bullet, '').trim()) {
      const item = raw.replace(bullet, '').trim();
      if (last?.kind === 'list') last.items.push(item);
      else blocks.push({ kind: 'list', items: [item] });
    } else if (last?.kind === 'text') last.text += '\n' + line;
    else blocks.push({ kind: 'text', text: line });
  }
  return blocks;
}
