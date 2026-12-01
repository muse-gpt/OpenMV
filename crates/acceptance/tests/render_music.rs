//! Migrated from boost.rs `projects/media/media.render/src/music.rs` at `fc1619cb3a04`.
//! Owner: OpenMV. Upstream keeps production code and public contracts only.
//! This file is the authoritative detailed regression for that unit.

use media_render::*;


    use media_codec::{parse_wav_pcm16, write_wav};
    use media_synthesis::{
        DrumPattern, INSTRUMENT_PRESETS, Instrument, InstrumentSpec, instrument_preset, pattern_preset, pattern_presets, render_instrument,
        render_pattern,
    };
    use media_types::Error;

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let mut path = std::env::temp_dir();
        path.push(format!("media-render-music-test-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&path).expect("temp dir");
        path
    }

    #[test]
    fn writes_decodable_instrument_and_pattern_wavs() {
        let dir = temp_dir("wavs");
        let kick = dir.join("kick.wav");
        write_instrument(&InstrumentSpec::new(Instrument::Kick, 36), kick.to_str().unwrap(), 48_000).expect("kick");
        let wav = parse_wav_pcm16(&std::fs::read(&kick).expect("read")).expect("decode");
        assert_eq!(wav.sample_rate, 48_000);
        let peak = wav.frames.iter().flat_map(|frame| frame.iter()).fold(0.0f32, |a, b| a.max(b.abs()));
        assert!(peak > 0.05, "kick too quiet: {peak}");

        let groove = dir.join("groove.wav");
        write_pattern(&pattern_preset("rock").expect("preset"), groove.to_str().unwrap(), 44_100).expect("groove");
        let wav = parse_wav_pcm16(&std::fs::read(&groove).expect("read")).expect("decode");
        assert_eq!(wav.sample_rate, 44_100);
        let peak = wav.frames.iter().flat_map(|frame| frame.iter()).fold(0.0f32, |a, b| a.max(b.abs()));
        assert!(peak > 0.05, "groove too quiet: {peak}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn catalogue_writes_match_the_upstream_names() {
        let dir = temp_dir("catalogue");
        let instruments = write_instrument_catalogue(dir.to_str().unwrap(), 44_100).expect("instruments");
        assert_eq!(instruments.len(), INSTRUMENT_PRESETS.len());
        let patterns = write_pattern_catalogue(dir.to_str().unwrap(), 44_100).expect("patterns");
        assert_eq!(patterns.len(), pattern_presets().len());
        for path in instruments.iter().chain(patterns.iter()) {
            assert!(std::fs::metadata(path).expect("written").len() > 44);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn zero_rate_is_rejected_before_io() {
        assert_eq!(
            write_instrument(&instrument_preset("kick-tight").expect("preset"), "unused.wav", 0).expect_err("zero rate").code(),
            "invalid_input"
        );
        assert_eq!(write_pattern(&pattern_preset("lofi").expect("preset"), "unused.wav", 0).expect_err("zero rate").code(), "invalid_input");
    }
