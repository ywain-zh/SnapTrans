export function normalizeOcrText(lines: string[], ignoreLineBreaks: boolean): string {
  if (!ignoreLineBreaks) return lines.join("\n");

  return lines.reduce((merged, line) => {
    if (!merged) return line;
    if (merged.endsWith("-") && /^[A-Za-z]/.test(line)) return `${merged.slice(0, -1)}${line}`;

    const previous = merged.at(-1) ?? "";
    const next = line.at(0) ?? "";
    const noSpaceBoundary = isCjk(previous) || isCjk(next) || /^[,.;:!?，。；：！？）】》、]/.test(next);
    return `${merged}${noSpaceBoundary ? "" : " "}${line}`;
  }, "");
}

function isCjk(char: string): boolean {
  return /[\u3400-\u9fff]/.test(char);
}
