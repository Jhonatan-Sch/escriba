//! Preparación de audio: decodifica cualquier archivo soportado por symphonia, lo convierte a
//! mono 16 kHz PCM i16 y lo guarda en un archivo temporal del que se leen trozos como WAV.

use std::fs::{self, File};
use std::io::{BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use rubato::audioadapter_buffers::direct::InterleavedSlice;
use rubato::{Fft, FixedSync, Indexing, Resampler};
use serde::Serialize;
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::errors::Error as SymError;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, Manager};

/// Frecuencia de salida fija (la que esperan los proveedores de transcripción).
pub const TARGET_RATE: u32 = 16_000;
/// Bytes por muestra del PCM guardado (i16 mono).
const BYTES_PER_SAMPLE: u64 = 2;
/// Tamaño de bloque (en frames de entrada) del remuestreador.
const RESAMPLE_CHUNK: usize = 4096;

/// Resultado de `prepare_audio`.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedAudio {
    pub id: String,
    pub duration_sec: f64,
}

// ---------------------------------------------------------------- WAV y rangos

/// Cabecera RIFF/WAVE de 44 bytes para PCM 16-bit mono.
pub fn wav_header(data_len: u32, sample_rate: u32) -> [u8; 44] {
    let mut h = [0u8; 44];
    let byte_rate = sample_rate * 2;
    h[0..4].copy_from_slice(b"RIFF");
    h[4..8].copy_from_slice(&(36 + data_len).to_le_bytes());
    h[8..12].copy_from_slice(b"WAVE");
    h[12..16].copy_from_slice(b"fmt ");
    h[16..20].copy_from_slice(&16u32.to_le_bytes());
    h[20..22].copy_from_slice(&1u16.to_le_bytes()); // PCM
    h[22..24].copy_from_slice(&1u16.to_le_bytes()); // mono
    h[24..28].copy_from_slice(&sample_rate.to_le_bytes());
    h[28..32].copy_from_slice(&byte_rate.to_le_bytes());
    h[32..34].copy_from_slice(&2u16.to_le_bytes()); // block align
    h[34..36].copy_from_slice(&16u16.to_le_bytes()); // bits
    h[36..40].copy_from_slice(b"data");
    h[40..44].copy_from_slice(&data_len.to_le_bytes());
    h
}

/// Rango de bytes `(offset, longitud)` del PCM para el tramo [start_sec, end_sec),
/// recortado al tamaño real del archivo y alineado a muestras.
pub fn byte_range(start_sec: f64, end_sec: f64, file_len: u64) -> (u64, u64) {
    let total_samples = file_len / BYTES_PER_SAMPLE;
    let to_sample = |s: f64| -> u64 {
        if !s.is_finite() || s <= 0.0 {
            0
        } else {
            ((s * TARGET_RATE as f64).round() as u64).min(total_samples)
        }
    };
    let a = to_sample(start_sec);
    let b = to_sample(end_sec).max(a);
    (a * BYTES_PER_SAMPLE, (b - a) * BYTES_PER_SAMPLE)
}

/// Lee el tramo del PCM y devuelve un WAV completo.
pub fn read_wav_range(pcm_path: &Path, start_sec: f64, end_sec: f64) -> Result<Vec<u8>, String> {
    let mut f =
        File::open(pcm_path).map_err(|e| format!("No se pudo abrir el audio preparado: {e}"))?;
    let len = f.metadata().map_err(|e| e.to_string())?.len();
    let (offset, n) = byte_range(start_sec, end_sec, len);
    f.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    let mut out = Vec::with_capacity(44 + n as usize);
    out.extend_from_slice(&wav_header(n as u32, TARGET_RATE));
    f.take(n)
        .read_to_end(&mut out)
        .map_err(|e| format!("Error al leer el audio preparado: {e}"))?;
    Ok(out)
}

// ---------------------------------------------------------------- Perfil de energía

