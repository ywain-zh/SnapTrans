use snaptrans_core::domain::language::{detect, resolve};

const OCR_ENGLISH: &str = "Small changes rarely 旭引 dramatic in the moment; yet they shape most of our lives. Reading ten pages before bed; going for a brisk walk after lunch or closing your laptop on time may °C Ok insignificant on day one- Over months however, those choices lower friction build confidence and compound intO real results_ The trick isn't relying on bursts willpower—it's designing a routine y 【旧 can keep 0 n a n";

#[test]
fn english_ocr_noise_does_not_change_source_to_chinese() {
    assert_eq!(detect(OCR_ENGLISH), "EN");
    assert_eq!(resolve(OCR_ENGLISH, "zh-Hans-CN"), "EN");
}

#[test]
fn semicolons_in_english_prose_are_not_code() {
    assert_eq!(
        detect(
            "Reading ten pages before bed; going for a brisk walk after lunch; closing your laptop on time can help build small habits."
        ),
        "EN"
    );
}

#[test]
fn short_chinese_and_japanese_text_keep_script_detection() {
    assert_eq!(detect("hello 世界"), "ZH");
    assert_eq!(detect("Windows 系统支持本地文字识别和截图翻译"), "ZH");
    assert_eq!(detect("世界こんにちは"), "JA");
}
