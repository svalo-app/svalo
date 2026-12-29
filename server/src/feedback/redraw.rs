//! A picture from somebody we don't know is never kept as it came. It is read into plain dots and written anew from them, so
//! nothing else that the file held goes along: no place, no camera, no words, nothing behind its end.
use crate::shared::fail::Fail;
use jpeg_decoder::{Decoder, PixelFormat};
use jpeg_encoder::{ColorType, Encoder};

/// The app sends at most 720 dots across. Three bytes for each are held at once.
const DOTS: usize = 2_000_000;
const QUALITY: u8 = 75;

/// `width` and `height` as the file states them.
pub fn redraw(file: &[u8], (width, height): (u16, u16), largest: usize) -> Result<Vec<u8>, Fail> {
    let wrong = || Fail::invalid("The picture could not be read, or is too large");
    let dots = usize::from(width) * usize::from(height);
    // A file may ask for the whole picture to be gone over again and again. Browsers do it once, in up to three parts
    let rounds = file.windows(2).filter(|two| *two == [0xff, 0xda]).count();
    if dots > DOTS || rounds > 4 {
        return Err(wrong());
    }
    let mut reader = Decoder::new(file);
    reader.set_max_decoding_buffer_size(DOTS * 3);
    reader.read_info().map_err(|_| wrong())?;
    let info = reader.info().ok_or_else(wrong)?;
    let (colours, each) = match info.pixel_format {
        PixelFormat::RGB24 => (ColorType::Rgb, 3),
        PixelFormat::L8 => (ColorType::Luma, 1),
        _ => return Err(wrong()),
    };
    if (info.width, info.height) != (width, height) || info.coding_process != jpeg_decoder::CodingProcess::DctSequential {
        return Err(wrong());
    }
    let plain = reader.decode().map_err(|_| wrong())?;
    if plain.len() != dots * each {
        return Err(wrong());
    }
    let mut new = Vec::new();
    Encoder::new(&mut new, QUALITY).encode(&plain, width, height, colours).map_err(|_| wrong())?;
    if new.len() > largest { Err(wrong()) } else { Ok(new) }
}