/// Muestras por ventana del perfil de energía (0,1 s a 16 kHz).
pub const RMS_WINDOW: usize = 1600;

/// Acumula el RMS por ventanas de `RMS_WINDOW` muestras mientras se escriben, sin releer el archivo.
#[derive(Default)]
struct RmsAccumulator {
    sum_sq: f64,
    count: usize,
    out: Vec<f32>,
}

impl RmsAccumulator {
    fn push(&mut self, samples: &[i16]) {
        for &s in samples {
            let v = s as f64 / 32768.0;
            self.sum_sq += v * v;
            self.count += 1;
            if self.count == RMS_WINDOW {
                self.flush();
            }
        }
    }

    fn flush(&mut self) {
        if self.count > 0 {
            self.out
                .push((self.sum_sq / self.count as f64).sqrt() as f32);
        }
        self.sum_sq = 0.0;
        self.count = 0;
    }

    /// Cierra la última ventana (parcial) y devuelve el perfil.
    fn finish(mut self) -> Vec<f32> {
        self.flush();
        self.out
    }
}

/// Ruta del perfil de energía asociado a un PCM.
fn rms_path_for(pcm: &Path) -> PathBuf {
    pcm.with_extension("rms")
}

/// Serializa el perfil como f32 little-endian.
fn rms_to_bytes(rms: &[f32]) -> Vec<u8> {
    rms.iter().flat_map(|v| v.to_le_bytes()).collect()
}

// ---------------------------------------------------------------- Remuestreo

/// Remuestreador mono en streaming a 16 kHz, con recorte del retardo inicial y de la cola.
struct Streamer {
    /// None si la entrada ya está a 16 kHz.
    rs: Option<Fft<f32>>,
    pending: Vec<f32>,
    out_buf: Vec<f32>,
    ratio: f64,
    delay_left: usize,
    total_in: u64,
    emitted: u64,
    /// Tope de muestras de salida (se fija al finalizar para descartar la cola de relleno).
    max_out: u64,
}

impl Streamer {
    fn new(rate_in: u32) -> Result<Self, String> {
        let (rs, ratio, delay) = if rate_in == TARGET_RATE {
            (None, 1.0, 0)
        } else {
            let rs = Fft::<f32>::new(
                rate_in as usize,
                TARGET_RATE as usize,
                RESAMPLE_CHUNK,
                1,
                FixedSync::Input,
            )
            .map_err(|e| format!("No se pudo crear el remuestreador: {e}"))?;
            let ratio = rs.resample_ratio();
            let delay = rs.output_delay();
            (Some(rs), ratio, delay)
        };
        let out_buf = rs
            .as_ref()
            .map(|r| vec![0.0; r.output_frames_max()])
            .unwrap_or_default();
        Ok(Self {
            rs,
            pending: Vec::new(),
            out_buf,
            ratio,
            delay_left: delay,
            total_in: 0,
            emitted: 0,
            max_out: u64::MAX,
        })
    }

    /// Procesa un bloque (o el parcial final). Devuelve los frames de entrada consumidos.
    fn step(
        &mut self,
        partial: Option<usize>,
        sink: &mut impl FnMut(&[f32]) -> Result<(), String>,
    ) -> Result<usize, String> {
        let rs = self.rs.as_mut().expect("remuestreador presente");
        let need = rs.input_frames_next();
        let avail = partial.unwrap_or(need).min(self.pending.len());
        let out_cap = self.out_buf.len();
        // Se rellena con ceros hasta `need` si hay menos datos (solo en el parcial final).
        if self.pending.len() < need {
            self.pending.resize(need, 0.0);
        }
        let input =
            InterleavedSlice::new(&self.pending[..need], 1, need).map_err(|e| e.to_string())?;
        let mut output = InterleavedSlice::new_mut(&mut self.out_buf[..], 1, out_cap)
            .map_err(|e| e.to_string())?;
        let idx = Indexing {
            input_offset: 0,
            output_offset: 0,
            partial_len: partial.map(|_| avail),
            active_channels_mask: None,
        };
        let (nin, nout) = rs
            .process_into_buffer(&input, &mut output, Some(&idx))
            .map_err(|e| format!("Error al remuestrear: {e}"))?;
        let skip = self.delay_left.min(nout);
        self.delay_left -= skip;
        let room = self.max_out.saturating_sub(self.emitted) as usize;
        let slice = &self.out_buf[skip..nout];
        let slice = &slice[..slice.len().min(room)];
        self.emitted += slice.len() as u64;
        sink(slice)?;
        Ok(nin)
    }

