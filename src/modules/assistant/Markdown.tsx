import type { ReactNode } from "react";

// Seuls ces délimiteurs créent des éléments. Tout le reste demeure du texte React.
function inline(line: string) {
  return line.split(/(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_)/g).map((part, i) => {
    if (!(i % 2)) return part;
    if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
    return <em key={i}>{part.slice(1, -1)}</em>;
  });
}

export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let lines: string[] = [];
  let Tag: "ol" | "ul" | "p" = "p";
  function flush() {
    if (lines.length) blocks.push(<Tag key={blocks.length}>{Tag === "p" ? inline(lines.join("\n")) :
      lines.map((line, i) => <li key={i}>{inline(line)}</li>)}</Tag>);
    lines = [];
  }
  for (const line of text.split(/\r?\n/)) {
    const marker = /^\s*([-*+]|\d+[.)])\s+/.exec(line);
    const kind = !marker ? "p" : marker[1]!.length === 1 ? "ul" : "ol";
    if (!line.trim() || kind !== Tag) flush();
    Tag = kind;
    if (line.trim()) lines.push(line.slice(marker?.[0].length ?? 0));
  }
  flush();
  return <>{blocks}</>;
}
