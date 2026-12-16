//! Turns a 60 fps glasses recording into a tear-free one at about 30 fps.
//!
//! VITURE draws every frame straight onto the glasses' screen in two halves, at 90 per second, while
//! Android copies the screen 60 times per second. So roughly every second recorded frame is caught with a
//! new top half and an old bottom half. The frames in between are whole: this finds and keeps those.

/// How badly a frame tears at its middle row above which it counts as torn.
#[cfg(test)]
const TORN: f64 = 0.5;

/// A frame's time in 100 ns units and how much its two halves disagree (0 = whole).
#[derive(Debug, Clone, Copy)]
pub struct Frame {
    pub time: i64,
    pub tear: f64,
}

/// Compares the picture across the middle row with the picture just above and below it.
/// `rows` are 12 rows of brightness, the seam being between rows 5 and 6.
fn tear_score(rows: &[&[u8]; 12]) -> f64 {
    let diff = |a: usize, b: usize| {
        let sum: u64 = rows[a]
            .iter()
            .zip(rows[b])
            .map(|(x, y)| x.abs_diff(*y) as u64)
            .sum();
        sum as f64 / rows[a].len().max(1) as f64
    };
    let seam = diff(4, 7);
    let detail = diff(0, 3).max(diff(8, 11));
    (seam - 1.3 * detail - 0.15).max(0.0)
}

/// Picks the frames to keep: as few torn ones as possible while staying close to an even 30 fps.
pub fn choose_frames(frames: &[Frame]) -> Vec<usize> {
    const MS: i64 = 10_000;
    if frames.len() < 3 {
        return (0..frames.len()).collect();
    }
    // best[i]: cheapest way to keep frame i, and the kept frame before it.
    let mut best: Vec<(f64, usize)> = Vec::with_capacity(frames.len());
    for i in 0..frames.len() {
        // The first kept frame can be any of the first three, the earlier the better.
        let mut cheapest = if i < 3 { (0.01 * i as f64, usize::MAX) } else { (f64::MAX, usize::MAX) };
        for step in 1..=3usize.min(i) {
            let prev = i - step;
            let gap = frames[i].time - frames[prev].time;
            let uneven = if gap < 25 * MS {
                0.35
            } else if step > 1 && gap > 45 * MS {
                0.6 * (step - 1) as f64
            } else {
                0.0
            };
            let cost = best[prev].0 + uneven;
            if cost < cheapest.0 {
                cheapest = (cost, prev);
            }
        }
        best.push((cheapest.0 + frames[i].tear, cheapest.1));
    }
    let last = frames.len() - 1;
    let end_cost = |i: usize| best[i].0 + 0.01 * (last - i) as f64;
    let mut at = (last - 2..=last)
        .min_by(|a, b| end_cost(*a).total_cmp(&end_cost(*b)))
        .unwrap_or(last);
    let mut kept = vec![at];
    while best[at].1 != usize::MAX {
        at = best[at].1;
        kept.push(at);
    }
    kept.reverse();
    kept
}

#[cfg(not(target_os = "windows"))]
pub fn remove_tearing(
    _input: &std::path::Path,
    _output: &std::path::Path,
    _progress: &dyn Fn(u32),
) -> Result<(), String> {
    Err("Removing tearing is only available on Windows.".into())
}

#[cfg(target_os = "windows")]
pub use win::remove_tearing;