    /// Añade muestras mono de entrada y emite todo lo que se pueda.
    fn push(
        &mut self,
        mono: &[f32],
        sink: &mut impl FnMut(&[f32]) -> Result<(), String>,
    ) -> Result<(), String> {
        self.total_in += mono.len() as u64;
        if self.rs.is_none() {
            self.emitted += mono.len() as u64;
            return sink(mono);
        }
        self.pending.extend_from_slice(mono);
        while self.pending.len()
            >= self
                .rs
                .as_ref()
                .map_or(usize::MAX, |r| r.input_frames_next())
        {
            let nin = self.step(None, sink)?;
            self.pending.drain(..nin);
        }
        Ok(())
    }

    /// Vacía lo pendiente y la cola del filtro; deja exactamente ceil(entrada * ratio) muestras.
    fn finish(
        &mut self,
        sink: &mut impl FnMut(&[f32]) -> Result<(), String>,
    ) -> Result<(), String> {
        if self.rs.is_none() {
            return Ok(());
        }
        let expected = (self.total_in as f64 * self.ratio).ceil() as u64;
        self.max_out = expected;
        let rem = self.pending.len();
        if rem > 0 {
            self.step(Some(rem), sink)?;
            self.pending.clear();
        }
        let mut guard = 0;
        while self.emitted < expected && guard < 64 {
            self.step(Some(0), sink)?;
            guard += 1;
        }
        Ok(())
    }
}

/// Convierte f32 [-1,1] a i16 con saturación.
fn to_i16(x: f32) -> i16 {
    (x.clamp(-1.0, 1.0) * 32767.0).round() as i16
}

// ---------------------------------------------------------------- Decodificación

