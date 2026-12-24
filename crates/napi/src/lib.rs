//! Node-API surface for OpenMV.
//!
//! Thin binding only: song structure analysis lives upstream in
//! `media.audio::analysis`. The host passes a WAV path, this layer calls the
//! neutral entry and maps its JSON profile into JS values. Decoding, tempo
//! detection, beat phase and section segmentation are not re-implemented,
//! clamped or re-guessed here.
//!
//! The domain wire shape is Rust snake_case; this binding is the one place that
//! translates it to the camelCase keys the TypeScript authoring surface uses.

#![deny(missing_docs)]

use media_audio::analysis::analyze_wav;
use film_host::json_to_js;
use serde_json::json;
use wae::{CallContext, Error, JsValue, Result, function};

/// Product identity the loader uses to reject the other brand's sidecar.
const BRAND: &str = "open-mv";

/// Product-specific entry names, alongside the shared `film-host` entries.
const LOCAL_ENTRIES: &[&str] = &[
    "version",
    "brand",
    "entries",
    "build",
    "capabilities",
    "analyzeWav",
];

/// Library version used by `@wae/open-mv` to verify the native binary.
#[function]
fn version(ctx: CallContext) -> Result<JsValue> {
    ctx.env().string(env!("CARGO_PKG_VERSION"))
}

/// Product brand marker. The loader refuses a sidecar that reports a different
/// brand, so OpenMV can never load an OpenCut binary and vice versa.
#[function]
fn brand(ctx: CallContext) -> Result<JsValue> {
    ctx.env().string(BRAND)
}

/// ABI revision and the entry names this addon registers. The loader compares
/// the reported revision and presence of every listed name before first use.
#[function]
fn entries(ctx: CallContext) -> Result<JsValue> {
    let mut manifest = film_host::identity_manifest(BRAND);
    manifest["localEntries"] = json!(LOCAL_ENTRIES);
    json_to_js(ctx.env(), &manifest)
}

/// Build provenance: crate version, source revision, dirty flag, upstream media
/// revision and the compiled profile. `sourceRev` is `unknown` outside a
/// checkout; the media revision is read from the resolved Cargo lock, not
/// guessed from the manifest pin.
#[function]
fn build(ctx: CallContext) -> Result<JsValue> {
    json_to_js(
        ctx.env(),
        &json!({
            "version": env!("CARGO_PKG_VERSION"),
            "brand": BRAND,
            "sourceRev": env!("OPEN_MV_SOURCE_REV"),
            "dirty": env!("OPEN_MV_SOURCE_DIRTY") == "true",
            "mediaRev": env!("OPEN_MV_MEDIA_REV"),
            "mediaSource": env!("OPEN_MV_MEDIA_SOURCE"),
            "profile": if cfg!(debug_assertions) { "debug" } else { "release" },
            "abiRevision": film_host::ABI_REVISION,
        }),
    )
}

/// What this host can actually do: build provenance, codecs, GPU and features.
///
/// A `false` codec or an unavailable GPU means the matching entry refuses, not
/// that it writes an empty artifact. The codec/GPU facts are probed through the
/// shared `film-host` so the two bindings report the same vocabulary.
#[function(js_name = "capabilities")]
fn capabilities(ctx: CallContext) -> Result<JsValue> {
    let facts = film_host::common_codec_gpu();
    let mut entries: Vec<&str> = film_host::SHARED_ENTRIES.to_vec();
    entries.extend_from_slice(LOCAL_ENTRIES);
    json_to_js(
        ctx.env(),
        &json!({
            "version": env!("CARGO_PKG_VERSION"),
            "brand": BRAND,
            "sourceRev": env!("OPEN_MV_SOURCE_REV"),
            "dirty": env!("OPEN_MV_SOURCE_DIRTY") == "true",
            "mediaRev": env!("OPEN_MV_MEDIA_REV"),
            "profile": if cfg!(debug_assertions) { "debug" } else { "release" },
            "abiRevision": film_host::ABI_REVISION,
            "entries": entries,
            "platform": std::env::consts::OS,
            "arch": std::env::consts::ARCH,
            "codec": facts["codec"].clone(),
            "gpu": facts["gpu"].clone(),
            "gui": false,
            "fonts": "system",
            "features": {
                "analysis": true,
                "production": true,
                "subtitles": true,
                "storyboard": true,
                "timeline": true,
                "audioAudition": true,
                "previewRange": true,
                "deliveryInspect": true,
                "archive": true,
            },
        }),
    )
}

/// Analyzes a PCM WAV song and returns its structure profile.
///
/// Argument: `{ path: string }`. Missing files, non-WAV containers, unsupported
/// sample formats and audio shorter than one second reject with the stable
/// `invalid_input:` prefix from the domain error.
#[function(js_name = "analyzeWav")]
fn analyze_song(ctx: CallContext) -> Result<JsValue> {
    let argument = ctx
        .args()
        .first()
        .copied()
        .ok_or_else(|| Error::new("analyzeWav requires an options object"))?;
    let path = argument.get_named("path")?.as_string()?;
    let profile = analyze_wav(&path).map_err(map_domain_error)?;
    let value = serde_json::to_value(&profile)
        .map_err(|error| Error::new(format!("analyzeWav: cannot serialize the profile: {error}")))?;
    json_to_js(ctx.env(), &camel_keys(value))
}

/// Maps a `media.types` domain error onto a host error, keeping the stable code
/// (`invalid_input`, `io`, …) as the message prefix.
fn map_domain_error(error: media_types::Error) -> Error {
    Error::new(format!("{}: {error}", error.code()))
}

/// Rewrites every object key from the domain's snake_case to camelCase.
fn camel_keys(value: serde_json::Value) -> serde_json::Value {
    match value {
        serde_json::Value::Object(map) => serde_json::Value::Object(
            map.into_iter().map(|(key, inner)| (snake_to_camel(&key), camel_keys(inner))).collect(),
        ),
        serde_json::Value::Array(items) => serde_json::Value::Array(items.into_iter().map(camel_keys).collect()),
        other => other,
    }
}

fn snake_to_camel(key: &str) -> String {
    let mut out = String::with_capacity(key.len());
    let mut uppercase = false;
    for letter in key.chars() {
        if letter == '_' {
            uppercase = true;
        } else if uppercase {
            out.extend(letter.to_uppercase());
            uppercase = false;
        } else {
            out.push(letter);
        }
    }
    out
}

film_host::register_film_module![version, brand, entries, build, capabilities, analyze_song];