#[cfg(target_os = "windows")]
mod win {
    use super::{choose_frames, tear_score, Frame};
    use std::path::Path;
    use windows::core::{Interface, Result, HSTRING};
    use windows::Win32::Media::MediaFoundation::*;
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};

    const VIDEO: u32 = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;

    /// Writes a tear-free copy of `input` to `output`. Reports 0-100. Takes a while: run it off the UI thread.
    pub fn remove_tearing(
        input: &Path,
        output: &Path,
        progress: &dyn Fn(u32),
    ) -> std::result::Result<(), String> {
        unsafe {
            let com = CoInitializeEx(None, COINIT_MULTITHREADED).is_ok();
            let result = MFStartup(MF_VERSION, MFSTARTUP_FULL).and_then(|_| {
                let frames = score_frames(input, progress)?;
                let keep = choose_frames(&frames);
                // The graphics card's encoder is much faster, but not every PC has one that works here.
                let written = write_frames(input, output, &frames, &keep, true, progress)
                    .or_else(|_| write_frames(input, output, &frames, &keep, false, progress));
                let _ = MFShutdown();
                written
            });
            if com {
                CoUninitialize();
            }
            if result.is_err() {
                let _ = std::fs::remove_file(output);
            }
            result.map_err(|e| format!("Windows could not process the video: {e}"))
        }
    }

    /// Where the picture sits inside a decoded NV12 frame.
    #[derive(Clone, Copy)]
    struct Layout {
        coded_height: usize,
        width: usize,
        height: usize,
    }

    struct Reader {
        reader: IMFSourceReader,
        layout: Layout,
        duration: i64,
    }

    impl Reader {
        unsafe fn open(path: &Path) -> Result<Self> {
            let reader = MFCreateSourceReaderFromURL(&HSTRING::from(path.as_os_str()), None)?;
            let wanted = MFCreateMediaType()?;
            wanted.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
            wanted.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_NV12)?;
            reader.SetCurrentMediaType(VIDEO, None, &wanted)?;
            let layout = read_layout(&reader)?;
            let duration = reader
                .GetPresentationAttribute(MF_SOURCE_READER_MEDIASOURCE.0 as u32, &MF_PD_DURATION)
                .ok()
                .and_then(|v| i64::try_from(&v).ok().or_else(|| u64::try_from(&v).ok().map(|d| d as i64)))
                .unwrap_or(0);
            Ok(Self { reader, layout, duration })
        }

        /// The next picture and its time, or None at the end.
        unsafe fn next(&mut self) -> Result<Option<(i64, IMFSample)>> {
            loop {
                let (mut flags, mut time, mut sample) = (0u32, 0i64, None);
                self.reader.ReadSample(
                    VIDEO,
                    0,
                    None,
                    Some(&mut flags),
                    Some(&mut time),
                    Some(&mut sample),
                )?;
                if flags & MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED.0 as u32 != 0 {
                    self.layout = read_layout(&self.reader)?;
                }
                if let Some(sample) = sample {
                    return Ok(Some((time, sample)));
                }
                if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
                    return Ok(None);
                }
            }
        }
    }

    unsafe fn read_layout(reader: &IMFSourceReader) -> Result<Layout> {
        let current = reader.GetCurrentMediaType(VIDEO)?;
        let size = current.GetUINT64(&MF_MT_FRAME_SIZE)?;
        let (coded_width, coded_height) = ((size >> 32) as usize, (size & 0xffff_ffff) as usize);
        // Some heights (1080) are stored with a few padding rows; the aperture is the real picture.
        let mut area = MFVideoArea::default();
        let bytes = std::slice::from_raw_parts_mut(
            (&mut area as *mut MFVideoArea).cast::<u8>(),
            std::mem::size_of::<MFVideoArea>(),
        );
        let has_area = current
            .GetBlob(&MF_MT_MINIMUM_DISPLAY_APERTURE, bytes, None)
            .is_ok();
        let pick = |real: i32, coded: usize| {
            if has_area && real > 0 && real as usize <= coded { real as usize } else { coded }
        };
        Ok(Layout {
            coded_height,
            width: pick(area.Area.cx, coded_width) & !1,
            height: pick(area.Area.cy, coded_height) & !1,
        })
    }

    /// Gives `f` the decoded NV12 bytes and the distance between rows.
    unsafe fn with_pixels<T>(
        sample: &IMFSample,
        layout: Layout,
        f: impl FnOnce(&[u8], usize) -> T,
    ) -> Result<T> {
        let too_small = || windows::core::Error::from(MF_E_BUFFERTOOSMALL);
        let rows = layout.coded_height + layout.coded_height / 2;
        let buffer = sample.GetBufferByIndex(0)?;
        if let Ok(two_d) = buffer.cast::<IMF2DBuffer>() {
            let (mut start, mut pitch) = (std::ptr::null_mut(), 0i32);
            two_d.Lock2D(&mut start, &mut pitch)?;
            let out = if pitch as i64 >= layout.width as i64 {
                Ok(f(std::slice::from_raw_parts(start, pitch as usize * rows), pitch as usize))
            } else {
                Err(too_small())
            };
            two_d.Unlock2D()?;
            return out;
        }
        let (mut start, mut len) = (std::ptr::null_mut(), 0u32);
        buffer.Lock(&mut start, None, Some(&mut len))?;
        let pitch = len as usize / rows;
        let out = if pitch >= layout.width {
            Ok(f(std::slice::from_raw_parts(start, len as usize), pitch))
        } else {
            Err(too_small())
        };
        buffer.Unlock()?;
        out
    }

    unsafe fn score_frames(input: &Path, progress: &dyn Fn(u32)) -> Result<Vec<Frame>> {
        let mut reader = Reader::open(input)?;
        let mut frames = Vec::new();
        while let Some((time, sample)) = reader.next()? {
            let layout = reader.layout;
            let tear = with_pixels(&sample, layout, |pixels, pitch| {
                let first = layout.height / 2 - 6;
                let rows: [&[u8]; 12] = std::array::from_fn(|i| {
                    let start = (first + i) * pitch;
                    &pixels[start..start + layout.width]
                });
                tear_score(&rows)
            })?;
            frames.push(Frame { time, tear });
            report(progress, 0, 40, time, reader.duration);
        }
        Ok(frames)
    }

    fn report(progress: &dyn Fn(u32), from: u32, to: u32, time: i64, duration: i64) {
        if duration > 0 {
            let share = (time as f64 / duration as f64).clamp(0.0, 1.0);
            progress(from + ((to - from) as f64 * share) as u32);
        }
    }

    unsafe fn write_frames(
        input: &Path,
        output: &Path,
        frames: &[Frame],
        keep: &[usize],
        hardware: bool,
        progress: &dyn Fn(u32),
    ) -> Result<()> {
        let mut reader = Reader::open(input)?;
        let Layout { width, height, .. } = reader.layout;
        let size = ((width as u64) << 32) | height as u64;

        // About the same file size as the original, which has twice the frames.
        let seconds = (reader.duration as f64 / 1e7).max(1.0);
        let original = std::fs::metadata(input).map(|m| m.len()).unwrap_or(0) as f64 * 8.0 / seconds;
        let bitrate = original.clamp(4e6, 20e6) as u32;

        let mut options = None;
        MFCreateAttributes(&mut options, 2)?;
        let options = options.ok_or_else(|| windows::core::Error::from(MF_E_NOT_INITIALIZED))?;
        options.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, hardware as u32)?;
        options.SetUINT32(&MF_SINK_WRITER_DISABLE_THROTTLING, 1)?;
        let writer = MFCreateSinkWriterFromURL(&HSTRING::from(output.as_os_str()), None, &options)?;

        let describe = |subtype| -> Result<IMFMediaType> {
            let t = MFCreateMediaType()?;
            t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
            t.SetGUID(&MF_MT_SUBTYPE, subtype)?;
            t.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
            t.SetUINT64(&MF_MT_FRAME_SIZE, size)?;
            t.SetUINT64(&MF_MT_FRAME_RATE, (30 << 32) | 1)?;
            t.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, (1 << 32) | 1)?;
            t.SetUINT32(&MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709.0 as u32)?;
            t.SetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235.0 as u32)?;
            Ok(t)
        };
        let encoded = describe(&MFVideoFormat_H264)?;
        encoded.SetUINT32(&MF_MT_AVG_BITRATE, bitrate)?;
        encoded.SetUINT32(&MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_High.0 as u32)?;
        let raw = describe(&MFVideoFormat_NV12)?;
        raw.SetUINT32(&MF_MT_DEFAULT_STRIDE, width as u32)?;
        let stream = writer.AddStream(&encoded)?;
        writer.SetInputMediaType(stream, &raw, None)?;
        writer.BeginWriting()?;

        let start = keep.first().map_or(0, |&i| frames[i].time);
        let mut wanted = keep.iter().enumerate().peekable();
        let mut index = 0;
        while let (Some((time, sample)), Some(&(nth, &next))) = (reader.next()?, wanted.peek()) {
            if index == next {
                wanted.next();
                let until = keep.get(nth + 1).map_or(time + 333_333, |&i| frames[i].time);
                let picture = with_pixels(&sample, reader.layout, |pixels, pitch| {
                    copy_picture(pixels, pitch, reader.layout)
                })??;
                let out = MFCreateSample()?;
                out.AddBuffer(&picture)?;
                out.SetSampleTime(time - start)?;
                out.SetSampleDuration((until - time).max(1))?;
                writer.WriteSample(stream, &out)?;
                report(progress, 40, 99, time, reader.duration);
            }
            index += 1;
        }
        writer.Finalize()?;
        progress(100);
        Ok(())
    }

    /// Copies just the picture, without padding, so the size matches what the encoder was told.
    unsafe fn copy_picture(pixels: &[u8], pitch: usize, layout: Layout) -> Result<IMFMediaBuffer> {
        let Layout { coded_height, width, height } = layout;
        let len = width * height * 3 / 2;
        let buffer = MFCreateMemoryBuffer(len as u32)?;
        let mut target = std::ptr::null_mut();
        buffer.Lock(&mut target, None, None)?;
        let target = std::slice::from_raw_parts_mut(target, len);
        // Brightness rows first, then half as many colour rows, which start after the coded height.
        let source_rows = (0..height).chain(coded_height..coded_height + height / 2);
        for (row, to) in source_rows.zip(target.chunks_exact_mut(width)) {
            to.copy_from_slice(&pixels[row * pitch..row * pitch + width]);
        }
        buffer.Unlock()?;
        buffer.SetCurrentLength(len as u32)?;
        Ok(buffer)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at_60_fps(tears: impl Iterator<Item = f64>) -> Vec<Frame> {
        tears
            .enumerate()
            .map(|(i, tear)| Frame { time: i as i64 * 166_667, tear })
            .collect()
    }

    #[test]
    fn keeps_the_whole_frames_when_every_second_one_is_torn() {
        let frames = at_60_fps((0..120).map(|i| if i % 2 == 0 { 5.0 } else { 0.0 }));
        let kept = choose_frames(&frames);
        assert!(kept.iter().all(|&i| frames[i].tear < TORN));
        assert!((58..=60).contains(&kept.len()), "{}", kept.len());
    }

    #[test]
    fn follows_the_pattern_when_it_switches_sides() {
        let frames = at_60_fps((0..120).map(|i| if (i % 2 == 0) == (i < 61) { 5.0 } else { 0.0 }));
        assert!(choose_frames(&frames).iter().all(|&i| frames[i].tear < TORN));
    }

    #[test]
    fn halves_a_recording_without_tears_evenly() {
        let frames = at_60_fps((0..121).map(|_| 0.0));
        let kept = choose_frames(&frames);
        assert!(kept.windows(2).all(|w| w[1] - w[0] == 2));
    }

    #[test]
    fn keeps_every_frame_that_is_already_slow() {
        let frames: Vec<Frame> = (0..50).map(|i| Frame { time: i * 1_000_000, tear: 0.0 }).collect();
        assert_eq!(choose_frames(&frames).len(), 50);
    }

    #[test]
    fn scores_a_shifted_lower_half_but_not_a_whole_picture() {
        let line = |shift: usize| (0..640).map(|x| if (x + shift) / 40 % 2 == 0 { 200 } else { 20 }).collect::<Vec<u8>>();
        let (a, b) = (line(0), line(15));
        let whole: [&[u8]; 12] = std::array::from_fn(|_| a.as_slice());
        let torn: [&[u8]; 12] = std::array::from_fn(|i| if i < 6 { a.as_slice() } else { b.as_slice() });
        assert_eq!(tear_score(&whole), 0.0);
        assert!(tear_score(&torn) > TORN);
    }
}