/// Decodifica `src` a PCM i16 mono 16 kHz en `dst` y escribe el perfil RMS junto a él (`.rms`).
/// Devuelve el número de muestras escritas.
pub fn decode_to_pcm(
    src: &Path,
    dst: &Path,
    mut on_progress: impl FnMut(f64),
) -> Result<u64, String> {
    let file = File::open(src).map_err(|e| format!("No se pudo abrir el archivo: {e}"))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = src.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            mss,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(|e| format!("Formato de archivo no soportado o archivo dañado: {e}"))?;

    let track = format
        .default_track(TrackType::Audio)
        .ok_or("El archivo no contiene una pista de audio.")?;
    let track_id = track.id;
    let params = track
        .codec_params
        .as_ref()
        .and_then(|p| p.audio())
        .ok_or("No se pudieron leer los parámetros de la pista de audio.")?;
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(params, &AudioDecoderOptions::default())
        .map_err(|e| format!("Códec de audio no soportado: {e}"))?;
    let rate_hint = params.sample_rate;

    // Total estimado de frames de la pista, para informar el progreso.
    let total_frames: Option<f64> = track.num_frames.map(|n| n as f64).or_else(|| {
        let secs = track
            .time_base
            .zip(track.duration)
            .and_then(|(tb, d)| tb.calc_duration(d))?;
        Some(secs.as_secs_f64() * rate_hint? as f64)
    });

    let out =
        File::create(dst).map_err(|e| format!("No se pudo crear el archivo temporal: {e}"))?;
    let mut writer = BufWriter::with_capacity(1 << 20, out);
    let mut written: u64 = 0;
    let mut streamer: Option<Streamer> = None;
    let mut interleaved: Vec<f32> = Vec::new();
    let mut mono: Vec<f32> = Vec::new();
    let mut bytes: Vec<u8> = Vec::new();
    let mut decoded_frames: f64 = 0.0;
    let mut skipped = 0u32;
    let mut last_report = Instant::now() - Duration::from_secs(1);

    let mut rms = RmsAccumulator::default();
    let mut ints: Vec<i16> = Vec::new();

    let mut sink = |chunk: &[f32]| -> Result<(), String> {
        bytes.clear();
        ints.clear();
        for &s in chunk {
            let v = to_i16(s);
            ints.push(v);
            bytes.extend_from_slice(&v.to_le_bytes());
        }
        rms.push(&ints);
        writer
            .write_all(&bytes)
            .map_err(|e| format!("Error al escribir el audio temporal: {e}"))?;
        written += chunk.len() as u64;
        Ok(())
    };

    loop {
        let packet = match format.next_packet() {
            Ok(Some(p)) => p,
            Ok(None) => break,
            Err(SymError::ResetRequired) => break,
            Err(SymError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(format!("Error al leer el archivo de audio: {e}")),
        };
        if packet.track_id != track_id {
            continue;
        }
        let buf = match decoder.decode(&packet) {
            Ok(b) => b,
            Err(SymError::DecodeError(e)) => {
                skipped += 1;
                eprintln!("audio: paquete omitido (decodificación): {e}");
                continue;
            }
            Err(SymError::IoError(e)) => {
                skipped += 1;
                eprintln!("audio: paquete omitido (E/S): {e}");
                continue;
            }
            Err(e) => return Err(format!("Error fatal al decodificar el audio: {e}")),
        };
        let channels = buf.spec().channels().count().max(1);
        let frames = buf.frames();
        if frames == 0 {
            continue;
        }
        interleaved.resize(buf.samples_interleaved(), 0.0);
        buf.copy_to_slice_interleaved(&mut interleaved[..]);
        mono.clear();
        mono.extend(
            interleaved
                .chunks_exact(channels)
                .map(|f| f.iter().sum::<f32>() / channels as f32),
        );

        let rate = buf.spec().rate();
        if streamer.is_none() {
            streamer = Some(Streamer::new(rate)?);
        }
        streamer
            .as_mut()
            .expect("streamer creado")
            .push(&mono, &mut sink)?;

        decoded_frames += frames as f64;
        if let Some(total) = total_frames.filter(|t| *t > 0.0)
            && last_report.elapsed() >= Duration::from_millis(50)
        {
            last_report = Instant::now();
            on_progress((decoded_frames / total).clamp(0.0, 1.0));
        }
    }

    if let Some(s) = streamer.as_mut() {
        s.finish(&mut sink)?;
    }
    drop(sink);
    writer
        .flush()
        .map_err(|e| format!("Error al escribir el audio temporal: {e}"))?;
    if skipped > 0 {
        eprintln!("audio: {skipped} paquetes omitidos por errores de decodificación");
    }
    if written == 0 {
        return Err("No se pudo decodificar ningún audio del archivo.".into());
    }
    fs::write(rms_path_for(dst), rms_to_bytes(&rms.finish()))
        .map_err(|e| format!("Error al escribir el perfil de energía: {e}"))?;
    on_progress(1.0);
    Ok(written)
}

// ---------------------------------------------------------------- Comandos Tauri

fn audio_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("No se pudo obtener la carpeta de caché: {e}"))?
        .join("audio");
    fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear la carpeta de caché: {e}"))?;
    Ok(dir)
}

/// Un id válido solo contiene hex y guiones (formato uuid): evita path traversal.
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

fn pcm_path(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("Identificador de audio no válido.".into());
    }
    Ok(audio_dir(app)?.join(format!("{id}.pcm")))
}

