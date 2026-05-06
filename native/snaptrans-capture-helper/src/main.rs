use std::env;
use std::ffi::c_void;
use std::fs::File;
use std::io::BufWriter;
use std::mem::{size_of, zeroed};
use std::path::PathBuf;
use std::ptr::null_mut;
use std::time::Instant;

use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{ColorType, ImageEncoder};
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS,
    HBITMAP, HDC, HGDIOBJ, RGBQUAD, SRCCOPY,
};
use windows_sys::Win32::UI::HiDpi::{
    SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};

type Result<T> = std::result::Result<T, String>;

#[derive(Debug)]
struct Args {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    out: PathBuf,
}

fn main() {
    let started = Instant::now();
    let result = parse_args().and_then(|args| {
        capture_to_png(&args)?;
        Ok((args, started.elapsed().as_millis()))
    });

    match result {
        Ok((args, duration_ms)) => {
            println!(
                "{{\"ok\":true,\"path\":\"{}\",\"width\":{},\"height\":{},\"durationMs\":{}}}",
                json_escape(&args.out.to_string_lossy()),
                args.width,
                args.height,
                duration_ms
            );
        }
        Err(error) => {
            println!("{{\"ok\":false,\"error\":\"{}\"}}", json_escape(&error));
            std::process::exit(1);
        }
    }
}

fn parse_args() -> Result<Args> {
    let mut x = None;
    let mut y = None;
    let mut width = None;
    let mut height = None;
    let mut out = None;
    let mut iter = env::args().skip(1);

    while let Some(flag) = iter.next() {
        let value = iter
            .next()
            .ok_or_else(|| format!("missing value for {}", flag))?;
        match flag.as_str() {
            "--x" => x = Some(parse_i32("--x", &value)?),
            "--y" => y = Some(parse_i32("--y", &value)?),
            "--width" => width = Some(parse_i32("--width", &value)?),
            "--height" => height = Some(parse_i32("--height", &value)?),
            "--out" => out = Some(PathBuf::from(value)),
            _ => return Err(format!("unknown argument {}", flag)),
        }
    }

    let args = Args {
        x: x.ok_or_else(|| "missing --x".to_string())?,
        y: y.ok_or_else(|| "missing --y".to_string())?,
        width: width.ok_or_else(|| "missing --width".to_string())?,
        height: height.ok_or_else(|| "missing --height".to_string())?,
        out: out.ok_or_else(|| "missing --out".to_string())?,
    };

    if args.width <= 0 || args.height <= 0 {
        return Err("--width and --height must be positive".to_string());
    }
    Ok(args)
}

fn parse_i32(name: &str, value: &str) -> Result<i32> {
    value
        .parse::<i32>()
        .map_err(|_| format!("{} must be a valid integer", name))
}

fn capture_to_png(args: &Args) -> Result<()> {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }

    let width = args.width;
    let height = args.height;

    unsafe {
        let screen_dc = GetDC(0 as HWND);
        if screen_dc == null_mut() {
            return Err("GetDC failed".to_string());
        }

        let result = capture_with_dc(screen_dc, args.x, args.y, width, height, &args.out);
        ReleaseDC(0 as HWND, screen_dc);
        result
    }
}

unsafe fn capture_with_dc(
    screen_dc: HDC,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    out: &PathBuf,
) -> Result<()> {
    let mem_dc = CreateCompatibleDC(screen_dc);
    if mem_dc == null_mut() {
        return Err("CreateCompatibleDC failed".to_string());
    }

    let bitmap = CreateCompatibleBitmap(screen_dc, width, height);
    if bitmap == null_mut() {
        DeleteDC(mem_dc);
        return Err("CreateCompatibleBitmap failed".to_string());
    }

    let previous = SelectObject(mem_dc, bitmap as HGDIOBJ);
    let blt_ok = BitBlt(
        mem_dc,
        0,
        0,
        width,
        height,
        screen_dc,
        x,
        y,
        SRCCOPY | CAPTUREBLT,
    );

    let result = if blt_ok == 0 {
        Err("BitBlt failed".to_string())
    } else {
        save_bitmap(screen_dc, bitmap, width, height, out)
    };

    if previous != null_mut() {
        SelectObject(mem_dc, previous);
    }
    DeleteObject(bitmap as HGDIOBJ);
    DeleteDC(mem_dc);
    result
}

unsafe fn save_bitmap(
    screen_dc: HDC,
    bitmap: HBITMAP,
    width: i32,
    height: i32,
    out: &PathBuf,
) -> Result<()> {
    let pixel_count = width as usize * height as usize;
    let mut bgra = vec![0u8; pixel_count * 4];
    let mut info: BITMAPINFO = zeroed();
    info.bmiHeader = BITMAPINFOHEADER {
        biSize: size_of::<BITMAPINFOHEADER>() as u32,
        biWidth: width,
        biHeight: -height,
        biPlanes: 1,
        biBitCount: 32,
        biCompression: BI_RGB,
        biSizeImage: 0,
        biXPelsPerMeter: 0,
        biYPelsPerMeter: 0,
        biClrUsed: 0,
        biClrImportant: 0,
    };
    info.bmiColors = [RGBQUAD {
        rgbBlue: 0,
        rgbGreen: 0,
        rgbRed: 0,
        rgbReserved: 0,
    }];

    let copied = GetDIBits(
        screen_dc,
        bitmap,
        0,
        height as u32,
        bgra.as_mut_ptr() as *mut c_void,
        &mut info,
        DIB_RGB_COLORS,
    );
    if copied == 0 {
        return Err("GetDIBits failed".to_string());
    }

    let mut rgba = Vec::with_capacity(pixel_count * 4);
    for pixel in bgra.chunks_exact(4) {
        rgba.push(pixel[2]);
        rgba.push(pixel[1]);
        rgba.push(pixel[0]);
        rgba.push(255);
    }

    let file = File::create(out).map_err(|error| format!("failed to create png: {}", error))?;
    let writer = BufWriter::new(file);
    let encoder = PngEncoder::new_with_quality(writer, CompressionType::Fast, FilterType::NoFilter);
    encoder
        .write_image(&rgba, width as u32, height as u32, ColorType::Rgba8.into())
        .map_err(|error| format!("failed to save png: {}", error))?;
    Ok(())
}

fn json_escape(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '"' => escaped.push_str("\\\""),
            '\\' => escaped.push_str("\\\\"),
            '\n' => escaped.push_str("\\n"),
            '\r' => escaped.push_str("\\r"),
            '\t' => escaped.push_str("\\t"),
            c if c.is_control() => escaped.push_str(&format!("\\u{:04x}", c as u32)),
            c => escaped.push(c),
        }
    }
    escaped
}
