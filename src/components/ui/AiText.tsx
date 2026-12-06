import React from 'react';
import { Text, View } from 'react-native';

/**
 * Renders a model reply. Models often answer in Markdown even when asked not to, so headings,
 * bullets, numbered lists, **bold** and *italic* are drawn instead of showing raw symbols.
 */
export function AiText({ text, className = '' }: { text: string; className?: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  return (
    <View className="gap-1.5">
      {lines.map((raw, i) => {
        const line = raw.trimEnd();
        if (!line.trim() || /^\s*(-{3,}|\*{3,})\s*$/.test(line)) return null;
        const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
        if (heading) {
          return (
            <Text key={i} selectable className={`${className} pt-1 font-inter-semibold`}>
              {inline(heading[1]!.replace(/\*\*/g, ''))}
            </Text>
          );
        }
        // Markdown table rows: the separator row is dropped, cells are joined with " · ".
        if (/^\s*\|.*\|\s*$/.test(line)) {
          const cells = line.trim().slice(1, -1).split('|').map((c) => c.trim());
          if (cells.every((c) => /^:?-{2,}:?$/.test(c))) return null;
          return (
            <Text key={i} selectable className={className}>
              {inline(cells.filter(Boolean).join(' · '))}
            </Text>
          );
        }
        // "> " quotes (an ayah or hadith): drawn with a bar at the side.
        const quote = line.match(/^\s*>\s?(.*)$/);
        if (quote) {
          return (
            <View key={i} className="border-l-2 border-ng-emerald pl-3">
              <Text selectable className={className}>
                {inline(quote[1]!)}
              </Text>
            </View>
          );
        }
        const item = line.match(/^(\s*)([-*•]|\d+[.)])\s+(.*)$/);
        if (item) {
          const marker = /\d/.test(item[2]!) ? item[2] : '•';
          return (
            <View key={i} className="flex-row gap-2" style={{ paddingLeft: item[1]!.length > 1 ? 14 : 0 }}>
              <Text className={className}>{marker}</Text>
              <Text selectable className={`${className} flex-1`}>
                {inline(item[3]!)}
              </Text>
            </View>
          );
        }
        return (
          <Text key={i} selectable className={className}>
            {inline(line)}
          </Text>
        );
      })}
    </View>
  );
}

/** **bold**, *italic* / _italic_ and `code` inside a line. */
function inline(s: string): React.ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`)/g).map((part, k) => {
    if (/^\*\*.+\*\*$/.test(part)) return <Text key={k} className="font-inter-semibold">{part.slice(2, -2)}</Text>;
    if (/^(\*|_).+(\*|_)$/.test(part) && part.length > 2) return <Text key={k} className="italic">{part.slice(1, -1)}</Text>;
    if (/^`.+`$/.test(part)) return part.slice(1, -1);
    return part;
  });
}
