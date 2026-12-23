pub fn normalize(value: &str) -> String {
    match value.trim().to_lowercase().as_str() {
        "" | "auto" | "mix" | "chn_eng" | "auto_detect" => "auto".into(),
        "中文" | "简体中文" | "zh" | "zh-cn" | "zh-hans" | "zh-hans-cn" | "chinese" => {
            "ZH".into()
        }
        "英语" | "英文" | "en" | "en-us" | "english" => "EN".into(),
        "日语" | "ja" | "ja-jp" | "japanese" => "JA".into(),
        "韩语" | "ko" | "ko-kr" => "KO".into(),
        v if v.len() == 2 => v.to_uppercase(),
        _ => alias(value),
    }
}
fn alias(value: &str) -> String {
    use std::{collections::BTreeMap, sync::OnceLock};
    static ALIASES: OnceLock<BTreeMap<String, String>> = OnceLock::new();
    let aliases = ALIASES.get_or_init(|| {
        let rows: Vec<serde_json::Value> =
            serde_json::from_str(include_str!("language-aliases.json"))
                .expect("compiled language aliases");
        let mut map = BTreeMap::new();
        for row in rows {
            let code = row["code"].as_str().unwrap().to_string();
            map.insert(row["label"].as_str().unwrap().to_lowercase(), code.clone());
            for value in row["aliases"].as_array().unwrap() {
                map.insert(value.as_str().unwrap().to_lowercase(), code.clone());
            }
        }
        map
    });
    aliases
        .get(&value.trim().to_lowercase())
        .cloned()
        .unwrap_or_else(|| value.trim().to_string())
}
pub fn label(code: &str) -> String {
    match normalize(code).as_str() {
        "auto" => "检测语言",
        "ZH" => "中文（简体）",
        "EN" => "英语",
        "JA" => "日语",
        "KO" => "韩语",
        "DE" => "德语",
        "FR" => "法语",
        "ES" => "西班牙语",
        "IT" => "意大利语",
        "NL" => "荷兰语",
        "PT" => "葡萄牙语",
        "RU" => "俄语",
        "AR" => "阿拉伯语",
        "TR" => "土耳其语",
        "VI" => "越南语",
        "TH" => "泰语",
        "PL" => "波兰语",
        "UK" => "乌克兰语",
        "ID" => "印尼语",
        _ => code,
    }
    .into()
}
pub fn provider(code: &str, microsoft: bool) -> String {
    match normalize(code).as_str() {
        "ZH" => if microsoft { "zh-Hans" } else { "zh-CN" }.into(),
        v => v.to_lowercase(),
    }
}
pub fn detect(text: &str) -> String {
    // OCR can insert isolated Han characters into otherwise Latin prose.
    // A substantial dominant Latin sample takes precedence over script noise.
    let latin = text.chars().filter(|c| matches!(*c as u32, 0x0041..=0x005a | 0x0061..=0x007a | 0x00c0..=0x024f | 0x1e00..=0x1eff) && c.is_alphabetic()).count();
    let letters = text.chars().filter(|c| c.is_alphabetic()).count();
    if latin >= 20 && latin * 5 >= letters * 4 {
        return detect_latin(text);
    }
    if text.chars().any(|c| matches!(c as u32, 0x3040..=0x30ff)) {
        return "JA".into();
    }
    if text.chars().any(|c| matches!(c as u32, 0xac00..=0xd7af)) {
        return "KO".into();
    }
    if text.chars().any(|c| matches!(c as u32, 0x3400..=0x9fff)) {
        return "ZH".into();
    }
    if text.chars().any(|c| matches!(c as u32, 0x0400..=0x04ff)) {
        return if text.contains(['є', 'і', 'ї', 'ґ', 'Є', 'І', 'Ї', 'Ґ']) {
            "UK"
        } else {
            "RU"
        }
        .into();
    }
    if text.chars().any(|c| matches!(c as u32, 0x0600..=0x06ff)) {
        return "AR".into();
    }
    if text.chars().any(|c| matches!(c as u32, 0x0e00..=0x0e7f)) {
        return "TH".into();
    }
    if text.contains(['ñ', 'Ñ', '¿', '¡']) {
        return "ES".into();
    }
    if text.contains('ß') {
        return "DE".into();
    }
    if text.contains(['ğ', 'Ğ', 'ı', 'İ', 'ş', 'Ş']) {
        return "TR".into();
    }
    if text.contains(['ą', 'ć', 'ę', 'ł', 'ń', 'ś', 'ź', 'ż']) {
        return "PL".into();
    }
    if text.contains(['Æ', 'æ', 'Œ', 'œ']) {
        return "FR".into();
    }
    if text.chars().any(|c| matches!(c as u32, 0x1ea0..=0x1ef9)) {
        return "VI".into();
    }
    detect_latin(text)
}
pub fn resolve(text: &str, reported: &str) -> String {
    let detected = detect(text);
    if detected != "auto" {
        return detected;
    }
    let normalized = normalize(reported);
    if normalized == "EN" {
        "auto".into()
    } else {
        normalized
    }
}
fn detect_latin(text: &str) -> String {
    use std::{collections::BTreeMap, sync::OnceLock};
    static PROFILES: OnceLock<BTreeMap<String, BTreeMap<String, String>>> = OnceLock::new();
    // Semicolons alone are valid prose punctuation, not evidence of code.
    let code = regex::Regex::new(r"=>|===?|!==?|\?\?|\|\||&&|[{}\[\]]").unwrap();
    let tokens = code.find_iter(text).count();
    let identifiers = regex::Regex::new(r"\b(?:[a-z]+[A-Z]\w*|[A-Za-z]+_[A-Za-z_]*)\b")
        .unwrap()
        .find_iter(text)
        .count();
    if tokens >= 2 || tokens >= 1 && identifiers >= 1 {
        return "auto".into();
    }
    let prose = regex::Regex::new(r"(?i)\b(?:https?://|www\.)\S+|\b\S+@\S+\.\S+")
        .unwrap()
        .replace_all(text, " ");
    let words = regex::Regex::new(r"\p{Latin}+(?:['’]\p{Latin}+)*").unwrap();
    let words: Vec<&str> = words.find_iter(&prose).map(|m| m.as_str()).collect();
    if words.len() < 3 || words.iter().map(|w| w.chars().count()).sum::<usize>() < 20 {
        return "auto".into();
    }
    let sample = words.join(" ").to_lowercase();
    let mut counts: BTreeMap<String, u32> = BTreeMap::new();
    let (mut a, mut b) = (' ', ' ');
    for c in sample.chars().chain(std::iter::once(' ')) {
        if !(b == ' ' && (a == ' ' || c == ' ')) {
            *counts.entry(format!("{a}{b}{c}")).or_default() += 1;
        }
        a = b;
        b = c;
    }
    let mut grams: Vec<_> = counts.into_iter().collect();
    grams.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    grams.truncate(300);
    if grams.is_empty() {
        return "auto".into();
    }
    let profiles = PROFILES.get_or_init(|| {
        serde_json::from_str(include_str!("language-profiles.json"))
            .expect("compiled language profiles")
    });
    let mut scores = profiles
        .iter()
        .map(|(name, p)| {
            let distance = grams
                .iter()
                .enumerate()
                .map(|(rank, (g, _))| {
                    p.get(g)
                        .and_then(|v| v.parse::<usize>().ok())
                        .filter(|n| *n != 0)
                        .map(|r| r.abs_diff(rank))
                        .unwrap_or(300)
                })
                .sum::<usize>();
            (
                name.as_str(),
                1.0 - distance as f64 / (grams.len() * 300) as f64,
            )
        })
        .collect::<Vec<_>>();
    scores.sort_by(|a, b| b.1.total_cmp(&a.1));
    let Some(best) = scores.first() else {
        return "auto".into();
    };
    let lead = best.1 - scores.get(1).map(|s| s.1).unwrap_or(0.0);
    let iberian = best.1 >= 0.35
        && scores.get(1).is_some_and(|s| {
            best.0 == "spanish" && s.0 == "portuguese" || best.0 == "portuguese" && s.0 == "spanish"
        });
    if best.1 < 0.2 || lead < 0.015 && !iberian {
        return "auto".into();
    }
    match best.0 {
        "english" => "EN",
        "french" => "FR",
        "german" => "DE",
        "spanish" => "ES",
        "portuguese" => "PT",
        "dutch" => "NL",
        "indonesian" => "ID",
        "italian" => "IT",
        "polish" => "PL",
        "turkish" => "TR",
        "vietnamese" => "VI",
        _ => "auto",
    }
    .into()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn latin_and_code() {
        assert_eq!(
            detect("This is a complete English sentence with enough words to detect its language."),
            "EN"
        );
        assert_eq!(
            detect("const getValue = () => { return current_value; };"),
            "auto"
        );
        assert_eq!(detect("Hola"), "auto");
    }
    #[test]
    fn scripts() {
        assert_eq!(detect("hello 世界"), "ZH");
        assert_eq!(detect("世界こんにちは"), "JA");
    }
}