/// Borra restos de ejecuciones anteriores (se llama al iniciar la app).
pub fn cleanup_stale(app: &AppHandle) {
    if let Ok(dir) = app.path().app_cache_dir().map(|d| d.join("audio")) {
        let _ = fs::remove_dir_all(dir);
    }
}

#[tauri::command]
pub async fn prepare_audio(
    app: AppHandle,
    path: String,
    on_progress: Channel<f64>,
) -> Result<PreparedAudio, String> {
    let id = uuid::Uuid::new_v4().to_string();
    let dst = pcm_path(&app, &id)?;
    let dst2 = dst.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        decode_to_pcm(Path::new(&path), &dst2, |f| {
            let _ = on_progress.send(f);
        })
    })
    .await
    .map_err(|e| format!("La tarea de decodificación falló: {e}"))?;
    match result {
        Ok(samples) => Ok(PreparedAudio {
            id,
            duration_sec: samples as f64 / TARGET_RATE as f64,
        }),
        Err(e) => {
            let _ = fs::remove_file(&dst);
            let _ = fs::remove_file(rms_path_for(&dst));
            Err(e)
        }
    }
}

#[tauri::command]
pub async fn read_chunk(
    app: AppHandle,
    id: String,
    start_sec: f64,
    end_sec: f64,
) -> Result<Response, String> {
    let path = pcm_path(&app, &id)?;
    let bytes =
        tauri::async_runtime::spawn_blocking(move || read_wav_range(&path, start_sec, end_sec))
            .await
            .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub fn release_audio(app: AppHandle, id: String) -> Result<(), String> {
    let path = pcm_path(&app, &id)?;
    let _ = fs::remove_file(rms_path_for(&path));
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("No se pudo borrar el audio temporal: {e}")),
    }
}

/// Perfil de energía (RMS por ventanas de 0,1 s) como f32 little-endian.
#[tauri::command]
pub async fn audio_energy(app: AppHandle, id: String) -> Result<Response, String> {
    let path = rms_path_for(&pcm_path(&app, &id)?);
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        fs::read(&path).map_err(|e| format!("No se pudo leer el perfil de energía: {e}"))
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
}

/// Decodifica una cadena con %XX (lo que produce `encodeURIComponent`) a texto UTF-8.
fn percent_decode(s: &str) -> Result<String, String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = s
                .get(i + 1..i + 3)
                .ok_or_else(|| "Ruta de archivo mal codificada.".to_string())?;
            let byte = u8::from_str_radix(hex, 16)
                .map_err(|_| "Ruta de archivo mal codificada.".to_string())?;
            out.push(byte);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "Ruta de archivo mal codificada.".to_string())
}

/// Guarda un archivo. El cuerpo crudo de la petición son los bytes y la ruta (elegida en el
/// diálogo "Guardar como") viaja en la cabecera `path`, codificada con encodeURIComponent.
#[tauri::command]
pub fn write_file_bytes(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Petición de guardado inválida.".into());
    };
    let header = request
        .headers()
        .get("path")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Falta la ruta del archivo.".to_string())?;
    let path = percent_decode(header)?;
    fs::write(&path, bytes).map_err(|e| format!("No se pudo guardar el archivo: {e}"))
}

/// Tamaño máximo de archivo que `read_file_bytes` entrega al WebView.
const MAX_READ_BYTES: u64 = 500 * 1024 * 1024;

/// Lee un archivo completo como bytes (fallback de decodificación en el WebView).
#[tauri::command]
pub async fn read_file_bytes(path: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let meta = fs::metadata(&path).map_err(|e| format!("No se pudo abrir el archivo: {e}"))?;
        if !meta.is_file() {
            return Err("La ruta no es un archivo.".to_string());
        }
        if meta.len() > MAX_READ_BYTES {
            return Err("El archivo supera los 500 MB y no se puede decodificar en la app.".into());
        }
        let bytes = fs::read(&path).map_err(|e| format!("No se pudo leer el archivo: {e}"))?;
        Ok(Response::new(bytes))
    })
    .await
    .map_err(|e| format!("La tarea de lectura falló: {e}"))?
}

