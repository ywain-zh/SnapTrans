#[derive(Debug, Clone, PartialEq)]
pub struct TextChunk {
    pub text: String,
    pub separator: String,
}
pub fn split_text(text: &str, limit: usize) -> Vec<TextChunk> {
    if limit == 0 {
        return vec![TextChunk {
            text: text.into(),
            separator: String::new(),
        }];
    }
    let mut out: Vec<TextChunk> = Vec::new();
    let mut remaining = text;
    while remaining.encode_utf16().count() > limit {
        let mut units = 0;
        let mut end = 0;
        for (i, c) in remaining.char_indices() {
            if units + c.len_utf16() > limit {
                break;
            }
            units += c.len_utf16();
            end = i + c.len_utf8();
        }
        if end == 0 {
            end = remaining.chars().next().unwrap().len_utf8();
        }
        let prefix = &remaining[..end];
        let half = end / 2;
        if let Some((i, c)) = prefix
            .char_indices()
            .rev()
            .find(|(i, c)| *i >= half && c.is_whitespace())
        {
            end = i + c.len_utf8();
            while remaining[end..].starts_with(|c: char| c.is_whitespace())
                && remaining[..end].encode_utf16().count() < limit
            {
                end += remaining[end..].chars().next().unwrap().len_utf8();
            }
        }
        let raw = &remaining[..end];
        let content = raw.trim_end_matches(char::is_whitespace);
        let separator = &raw[content.len()..];
        if content.is_empty() && !out.is_empty() {
            out.last_mut().unwrap().separator.push_str(raw);
        } else {
            out.push(TextChunk {
                text: content.into(),
                separator: separator.into(),
            });
        }
        remaining = &remaining[end..];
    }
    if !remaining.is_empty() {
        out.push(TextChunk {
            text: remaining.into(),
            separator: String::new(),
        });
    }
    out
}
fn cjk(c: char) -> bool {
    matches!(c as u32,0x3400..=0x9fff|0x20000..=0x3134f|0x3040..=0x30ff|0xac00..=0xd7af)
}
pub fn clean_cjk_spaces(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == ' ' || chars[i] == '\t' {
            let start = i;
            while i < chars.len() && (chars[i] == ' ' || chars[i] == '\t') {
                i += 1;
            }
            if start > 0 && i < chars.len() && cjk(chars[start - 1]) && cjk(chars[i]) {
                continue;
            }
            for c in &chars[start..i] {
                out.push(*c);
            }
        } else {
            out.push(chars[i]);
            i += 1;
        }
    }
    out
}
pub fn normalize_ocr(lines: &[String], ignore_breaks: bool, local: bool) -> String {
    let lines: Vec<String> = lines
        .iter()
        .map(|s| {
            if local {
                clean_cjk_spaces(s.trim())
            } else {
                s.trim().into()
            }
        })
        .filter(|s| !s.is_empty())
        .collect();
    if !ignore_breaks {
        return lines.join("\n");
    }
    let mut out = String::new();
    for line in lines {
        if !out.is_empty() {
            let last = out.chars().last().unwrap();
            let first = line.chars().next().unwrap();
            if last == '-' && first.is_ascii_alphabetic() {
                out.pop();
            } else if !cjk(last) && !cjk(first) && !",.;:!?，。；：！？）】》、".contains(first)
            {
                out.push(' ');
            }
        }
        out.push_str(&line);
    }
    out
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn spaces() {
        assert_eq!(clean_cjk_spaces("中 文 OCR test 123"), "中文 OCR test 123");
    }
    #[test]
    fn preserves_every_character() {
        let text = format!("{}\r\n\r\n终点🦀", "hello 世界😀 ".repeat(2000));
        let chunks = split_text(&text, 1800);
        assert_eq!(
            chunks
                .iter()
                .map(|c| format!("{}{}", c.text, c.separator))
                .collect::<String>(),
            text
        );
        assert!(chunks.iter().all(|c| c.text.encode_utf16().count() <= 1800));
    }
}