// ---------------------------------------------------------------- Tests

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_decode_rutas() {
        assert_eq!(
            percent_decode("C%3A%5CUsuarios%5Cni%C3%B1o%20a.pdf").unwrap(),
            r"C:\Usuarios\niño a.pdf"
        );
        assert!(percent_decode("a%2").is_err());
    }

    #[test]
    fn cabecera_wav_correcta() {
        let h = wav_header(32_000, 16_000);
        assert_eq!(&h[0..4], b"RIFF");
        assert_eq!(u32::from_le_bytes(h[4..8].try_into().unwrap()), 36 + 32_000);
        assert_eq!(&h[8..16], b"WAVEfmt ");
        assert_eq!(u16::from_le_bytes(h[22..24].try_into().unwrap()), 1);
        assert_eq!(u32::from_le_bytes(h[24..28].try_into().unwrap()), 16_000);
        assert_eq!(u32::from_le_bytes(h[28..32].try_into().unwrap()), 32_000);
        assert_eq!(u16::from_le_bytes(h[34..36].try_into().unwrap()), 16);
        assert_eq!(&h[36..40], b"data");
        assert_eq!(u32::from_le_bytes(h[40..44].try_into().unwrap()), 32_000);
    }

    #[test]
    fn rangos_de_bytes() {
        // 10 s = 320000 bytes
        assert_eq!(byte_range(1.0, 2.0, 320_000), (32_000, 32_000));
        assert_eq!(byte_range(-5.0, 1.0, 320_000), (0, 32_000));
        // Recorte al final del archivo
        assert_eq!(byte_range(9.0, 20.0, 320_000), (288_000, 32_000));
        // Inicio pasado el final y rango invertido -> vacío
        assert_eq!(byte_range(50.0, 60.0, 320_000).1, 0);
        assert_eq!(byte_range(5.0, 2.0, 320_000).1, 0);
        assert_eq!(byte_range(f64::NAN, 1.0, 320_000), (0, 32_000));
    }

    #[test]
    fn rms_silencio_es_cero() {
        let mut a = RmsAccumulator::default();
        a.push(&vec![0i16; RMS_WINDOW * 3]);
        assert_eq!(a.finish(), vec![0.0, 0.0, 0.0]);
    }

    #[test]
    fn rms_seno_es_amplitud_sobre_raiz_de_dos() {
        let amp = 16384.0_f64; // 0,5 de escala completa
        let n = RMS_WINDOW * 2 + 800; // dos ventanas completas y una parcial
        // 1000 Hz a 16 kHz: ciclos enteros por ventana.
        let samples: Vec<i16> = (0..n)
            .map(|i| {
                (amp * (2.0 * std::f64::consts::PI * 1000.0 * i as f64 / 16_000.0).sin()) as i16
            })
            .collect();
        let mut a = RmsAccumulator::default();
        a.push(&samples);
        let r = a.finish();
        assert_eq!(r.len(), 3);
        let esperado = (amp / 32768.0 / std::f64::consts::SQRT_2) as f32;
        for v in &r {
            assert!((v - esperado).abs() < 1e-3, "{v} vs {esperado}");
        }
    }

    #[test]
    fn decodifica_y_escribe_perfil_rms() {
        let dir = std::env::temp_dir().join(format!("escriba-rms-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let src = dir.join("in.wav");
        let dst = dir.join("out.pcm");
        write_test_wav(&src, 16_000, 2.0);
        decode_to_pcm(&src, &dst, |_| {}).unwrap();
        let bytes = fs::read(rms_path_for(&dst)).unwrap();
        assert_eq!(bytes.len(), 20 * 4);
        let primero = f32::from_le_bytes(bytes[0..4].try_into().unwrap());
        assert!(primero > 0.1, "{primero}");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn ids_validos() {
        assert!(valid_id("123e4567-e89b-12d3-a456-426614174000"));
        assert!(!valid_id("../x"));
        assert!(!valid_id(""));
        assert!(!valid_id("a/b"));
    }

    /// Escribe un WAV PCM16 estéreo sintético (seno de 440 Hz a la izquierda, 880 Hz a la derecha).
    fn write_test_wav(path: &Path, rate: u32, secs: f64) -> u64 {
        let frames = (rate as f64 * secs) as u32;
        let mut data = Vec::new();
        for i in 0..frames {
            let t = i as f64 / rate as f64;
            let l = ((2.0 * std::f64::consts::PI * 440.0 * t).sin() * 16000.0) as i16;
            let r = ((2.0 * std::f64::consts::PI * 880.0 * t).sin() * 16000.0) as i16;
            data.extend_from_slice(&l.to_le_bytes());
            data.extend_from_slice(&r.to_le_bytes());
        }
        let mut f = Vec::new();
        f.extend_from_slice(b"RIFF");
        f.extend_from_slice(&(36 + data.len() as u32).to_le_bytes());
        f.extend_from_slice(b"WAVEfmt ");
        f.extend_from_slice(&16u32.to_le_bytes());
        f.extend_from_slice(&1u16.to_le_bytes());
        f.extend_from_slice(&2u16.to_le_bytes());
        f.extend_from_slice(&rate.to_le_bytes());
        f.extend_from_slice(&(rate * 4).to_le_bytes());
        f.extend_from_slice(&4u16.to_le_bytes());
        f.extend_from_slice(&16u16.to_le_bytes());
        f.extend_from_slice(b"data");
        f.extend_from_slice(&(data.len() as u32).to_le_bytes());
        f.extend_from_slice(&data);
        fs::write(path, f).unwrap();
        frames as u64
    }

    fn roundtrip(rate: u32, secs: f64) {
        let dir = std::env::temp_dir().join(format!("escriba-test-{}-{rate}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let src = dir.join("in.wav");
        let dst = dir.join("out.pcm");
        write_test_wav(&src, rate, secs);
        let mut last = 0.0;
        let n = decode_to_pcm(&src, &dst, |f| last = f).unwrap();
        let expected = (secs * TARGET_RATE as f64).ceil() as i64;
        assert!(
            (n as i64 - expected).abs() <= 2,
            "muestras {n} vs esperadas {expected}"
        );
        assert!((last - 1.0).abs() < 1e-9);
        // Trozo de 1 s -> WAV válido de 1 s con energía (no silencio).
        let wav = read_wav_range(&dst, 1.0, 2.0).unwrap();
        assert_eq!(wav.len(), 44 + 32_000);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(u32::from_le_bytes(wav[40..44].try_into().unwrap()), 32_000);
        let peak = wav[44..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|b| i16::from_le_bytes(*b).unsigned_abs())
            .max()
            .unwrap();
        assert!(peak > 5_000, "pico {peak}");
        // Trozo que sobrepasa el final se recorta.
        let tail = read_wav_range(&dst, secs - 0.5, secs + 10.0).unwrap();
        assert!((tail.len() as i64 - (44 + 16_000)).abs() <= 8);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn decodifica_wav_44100_estereo() {
        roundtrip(44_100, 3.0);
    }

    #[test]
    fn decodifica_wav_16000_sin_remuestreo() {
        roundtrip(16_000, 2.5);
    }

    #[test]
    fn decodifica_wav_48000() {
        roundtrip(48_000, 2.2);
    }

    #[test]
    fn archivo_inexistente_da_error() {
        let r = decode_to_pcm(Path::new("no-existe.mp3"), Path::new("x.pcm"), |_| {});
        assert!(r.is_err());
    }
}
